import { baseCentsFrom, usdCentsFrom } from '@/domain/exchange';
import type { Currency } from '@/domain/money';

import type { SqliteDriver } from '../driver';
import { newId, nowIso } from '../ids';

export interface Expense {
  id: string;
  category: string;
  supplier: string | null;
  description: string;
  amountCents: number;
  currency: Currency;
  /** Tasa del día de la compra (secundaria por base). */
  exchangeRate: number | null;
  /** Costo equivalente en centavos de dólar, congelado a esa tasa. */
  amountUsdCents: number;
  /** Costo en la moneda base del negocio, para reportes. */
  baseCents: number;
  paymentMethod: string;
  createdAt: string;
}

interface ExpenseRow {
  id: string;
  category: string;
  supplier: string | null;
  description: string;
  amount_cents: number;
  currency: string;
  exchange_rate: number | null;
  amount_usd_cents: number | null;
  base_cents: number | null;
  payment_method: string;
  created_at: string;
}

function toExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    category: row.category,
    supplier: row.supplier,
    description: row.description,
    amountCents: row.amount_cents,
    currency: row.currency as Currency,
    exchangeRate: row.exchange_rate,
    amountUsdCents: row.amount_usd_cents ?? row.amount_cents,
    baseCents: row.base_cents ?? row.amount_cents,
    paymentMethod: row.payment_method,
    createdAt: row.created_at,
  };
}

export interface ExpenseInput {
  category: string;
  supplier?: string | null;
  description: string;
  amountCents: number;
  currency: Currency;
  /** Tasa del día de la compra; sin ella no se puede mostrar el otro precio. */
  exchangeRate?: number | null;
  /** Moneda base del negocio, para interpretar la tasa. */
  baseCurrency?: Currency;
  amountUsdCents?: number | null;
  paymentMethod: string;
  createdAt?: string;
}

export async function createExpense(
  driver: SqliteDriver,
  input: ExpenseInput,
): Promise<Expense> {
  const description = input.description.trim();
  if (description.length < 2) {
    throw new Error('Describe el gasto.');
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error('El monto del gasto debe ser mayor que 0.');
  }
  const id = newId('exp');
  const createdAt = input.createdAt ?? nowIso();
  const base = input.baseCurrency ?? input.currency;
  const rate = input.exchangeRate ?? null;
  const usdCents =
    input.amountUsdCents ??
    usdCentsFrom(input.amountCents, input.currency, rate, base) ??
    input.amountCents;
  const baseCents = baseCentsFrom(input.amountCents, input.currency, rate, base) ?? input.amountCents;
  await driver.run(
    `INSERT INTO expenses
      (id, category, supplier, description, amount_cents, currency, exchange_rate,
       amount_usd_cents, base_cents, payment_method, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.category.trim() || 'Otros',
      input.supplier?.trim() || null,
      description,
      input.amountCents,
      input.currency,
      rate,
      usdCents,
      baseCents,
      input.paymentMethod,
      createdAt,
    ],
  );
  return {
    id,
    category: input.category.trim() || 'Otros',
    supplier: input.supplier?.trim() || null,
    description,
    amountCents: input.amountCents,
    currency: input.currency,
    exchangeRate: rate,
    amountUsdCents: usdCents,
    baseCents,
    paymentMethod: input.paymentMethod,
    createdAt,
  };
}

export interface ExpenseFilter {
  from?: string;
  to?: string;
  limit?: number;
}

export async function listExpenses(
  driver: SqliteDriver,
  filter: ExpenseFilter = {},
): Promise<Expense[]> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filter.from) {
    where.push('created_at >= ?');
    params.push(filter.from);
  }
  if (filter.to) {
    where.push('created_at < ?');
    params.push(filter.to);
  }
  params.push(filter.limit ?? 100);
  const rows = await driver.all<ExpenseRow>(
    `SELECT * FROM expenses
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY created_at DESC
     LIMIT ?`,
    params,
  );
  return rows.map(toExpense);
}

export async function expenseTotal(
  driver: SqliteDriver,
  from: string,
  to: string,
): Promise<number> {
  const row = await driver.get<{ total: number }>(
    `SELECT COALESCE(SUM(COALESCE(base_cents, amount_usd_cents, amount_cents)), 0) AS total
     FROM expenses
     WHERE created_at >= ? AND created_at < ?`,
    [from, to],
  );
  return row?.total ?? 0;
}
