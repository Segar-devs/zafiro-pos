import { usdCentsFrom } from '@/domain/exchange';
import type { LedgerEntryType } from '@/domain/customer-ledger';
import type { Currency } from '@/domain/money';

import type { SqliteDriver } from '../driver';
import { newId, nowIso } from '../ids';

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  balanceCents: number;
  createdAt: string;
  updatedAt: string;
}

interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  balance_cents: number;
  created_at: string;
  updated_at: string;
}

function toCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    notes: row.notes,
    balanceCents: row.balance_cents,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_CUSTOMERS = `
  SELECT c.*,
    COALESCE((
      SELECT SUM(CASE WHEN l.type = 'charge' THEN COALESCE(l.amount_usd_cents, l.amount_cents) ELSE -COALESCE(l.amount_usd_cents, l.amount_cents) END)
      FROM customer_ledger l WHERE l.customer_id = c.id
    ), 0) AS balance_cents
  FROM customers c
`;

export async function createCustomer(
  driver: SqliteDriver,
  input: { name: string; phone?: string | null; notes?: string | null },
): Promise<Customer> {
  const name = input.name.trim();
  if (name.length < 2) {
    throw new Error('El nombre del cliente es obligatorio');
  }
  const id = newId('cust');
  const now = nowIso();
  await driver.run(
    `INSERT INTO customers (id, name, phone, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, name, input.phone?.trim() || null, input.notes?.trim() || null, now, now],
  );
  return (await getCustomer(driver, id))!;
}

export async function getCustomer(
  driver: SqliteDriver,
  id: string,
): Promise<Customer | null> {
  const row = await driver.get<CustomerRow>(`${SELECT_CUSTOMERS} WHERE c.id = ?`, [id]);
  return row ? toCustomer(row) : null;
}

/**
 * Busca un cliente por nombre (sin distinguir mayúsculas) o lo crea.
 * El POS ya no muestra un registro de clientes: el nombre se escribe en la venta.
 */
export async function ensureCustomerByName(
  driver: SqliteDriver,
  name: string,
): Promise<Customer> {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (clean.length < 2) {
    throw new Error('Escribe el nombre del cliente.');
  }
  const row = await driver.get<CustomerRow>(
    `${SELECT_CUSTOMERS} WHERE lower(c.name) = lower(?) LIMIT 1`,
    [clean],
  );
  if (row) {
    return toCustomer(row);
  }
  return createCustomer(driver, { name: clean });
}

export async function listCustomers(
  driver: SqliteDriver,
  query = '',
): Promise<Customer[]> {
  const term = query.trim();
  const rows = term
    ? await driver.all<CustomerRow>(
        `${SELECT_CUSTOMERS} WHERE c.name LIKE ? OR c.phone LIKE ?
         ORDER BY c.name COLLATE NOCASE`,
        [`%${term}%`, `%${term}%`],
      )
    : await driver.all<CustomerRow>(
        `${SELECT_CUSTOMERS} ORDER BY c.name COLLATE NOCASE`,
      );
  return rows.map(toCustomer);
}

export async function updateCustomer(
  driver: SqliteDriver,
  id: string,
  patch: { name?: string; phone?: string | null; notes?: string | null },
): Promise<Customer> {
  const current = await getCustomer(driver, id);
  if (!current) {
    throw new Error('Cliente no encontrado');
  }
  const next = { ...current, ...patch };
  await driver.run(
    `UPDATE customers SET name = ?, phone = ?, notes = ?, updated_at = ?
     WHERE id = ?`,
    [next.name, next.phone, next.notes, nowIso(), id],
  );
  return (await getCustomer(driver, id))!;
}

export interface LedgerEntry {
  id: string;
  customerId: string;
  type: LedgerEntryType;
  amountCents: number;
  currency: Currency;
  /** Tasa del día del movimiento (secundaria por base). */
  exchangeRate: number | null;
  /** Importe del movimiento convertido a centavos de dólar. */
  amountUsdCents: number;
  saleId: string | null;
  note: string | null;
  createdAt: string;
}

export async function addLedgerEntry(
  driver: SqliteDriver,
  input: {
    customerId: string;
    type: LedgerEntryType;
    amountCents: number;
    currency: Currency;
    exchangeRate?: number | null;
    amountUsdCents?: number | null;
    saleId?: string | null;
    note?: string | null;
  },
): Promise<void> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error('El importe del movimiento debe ser positivo');
  }
  await driver.run(
    `INSERT INTO customer_ledger
      (id, customer_id, type, amount_cents, currency, exchange_rate, amount_usd_cents,
       sale_id, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId('led'),
      input.customerId,
      input.type,
      input.amountCents,
      input.currency,
      input.exchangeRate ?? null,
      input.amountUsdCents ?? input.amountCents,
      input.saleId ?? null,
      input.note ?? null,
      nowIso(),
    ],
  );
}

/** Saldo del cliente en centavos de dólar (la deuda se lleva en USD). */
export async function customerBalance(
  driver: SqliteDriver,
  customerId: string,
): Promise<number> {
  const row = await driver.get<{ balance: number }>(
    `SELECT COALESCE(SUM(CASE WHEN type = 'charge'
              THEN COALESCE(amount_usd_cents, amount_cents)
              ELSE -COALESCE(amount_usd_cents, amount_cents) END), 0) AS balance
     FROM customer_ledger WHERE customer_id = ?`,
    [customerId],
  );
  return row?.balance ?? 0;
}

/**
 * Abono del cliente contra su saldo (fiado).
 *
 * El abono entra en su moneda original, pero se descuenta del saldo en dólares
 * con la tasa del día del pago: si debe $10 y paga Bs 300 a 60 Bs/$, queda
 * debiendo $5. Devuelve el saldo resultante en centavos de dólar.
 */
export async function payCredit(
  driver: SqliteDriver,
  customerId: string,
  amountCents: number,
  currency: Currency,
  options: {
    exchangeRate?: number | null;
    baseCurrency?: Currency;
    note?: string | null;
  } = {},
): Promise<number> {
  const base = options.baseCurrency ?? currency;
  const rate = options.exchangeRate ?? null;
  const usdCents =
    currency === 'USD'
      ? amountCents
      : (usdCentsFrom(amountCents, currency, rate, base) ?? amountCents);

  await addLedgerEntry(driver, {
    customerId,
    type: 'payment',
    amountCents,
    currency,
    exchangeRate: rate,
    amountUsdCents: usdCents,
    note: options.note ?? 'abono',
  });
  return customerBalance(driver, customerId);
}

export async function listLedger(
  driver: SqliteDriver,
  customerId: string,
  limit = 100,
): Promise<LedgerEntry[]> {
  const rows = await driver.all<{
    id: string;
    customer_id: string;
    type: string;
    amount_cents: number;
    currency: string;
    exchange_rate: number | null;
    amount_usd_cents: number | null;
    sale_id: string | null;
    note: string | null;
    created_at: string;
  }>(
    `SELECT * FROM customer_ledger
     WHERE customer_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [customerId, limit],
  );
  return rows.map((row) => ({
    id: row.id,
    customerId: row.customer_id,
    type: row.type as LedgerEntryType,
    amountCents: row.amount_cents,
    currency: row.currency as Currency,
    exchangeRate: row.exchange_rate,
    amountUsdCents: row.amount_usd_cents ?? row.amount_cents,
    saleId: row.sale_id,
    note: row.note,
    createdAt: row.created_at,
  }));
}
