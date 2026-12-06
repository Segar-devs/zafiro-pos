import type { SqliteDriver } from '../driver';
import { newId, nowIso } from '../ids';
import type { PaymentMethodTotal } from './reports';

export interface CashSession {
  id: string;
  status: 'open' | 'closed';
  openingCents: number;
  countedCents: number | null;
  expectedCents: number | null;
  differenceCents: number | null;
  openedAt: string;
  closedAt: string | null;
  notes: string | null;
}

interface CashRow {
  id: string;
  status: string;
  opening_cents: number;
  counted_cents: number | null;
  expected_cents: number | null;
  difference_cents: number | null;
  opened_at: string;
  closed_at: string | null;
  notes: string | null;
}

function toSession(row: CashRow): CashSession {
  return {
    id: row.id,
    status: row.status as 'open' | 'closed',
    openingCents: row.opening_cents,
    countedCents: row.counted_cents,
    expectedCents: row.expected_cents,
    differenceCents: row.difference_cents,
    openedAt: row.opened_at,
    closedAt: row.closed_at,
    notes: row.notes,
  };
}

export async function getOpenCashSession(
  driver: SqliteDriver,
): Promise<CashSession | null> {
  const row = await driver.get<CashRow>(
    `SELECT * FROM cash_sessions WHERE status = 'open' ORDER BY opened_at DESC LIMIT 1`,
  );
  return row ? toSession(row) : null;
}

export async function openCashSession(
  driver: SqliteDriver,
  openingCents: number,
  notes: string | null = null,
): Promise<CashSession> {
  if (!Number.isInteger(openingCents) || openingCents < 0) {
    throw new Error('El monto de apertura no es válido');
  }
  const existing = await getOpenCashSession(driver);
  if (existing) {
    throw new Error('Ya hay una caja abierta');
  }
  const id = newId('cash');
  const now = nowIso();
  await driver.run(
    `INSERT INTO cash_sessions
      (id, status, opening_cents, counted_cents, expected_cents, difference_cents,
       opened_at, closed_at, notes)
     VALUES (?, 'open', ?, NULL, NULL, NULL, ?, NULL, ?)`,
    [id, openingCents, now, notes],
  );
  return {
    id,
    status: 'open',
    openingCents,
    countedCents: null,
    expectedCents: null,
    differenceCents: null,
    openedAt: now,
    closedAt: null,
    notes,
  };
}

export async function closeCashSession(
  driver: SqliteDriver,
  countedCents: number,
  notes: string | null = null,
): Promise<CashSession> {
  if (!Number.isInteger(countedCents) || countedCents < 0) {
    throw new Error('El monto contado no es válido');
  }
  const open = await getOpenCashSession(driver);
  if (!open) {
    throw new Error('No hay una caja abierta');
  }

  const cash = await driver.get<{ total: number }>(
    `SELECT COALESCE(SUM(p.amount_cents), 0) AS total
     FROM payments p
     JOIN sales s ON s.id = p.sale_id
     WHERE p.method = 'cash'
       AND s.status != 'voided'
       AND s.created_at >= ?`,
    [open.openedAt],
  );

  const refunds = await driver.get<{ total: number }>(
    `SELECT COALESCE(SUM(r.amount_cents), 0) AS total
     FROM sale_returns r
     JOIN sales s ON s.id = r.sale_id
     WHERE r.refund_method = 'cash'
       AND s.status != 'voided'
       AND r.created_at >= ?`,
    [open.openedAt],
  );

  const expected =
    open.openingCents + (cash?.total ?? 0) - (refunds?.total ?? 0);
  const difference = countedCents - expected;
  const closedAt = nowIso();

  await driver.run(
    `UPDATE cash_sessions
     SET status = 'closed', counted_cents = ?, expected_cents = ?,
         difference_cents = ?, closed_at = ?, notes = ?
     WHERE id = ?`,
    [countedCents, expected, difference, closedAt, notes ?? open.notes, open.id],
  );

  return {
    ...open,
    status: 'closed',
    countedCents,
    expectedCents: expected,
    differenceCents: difference,
    closedAt,
    notes: notes ?? open.notes,
  };
}

export async function listCashSessions(
  driver: SqliteDriver,
  limit = 20,
): Promise<CashSession[]> {
  const rows = await driver.all<CashRow>(
    'SELECT * FROM cash_sessions ORDER BY opened_at DESC LIMIT ?',
    [limit],
  );
  return rows.map(toSession);
}

export interface CashSessionReport {
  salesCount: number;
  totalCents: number;
  taxCents: number;
  creditCents: number;
  cashCents: number;
  refundsCents: number;
  expectedCents: number;
  byMethod: PaymentMethodTotal[];
}

/** Resumen de ventas y cobros del turno (abierto o cerrado). */
export async function cashSessionReport(
  driver: SqliteDriver,
  session: CashSession,
): Promise<CashSessionReport> {
  const end = session.closedAt ?? nowIso();

  const sales = await driver.get<{ count: number; total: number; tax: number }>(
    `SELECT COUNT(*) AS count,
            COALESCE(SUM(total_cents), 0) AS total,
            COALESCE(SUM(tax_cents), 0) AS tax
     FROM sales
     WHERE status != 'voided' AND created_at >= ? AND created_at <= ?`,
    [session.openedAt, end],
  );

  const methods = await driver.all<{ method: string; total_cents: number }>(
    `SELECT p.method, COALESCE(SUM(p.amount_cents), 0) AS total_cents
     FROM payments p
     JOIN sales s ON s.id = p.sale_id
     WHERE s.status != 'voided' AND s.created_at >= ? AND s.created_at <= ?
     GROUP BY p.method
     ORDER BY total_cents DESC`,
    [session.openedAt, end],
  );

  const credit = await driver.get<{ total: number }>(
    `SELECT COALESCE(SUM(l.amount_cents), 0) AS total
     FROM customer_ledger l
     JOIN sales s ON s.id = l.sale_id
     WHERE l.type = 'charge' AND s.status != 'voided'
       AND s.created_at >= ? AND s.created_at <= ?`,
    [session.openedAt, end],
  );

  const byMethod = methods.map((row) => ({
    method: row.method,
    totalCents: row.total_cents,
  }));
  const cashCents = byMethod.find((method) => method.method === 'cash')?.totalCents ?? 0;

  const refunds = await driver.get<{ total: number }>(
    `SELECT COALESCE(SUM(r.amount_cents), 0) AS total
     FROM sale_returns r
     JOIN sales s ON s.id = r.sale_id
     WHERE r.refund_method = 'cash'
       AND s.status != 'voided'
       AND r.created_at >= ? AND r.created_at <= ?`,
    [session.openedAt, end],
  );
  const refundsCents = refunds?.total ?? 0;

  return {
    salesCount: sales?.count ?? 0,
    totalCents: sales?.total ?? 0,
    taxCents: sales?.tax ?? 0,
    creditCents: credit?.total ?? 0,
    cashCents,
    refundsCents,
    expectedCents:
      session.expectedCents ??
      session.openingCents + cashCents - refundsCents,
    byMethod,
  };
}
