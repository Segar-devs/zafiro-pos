import type { Currency } from '@/domain/money';

import type { SqliteDriver } from '../driver';
import { newId, nowIso } from '../ids';

export type RefundMethod = 'cash' | 'card' | 'transfer' | 'mobile' | 'none';

export interface SaleReturn {
  id: string;
  saleId: string;
  saleItemId: string;
  productId: string;
  name: string;
  quantity: number;
  amountCents: number;
  currency: Currency;
  refundMethod: RefundMethod;
  reason: string | null;
  createdAt: string;
}

interface ReturnRow {
  id: string;
  sale_id: string;
  sale_item_id: string;
  product_id: string;
  name: string;
  quantity: number;
  amount_cents: number;
  currency: string;
  refund_method: string;
  reason: string | null;
  created_at: string;
}

function toReturn(row: ReturnRow): SaleReturn {
  return {
    id: row.id,
    saleId: row.sale_id,
    saleItemId: row.sale_item_id,
    productId: row.product_id,
    name: row.name,
    quantity: row.quantity,
    amountCents: row.amount_cents,
    currency: row.currency as Currency,
    refundMethod: row.refund_method as RefundMethod,
    reason: row.reason,
    createdAt: row.created_at,
  };
}

export async function listReturns(
  driver: SqliteDriver,
  saleId: string,
): Promise<SaleReturn[]> {
  const rows = await driver.all<ReturnRow>(
    'SELECT * FROM sale_returns WHERE sale_id = ? ORDER BY created_at DESC',
    [saleId],
  );
  return rows.map(toReturn);
}

export async function returnedByItem(
  driver: SqliteDriver,
  saleId: string,
): Promise<Record<string, number>> {
  const rows = await driver.all<{ sale_item_id: string; quantity: number }>(
    `SELECT sale_item_id, COALESCE(SUM(quantity), 0) AS quantity
     FROM sale_returns WHERE sale_id = ?
     GROUP BY sale_item_id`,
    [saleId],
  );
  return Object.fromEntries(rows.map((row) => [row.sale_item_id, row.quantity]));
}

export interface CreateReturnInput {
  saleId: string;
  saleItemId: string;
  quantity: number;
  refundMethod: RefundMethod;
  reason?: string | null;
}

/** Devuelve unidades/peso de una línea: repone stock y ajusta el fiado. */
export async function createReturn(
  driver: SqliteDriver,
  input: CreateReturnInput,
): Promise<SaleReturn> {
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new Error('La cantidad a devolver debe ser mayor que 0.');
  }

  const sale = await driver.get<{
    id: string;
    number: number;
    status: string;
    customer_id: string | null;
    currency: string;
  }>(
    'SELECT id, number, status, customer_id, currency FROM sales WHERE id = ?',
    [input.saleId],
  );
  if (!sale) {
    throw new Error('Venta no encontrada');
  }
  if (sale.status === 'voided') {
    throw new Error('La venta está anulada');
  }

  const item = await driver.get<{
    id: string;
    product_id: string;
    name: string;
    quantity: number;
    total_cents: number;
  }>(
    `SELECT id, product_id, name, quantity, total_cents
     FROM sale_items WHERE id = ? AND sale_id = ?`,
    [input.saleItemId, input.saleId],
  );
  if (!item) {
    throw new Error('Producto de la venta no encontrado');
  }

  const returned = await driver.get<{ quantity: number }>(
    `SELECT COALESCE(SUM(quantity), 0) AS quantity
     FROM sale_returns WHERE sale_item_id = ?`,
    [item.id],
  );
  const available = item.quantity - (returned?.quantity ?? 0);
  if (input.quantity > available + 1e-9) {
    throw new Error(`Solo quedan ${available} por devolver.`);
  }

  const amountCents = Math.max(
    1,
    Math.round((item.total_cents * input.quantity) / item.quantity),
  );
  const creditSale = sale.status === 'credit' || sale.status === 'partial';
  const refundMethod: RefundMethod = creditSale ? 'none' : input.refundMethod;
  const id = newId('ret');
  const now = nowIso();

  await driver.transaction(async () => {
    await driver.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [
      input.quantity,
      now,
      item.product_id,
    ]);
    await driver.run(
      `INSERT INTO stock_movements
        (id, product_id, type, quantity, reason, sale_id, created_at)
       VALUES (?, ?, 'return', ?, ?, ?, ?)`,
      [
        newId('mov'),
        item.product_id,
        input.quantity,
        `devolución venta ${sale.number}`,
        sale.id,
        now,
      ],
    );
    await driver.run(
      `INSERT INTO sale_returns
        (id, sale_id, sale_item_id, product_id, name, quantity, amount_cents,
         currency, refund_method, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        sale.id,
        item.id,
        item.product_id,
        item.name,
        input.quantity,
        amountCents,
        sale.currency,
        refundMethod,
        input.reason?.trim() || null,
        now,
      ],
    );
    if (creditSale && sale.customer_id) {
      await driver.run(
        `INSERT INTO customer_ledger
          (id, customer_id, type, amount_cents, currency, sale_id, note, created_at)
         VALUES (?, ?, 'payment', ?, ?, ?, ?, ?)`,
        [
          newId('led'),
          sale.customer_id,
          amountCents,
          sale.currency,
          sale.id,
          `devolución venta ${sale.number}`,
          now,
        ],
      );
    }
  });

  return {
    id,
    saleId: sale.id,
    saleItemId: item.id,
    productId: item.product_id,
    name: item.name,
    quantity: input.quantity,
    amountCents,
    currency: sale.currency as Currency,
    refundMethod,
    reason: input.reason?.trim() || null,
    createdAt: now,
  };
}
