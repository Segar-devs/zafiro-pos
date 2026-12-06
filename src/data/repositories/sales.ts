import { usdCentsFrom } from '@/domain/exchange';
import type { Currency } from '@/domain/money';
import {
  applyPayments,
  buildSaleLines,
  totalsOf,
  type Payment,
  type SaleLineInput,
  type SaleMode,
} from '@/domain/sale';
import { applyStock } from '@/domain/stock';

import type { SqliteDriver } from '../driver';
import { newId, nowIso } from '../ids';
import {
  listReturns,
  returnedByItem,
  type SaleReturn,
} from './returns';

export type SaleStatus = 'paid' | 'partial' | 'credit' | 'voided';

export interface CreateSaleInput {
  lines: SaleLineInput[];
  /** Pagos entregados por el cliente (puede sobrar; se calcula el cambio). */
  payments: Payment[];
  currency: Currency;
  customerId?: string | null;
  exchangeRate?: number | null;
  taxRate: number;
  pricesIncludeTax: boolean;
  allowNegativeStock?: boolean;
}

export interface CreatedSale {
  id: string;
  number: number;
  status: Exclude<SaleStatus, 'voided'>;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  paidCents: number;
  changeCents: number;
  creditCents: number;
}

export async function createSale(
  driver: SqliteDriver,
  input: CreateSaleInput,
): Promise<CreatedSale> {
  if (input.lines.length === 0) {
    throw new Error('La venta no tiene productos');
  }

  const lines = buildSaleLines(input.lines, input.currency);
  const totals = totalsOf(lines, input.currency);
  const applied = applyPayments(totals.total, input.payments);

  if (applied.credit.amount > 0 && !input.customerId) {
    throw new Error('Para dejar saldo pendiente hay que elegir un cliente');
  }

  const status: Exclude<SaleStatus, 'voided'> =
    applied.credit.amount > 0
      ? applied.paid.amount > 0
        ? 'partial'
        : 'credit'
      : 'paid';

  const id = newId('sale');
  const createdAt = nowIso();
  let number = 0;

  await driver.transaction(async () => {
    const numberRow = await driver.get<{ next: number }>(
      'SELECT COALESCE(MAX(number), 0) + 1 AS next FROM sales',
    );
    number = numberRow?.next ?? 1;

    await driver.run(
      `INSERT INTO sales
        (id, number, customer_id, status, subtotal_cents, tax_cents, total_cents,
         currency, exchange_rate, tax_rate, prices_include_tax, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        number,
        input.customerId ?? null,
        status,
        totals.subtotal.amount,
        totals.tax.amount,
        totals.total.amount,
        input.currency,
        input.exchangeRate ?? null,
        input.taxRate,
        input.pricesIncludeTax ? 1 : 0,
        createdAt,
      ],
    );

    for (const line of lines) {
      const product = await driver.get<{ stock: number }>(
        'SELECT stock FROM products WHERE id = ?',
        [line.productId],
      );
      if (!product) {
        throw new Error(`Producto no encontrado: ${line.productId}`);
      }

      const allow = input.allowNegativeStock ?? false;
      const nextStock = applyStock(product.stock, 'sale', line.quantity, allow);

      await driver.run('UPDATE products SET stock = ?, updated_at = ? WHERE id = ?', [
        nextStock,
        createdAt,
        line.productId,
      ]);

      await driver.run(
        `INSERT INTO sale_items
          (id, sale_id, product_id, name, quantity, unit_price_cents, sale_mode,
           tax_rate, subtotal_cents, tax_cents, total_cents)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId('item'),
          id,
          line.productId,
          line.name,
          line.quantity,
          line.unitPrice.amount,
          line.saleMode ?? 'unit',
          line.taxRate,
          line.subtotal.amount,
          line.tax.amount,
          line.total.amount,
        ],
      );

      await driver.run(
        `INSERT INTO stock_movements
          (id, product_id, type, quantity, reason, sale_id, created_at)
         VALUES (?, ?, 'sale', ?, ?, ?, ?)`,
        [newId('mov'), line.productId, line.quantity, `venta ${number}`, id, createdAt],
      );
    }

    for (const payment of applied.applied) {
      await driver.run(
        `INSERT INTO payments
          (id, sale_id, method, currency, amount_cents, exchange_rate, reference, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
        [
          newId('pay'),
          id,
          payment.method,
          payment.amount.currency,
          payment.amount.amount,
          input.exchangeRate ?? null,
          createdAt,
        ],
      );
    }

    if (applied.credit.amount > 0 && input.customerId) {
      const creditUsd =
        usdCentsFrom(
          applied.credit.amount,
          input.currency,
          input.exchangeRate ?? null,
          input.currency,
        ) ?? applied.credit.amount;
      await driver.run(
        `INSERT INTO customer_ledger
          (id, customer_id, type, amount_cents, currency, exchange_rate, amount_usd_cents,
           sale_id, note, created_at)
         VALUES (?, ?, 'charge', ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId('led'),
          input.customerId,
          applied.credit.amount,
          input.currency,
          input.exchangeRate ?? null,
          creditUsd,
          id,
          `venta ${number}`,
          createdAt,
        ],
      );
    }
  });

  return {
    id,
    number,
    status,
    subtotalCents: totals.subtotal.amount,
    taxCents: totals.tax.amount,
    totalCents: totals.total.amount,
    paidCents: applied.paid.amount,
    changeCents: applied.change.amount,
    creditCents: applied.credit.amount,
  };
}

