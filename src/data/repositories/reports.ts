import type { SaleMode } from '@/domain/sale';

import type { SqliteDriver } from '../driver';

export interface PaymentMethodTotal {
  method: string;
  totalCents: number;
}

export interface DailyReport {
  date: string;
  salesCount: number;
  totalCents: number;
  taxCents: number;
  creditCents: number;
  byMethod: PaymentMethodTotal[];
}

export async function dailyReport(
  driver: SqliteDriver,
  date: string,
): Promise<DailyReport> {
  const sales = await driver.get<{ count: number; total: number; tax: number }>(
    `SELECT COUNT(*) AS count,
            COALESCE(SUM(total_cents), 0) AS total,
            COALESCE(SUM(tax_cents), 0) AS tax
     FROM sales
     WHERE date(created_at) = ? AND status != 'voided'`,
    [date],
  );

  const methods = await driver.all<{ method: string; total_cents: number }>(
    `SELECT p.method, COALESCE(SUM(p.amount_cents), 0) AS total_cents
     FROM payments p
     JOIN sales s ON s.id = p.sale_id
     WHERE date(s.created_at) = ? AND s.status != 'voided'
     GROUP BY p.method
     ORDER BY total_cents DESC`,
    [date],
  );

  const credit = await driver.get<{ total: number }>(
    `SELECT COALESCE(SUM(l.amount_cents), 0) AS total
     FROM customer_ledger l
     JOIN sales s ON s.id = l.sale_id
     WHERE l.type = 'charge' AND date(l.created_at) = ? AND s.status != 'voided'`,
    [date],
  );

  return {
    date,
    salesCount: sales?.count ?? 0,
    totalCents: sales?.total ?? 0,
    taxCents: sales?.tax ?? 0,
    creditCents: credit?.total ?? 0,
    byMethod: methods.map((row) => ({
      method: row.method,
      totalCents: row.total_cents,
    })),
  };
}

export interface RangeReport {
  from: string;
  to: string;
  salesCount: number;
  totalCents: number;
  taxCents: number;
  creditCents: number;
  cashCents: number;
  expensesCents: number;
  returnsCents: number;
  netCents: number;
  byMethod: PaymentMethodTotal[];
}

/** Resumen de ventas entre dos fechas ISO (desde incluido, hasta excluido). */
export async function rangeReport(
  driver: SqliteDriver,
  from: string,
  to: string,
): Promise<RangeReport> {
  const sales = await driver.get<{ count: number; total: number; tax: number }>(
    `SELECT COUNT(*) AS count,
            COALESCE(SUM(total_cents), 0) AS total,
            COALESCE(SUM(tax_cents), 0) AS tax
     FROM sales
     WHERE status != 'voided' AND created_at >= ? AND created_at < ?`,
    [from, to],
  );

  const methods = await driver.all<{ method: string; total_cents: number }>(
    `SELECT p.method, COALESCE(SUM(p.amount_cents), 0) AS total_cents
     FROM payments p
     JOIN sales s ON s.id = p.sale_id
     WHERE s.status != 'voided' AND s.created_at >= ? AND s.created_at < ?
     GROUP BY p.method
     ORDER BY total_cents DESC`,
    [from, to],
  );

  const credit = await driver.get<{ total: number }>(
    `SELECT COALESCE(SUM(l.amount_cents), 0) AS total
     FROM customer_ledger l
     JOIN sales s ON s.id = l.sale_id
     WHERE l.type = 'charge' AND s.status != 'voided'
       AND s.created_at >= ? AND s.created_at < ?`,
    [from, to],
  );

  const byMethod = methods.map((row) => ({
    method: row.method,
    totalCents: row.total_cents,
  }));

  const expenses = await driver.get<{ total: number }>(
    `SELECT COALESCE(SUM(COALESCE(base_cents, amount_cents)), 0) AS total
     FROM expenses
     WHERE created_at >= ? AND created_at < ?`,
    [from, to],
  );
  const totalCents = sales?.total ?? 0;
  const expensesCents = expenses?.total ?? 0;
  const returns = await driver.get<{ total: number }>(
    `SELECT COALESCE(SUM(r.amount_cents), 0) AS total
     FROM sale_returns r
     JOIN sales s ON s.id = r.sale_id
     WHERE s.status != 'voided'
       AND r.created_at >= ? AND r.created_at < ?`,
    [from, to],
  );
  const returnsCents = returns?.total ?? 0;

  return {
    from,
    to,
    salesCount: sales?.count ?? 0,
    totalCents,
    taxCents: sales?.tax ?? 0,
    creditCents: credit?.total ?? 0,
    cashCents: byMethod.find((method) => method.method === 'cash')?.totalCents ?? 0,
    expensesCents,
    returnsCents,
    netCents: totalCents - returnsCents - expensesCents,
    byMethod,
  };
}