export interface SaleSummary {
  id: string;
  number: number;
  customerId: string | null;
  customerName: string | null;
  status: SaleStatus;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  currency: Currency;
  createdAt: string;
  voidedAt: string | null;
}

interface SaleRow {
  id: string;
  number: number;
  customer_id: string | null;
  customer_name: string | null;
  status: string;
  subtotal_cents: number;
  tax_cents: number;
  total_cents: number;
  currency: string;
  created_at: string;
  voided_at: string | null;
}

function toSummary(row: SaleRow): SaleSummary {
  return {
    id: row.id,
    number: row.number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    status: row.status as SaleStatus,
    subtotalCents: row.subtotal_cents,
    taxCents: row.tax_cents,
    totalCents: row.total_cents,
    currency: row.currency as Currency,
    createdAt: row.created_at,
    voidedAt: row.voided_at,
  };
}

export type SaleStatusFilter = SaleStatus | 'all' | 'debt';

export interface SaleListFilter {
  limit?: number;
  /** Busca por número de ticket o nombre del cliente. */
  query?: string;
  status?: SaleStatusFilter;
  /** Fecha ISO mínima (incluida). */
  from?: string;
  /** Fecha ISO máxima (excluida). */
  to?: string;
}

export async function listSales(
  driver: SqliteDriver,
  filter: SaleListFilter = {},
): Promise<SaleSummary[]> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  const query = filter.query?.trim();

  if (query) {
    const like = `%${query}%`;
    where.push('(CAST(s.number AS TEXT) LIKE ? OR c.name LIKE ?)');
    params.push(like, like);
  }
  if (filter.status === 'debt') {
    where.push("s.status IN ('partial', 'credit')");
  } else if (filter.status && filter.status !== 'all') {
    where.push('s.status = ?');
    params.push(filter.status);
  }
  if (filter.from) {
    where.push('s.created_at >= ?');
    params.push(filter.from);
  }
  if (filter.to) {
    where.push('s.created_at < ?');
    params.push(filter.to);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  params.push(filter.limit ?? 100);

  const rows = await driver.all<SaleRow>(
    `SELECT s.*, c.name AS customer_name
     FROM sales s
     LEFT JOIN customers c ON c.id = s.customer_id
     ${whereSql}
     ORDER BY s.created_at DESC
     LIMIT ?`,
    params,
  );
  return rows.map(toSummary);
}

export async function listSalesByCustomer(
  driver: SqliteDriver,
  customerId: string,
  limit = 50,
): Promise<SaleSummary[]> {
  const rows = await driver.all<SaleRow>(
    `SELECT s.*, c.name AS customer_name
     FROM sales s
     LEFT JOIN customers c ON c.id = s.customer_id
     WHERE s.customer_id = ?
     ORDER BY s.created_at DESC
     LIMIT ?`,
    [customerId, limit],
  );
  return rows.map(toSummary);
}

export interface CustomerSaleItem {
  saleId: string;
  name: string;
  quantity: number;
  totalCents: number;
}

/** Productos comprados por un cliente, para el detalle de su cuenta. */
export async function listSaleItemsByCustomer(
  driver: SqliteDriver,
  customerId: string,
  limit = 200,
): Promise<CustomerSaleItem[]> {
  const rows = await driver.all<{
    sale_id: string;
    name: string;
    quantity: number;
    total_cents: number;
  }>(
    `SELECT si.sale_id, si.name, si.quantity, si.total_cents
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     WHERE s.customer_id = ?
     ORDER BY s.created_at DESC
     LIMIT ?`,
    [customerId, limit],
  );
  return rows.map((row) => ({
    saleId: row.sale_id,
    name: row.name,
    quantity: row.quantity,
    totalCents: row.total_cents,
  }));
}

export interface SaleItemRow {
  id: string;
  productId: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  saleMode: SaleMode;
  taxRate: number;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  returnedQuantity: number;
}

export interface SalePaymentRow {
  method: string;
  currency: Currency;
  amountCents: number;
  exchangeRate: number | null;
  reference: string | null;
}

export interface SaleDetail extends SaleSummary {
  items: SaleItemRow[];
  payments: SalePaymentRow[];
  returns: SaleReturn[];
  exchangeRate: number | null;
  taxRate: number;
  pricesIncludeTax: boolean;
  creditCents: number;
}

export async function getSale(
  driver: SqliteDriver,
  id: string,
): Promise<SaleDetail | null> {
  const row = await driver.get<
    SaleRow & { exchange_rate: number | null; tax_rate: number; prices_include_tax: number }
  >(
    `SELECT s.*, c.name AS customer_name
     FROM sales s
     LEFT JOIN customers c ON c.id = s.customer_id
     WHERE s.id = ?`,
    [id],
  );
  if (!row) {
    return null;
  }

  const items = await driver.all<{
    id: string;
    product_id: string;
    name: string;
    quantity: number;
    unit_price_cents: number;
    sale_mode: string;
    tax_rate: number;
    subtotal_cents: number;
    tax_cents: number;
    total_cents: number;
  }>('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY name', [id]);

  const returned = await returnedByItem(driver, id);
  const returns = await listReturns(driver, id);
  const returnedCredit = returns
    .filter((item) => item.refundMethod === 'none')
    .reduce((sum, item) => sum + item.amountCents, 0);

  const payments = await driver.all<{
    method: string;
    currency: string;
    amount_cents: number;
    exchange_rate: number | null;
    reference: string | null;
  }>('SELECT * FROM payments WHERE sale_id = ?', [id]);

  const credit = await driver.get<{ total: number }>(
    `SELECT COALESCE(SUM(amount_cents), 0) AS total
     FROM customer_ledger WHERE sale_id = ? AND type = 'charge'`,
    [id],
  );

  return {
    ...toSummary(row),
    exchangeRate: row.exchange_rate,
    taxRate: row.tax_rate,
    pricesIncludeTax: row.prices_include_tax === 1,
    creditCents: Math.max(0, (credit?.total ?? 0) - returnedCredit),
    items: items.map((item) => ({
      id: item.id,
      productId: item.product_id,
      name: item.name,
      quantity: item.quantity,
      unitPriceCents: item.unit_price_cents,
      saleMode: item.sale_mode === 'weight' ? 'weight' : 'unit',
      taxRate: item.tax_rate,
      subtotalCents: item.subtotal_cents,
      taxCents: item.tax_cents,
      totalCents: item.total_cents,
      returnedQuantity: returned[item.id] ?? 0,
    })),
    payments: payments.map((payment) => ({
      method: payment.method,
      currency: payment.currency as Currency,
      amountCents: payment.amount_cents,
      exchangeRate: payment.exchange_rate,
      reference: payment.reference,
    })),
    returns,
  };
}

/** Anula una venta: repone stock y revierte el cargo a crédito. No borra nada. */
export async function voidSale(driver: SqliteDriver, saleId: string): Promise<void> {
  await driver.transaction(async () => {
    const sale = await driver.get<{
      id: string;
      status: string;
      number: number;
      currency: string;
      exchange_rate: number | null;
    }>('SELECT id, status, number, currency, exchange_rate FROM sales WHERE id = ?', [
      saleId,
    ]);
    if (!sale) {
      throw new Error('Venta no encontrada');
    }
    if (sale.status === 'voided') {
      return;
    }

    const items = await driver.all<{
      id: string;
      product_id: string;
      quantity: number;
    }>('SELECT id, product_id, quantity FROM sale_items WHERE sale_id = ?', [saleId]);
    const returned = await returnedByItem(driver, saleId);
    const now = nowIso();

    for (const item of items) {
      const remaining = item.quantity - (returned[item.id] ?? 0);
      if (remaining <= 0) {
        continue;
      }
      const product = await driver.get<{ stock: number }>(
        'SELECT stock FROM products WHERE id = ?',
        [item.product_id],
      );
      if (!product) {
        continue;
      }
      await driver.run('UPDATE products SET stock = ?, updated_at = ? WHERE id = ?', [
        product.stock + remaining,
        now,
        item.product_id,
      ]);
      await driver.run(
        `INSERT INTO stock_movements
          (id, product_id, type, quantity, reason, sale_id, created_at)
         VALUES (?, ?, 'void', ?, ?, ?, ?)`,
        [
          newId('mov'),
          item.product_id,
          remaining,
          `anulación venta ${sale.number}`,
          saleId,
          now,
        ],
      );
    }

    const charge = await driver.get<{ total: number }>(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total
       FROM customer_ledger WHERE sale_id = ? AND type = 'charge'`,
      [saleId],
    );
    const returnedTotal = await driver.get<{ total: number }>(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total
       FROM sale_returns WHERE sale_id = ?`,
      [saleId],
    );
    const pending = (charge?.total ?? 0) - (returnedTotal?.total ?? 0);

    if (pending > 0) {
      const pendingUsd =
        usdCentsFrom(
          pending,
          sale.currency as Currency,
          sale.exchange_rate,
          sale.currency as Currency,
        ) ?? pending;
      await driver.run(
        `INSERT INTO customer_ledger
          (id, customer_id, type, amount_cents, currency, exchange_rate, amount_usd_cents,
           sale_id, note, created_at)
         VALUES (?, (SELECT customer_id FROM sales WHERE id = ?), 'payment', ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId('led'),
          saleId,
          pending,
          sale.currency,
          sale.exchange_rate,
          pendingUsd,
          saleId,
          `anulación venta ${sale.number}`,
          now,
        ],
      );
    }

    await driver.run(
      `UPDATE sales SET status = 'voided', voided_at = ? WHERE id = ?`,
      [now, saleId],
    );
  });
}