export interface TopProduct {
  productId: string;
  name: string;
  quantity: number;
  totalCents: number;
  saleMode: SaleMode;
}

export async function topProducts(
  driver: SqliteDriver,
  limit = 10,
): Promise<TopProduct[]> {
  const rows = await driver.all<{
    product_id: string;
    name: string;
    sale_mode: string;
    net_quantity: number;
    total_cents: number;
  }>(
    `SELECT si.product_id, si.name,
            MAX(si.sale_mode) AS sale_mode,
            SUM(si.quantity) - COALESCE(SUM(r.quantity), 0) AS net_quantity,
            SUM(si.total_cents) - COALESCE(SUM(r.amount_cents), 0) AS total_cents
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     LEFT JOIN (
       SELECT sale_item_id, SUM(quantity) AS quantity, SUM(amount_cents) AS amount_cents
       FROM sale_returns GROUP BY sale_item_id
     ) r ON r.sale_item_id = si.id
     WHERE s.status != 'voided'
     GROUP BY si.product_id, si.name
     HAVING net_quantity > 0
     ORDER BY net_quantity DESC
     LIMIT ?`,
    [limit],
  );
  return rows.map((row) => ({
    productId: row.product_id,
    name: row.name,
    quantity: row.net_quantity,
    totalCents: row.total_cents,
    saleMode: row.sale_mode === 'weight' ? 'weight' : 'unit',
  }));
}

export async function topProductsBetween(
  driver: SqliteDriver,
  from: string,
  to: string,
  limit = 10,
): Promise<TopProduct[]> {
  const rows = await driver.all<{
    product_id: string;
    name: string;
    sale_mode: string;
    net_quantity: number;
    total_cents: number;
  }>(
    `SELECT si.product_id, si.name,
            MAX(si.sale_mode) AS sale_mode,
            SUM(si.quantity) - COALESCE(SUM(r.quantity), 0) AS net_quantity,
            SUM(si.total_cents) - COALESCE(SUM(r.amount_cents), 0) AS total_cents
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     LEFT JOIN (
       SELECT sale_item_id, SUM(quantity) AS quantity, SUM(amount_cents) AS amount_cents
       FROM sale_returns GROUP BY sale_item_id
     ) r ON r.sale_item_id = si.id
     WHERE s.status != 'voided' AND s.created_at >= ? AND s.created_at < ?
     GROUP BY si.product_id, si.name
     HAVING net_quantity > 0
     ORDER BY net_quantity DESC
     LIMIT ?`,
    [from, to, limit],
  );
  return rows.map((row) => ({
    productId: row.product_id,
    name: row.name,
    quantity: row.net_quantity,
    totalCents: row.total_cents,
    saleMode: row.sale_mode === 'weight' ? 'weight' : 'unit',
  }));
}

export interface Receivable {
  customerId: string;
  name: string;
  /** Saldo pendiente en centavos de dólar. */
  balanceCents: number;
}

export async function accountsReceivable(
  driver: SqliteDriver,
): Promise<Receivable[]> {
  const rows = await driver.all<{
    id: string;
    name: string;
    balance_cents: number;
  }>(
    `SELECT c.id, c.name,
            COALESCE(SUM(CASE WHEN l.type = 'charge'
                    THEN COALESCE(l.amount_usd_cents, l.amount_cents)
                    ELSE -COALESCE(l.amount_usd_cents, l.amount_cents) END), 0) AS balance_cents
     FROM customers c
     JOIN customer_ledger l ON l.customer_id = c.id
     GROUP BY c.id, c.name
     HAVING balance_cents > 0
     ORDER BY balance_cents DESC`,
  );
  return rows.map((row) => ({
    customerId: row.id,
    name: row.name,
    balanceCents: row.balance_cents,
  }));
}
