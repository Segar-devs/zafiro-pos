import { usdCentsFrom, baseCentsFrom } from '@/domain/exchange';
import type { Currency } from '@/domain/money';

import type { SqliteDriver } from './driver';
import { nowIso } from './ids';
import { SCHEMA_SQL, SCHEMA_VERSION } from './schema';

/** Crea el esquema y siembra el negocio si la base es nueva. */
export async function migrate(driver: SqliteDriver): Promise<void> {
  const row = await driver.get<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;

  if (current < 1) {
    await driver.exec(SCHEMA_SQL);
    const now = nowIso();
    await driver.run(
      `INSERT OR IGNORE INTO business
        (id, name, currency_mode, base_currency, secondary_currency, exchange_rate,
         tax_rate, prices_include_tax, allow_negative_stock, cash_enabled,
         ticket_header, ticket_footer, created_at, updated_at)
       VALUES (1, 'Mi negocio', 'USD', 'USD', NULL, NULL, 0.16, 0, 0, 0, NULL, NULL, ?, ?)`,
      [now, now],
    );
    await driver.exec('PRAGMA user_version = 1');
  }

  // v2: venta por peso (proteínas y otros productos a granel).
  if (current < 2) {
    const productColumns = await driver.all<{ name: string }>(
      'PRAGMA table_info(products)',
    );
    if (!productColumns.some((column) => column.name === 'sale_mode')) {
      await driver.exec(
        "ALTER TABLE products ADD COLUMN sale_mode TEXT NOT NULL DEFAULT 'unit'",
      );
    }
    const itemColumns = await driver.all<{ name: string }>(
      'PRAGMA table_info(sale_items)',
    );
    if (!itemColumns.some((column) => column.name === 'sale_mode')) {
      await driver.exec(
        "ALTER TABLE sale_items ADD COLUMN sale_mode TEXT NOT NULL DEFAULT 'unit'",
      );
    }

    const businessColumns = await driver.all<{ name: string }>(
      'PRAGMA table_info(business)',
    );
    if (!businessColumns.some((column) => column.name === 'rate_source')) {
      await driver.exec(
        "ALTER TABLE business ADD COLUMN rate_source TEXT NOT NULL DEFAULT 'manual'",
      );
    }
    if (!businessColumns.some((column) => column.name === 'rate_updated_at')) {
      await driver.exec('ALTER TABLE business ADD COLUMN rate_updated_at TEXT');
    }

    await driver.exec('PRAGMA user_version = 2');
  }

  // v3: devoluciones parciales y gastos.
  if (current < 3) {
    await driver.exec(`
      CREATE TABLE IF NOT EXISTS sale_returns (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL REFERENCES sales(id),
        sale_item_id TEXT NOT NULL REFERENCES sale_items(id),
        product_id TEXT NOT NULL,
        name TEXT NOT NULL,
        quantity REAL NOT NULL,
        amount_cents INTEGER NOT NULL,
        currency TEXT NOT NULL CHECK (currency IN ('USD','VES')),
        refund_method TEXT NOT NULL CHECK (refund_method IN ('cash','card','transfer','mobile','none')),
        reason TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_returns_sale ON sale_returns(sale_id);
      CREATE INDEX IF NOT EXISTS idx_returns_created ON sale_returns(created_at);

      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        supplier TEXT,
        description TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        currency TEXT NOT NULL CHECK (currency IN ('USD','VES')),
        payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','card','transfer','mobile')),
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_expenses_created ON expenses(created_at);
    `);
    await driver.exec('PRAGMA user_version = 3');
  }

  // v4: importes en su moneda original + tasa del día y valor en dólares.
  // - Fiados: la deuda se lleva en USD y los bolívares se recalculan con la
  //   tasa del día del cobro.
  // - Gastos: el costo queda congelado con la tasa del día de la compra.
  if (current < 4) {
    const ledgerColumns = await driver.all<{ name: string }>(
      'PRAGMA table_info(customer_ledger)',
    );
    if (!ledgerColumns.some((column) => column.name === 'exchange_rate')) {
      await driver.exec('ALTER TABLE customer_ledger ADD COLUMN exchange_rate REAL');
    }
    if (!ledgerColumns.some((column) => column.name === 'amount_usd_cents')) {
      await driver.exec('ALTER TABLE customer_ledger ADD COLUMN amount_usd_cents INTEGER');
    }

    const expenseColumns = await driver.all<{ name: string }>(
      'PRAGMA table_info(expenses)',
    );
    if (!expenseColumns.some((column) => column.name === 'exchange_rate')) {
      await driver.exec('ALTER TABLE expenses ADD COLUMN exchange_rate REAL');
    }
    if (!expenseColumns.some((column) => column.name === 'amount_usd_cents')) {
      await driver.exec('ALTER TABLE expenses ADD COLUMN amount_usd_cents INTEGER');
    }
    if (!expenseColumns.some((column) => column.name === 'base_cents')) {
      await driver.exec('ALTER TABLE expenses ADD COLUMN base_cents INTEGER');
    }

    const business = await driver.get<{
      base_currency: string;
      exchange_rate: number | null;
    }>('SELECT base_currency, exchange_rate FROM business WHERE id = 1');
    const base: Currency = business?.base_currency === 'VES' ? 'VES' : 'USD';
    const fallbackRate = business?.exchange_rate ?? null;

    // Movimientos del cliente: los cargos heredan la tasa de su venta; los
    // abonos antiguos usan la tasa actual porque no se guardó la del día.
    const ledgerRows = await driver.all<{
      id: string;
      amount_cents: number;
      currency: string;
      ratio: number | null;
    }>(
      `SELECT l.id, l.amount_cents, l.currency,
              COALESCE(s.exchange_rate, ?) AS ratio
         FROM customer_ledger l
         LEFT JOIN sales s ON s.id = l.sale_id
        WHERE l.amount_usd_cents IS NULL`,
      [fallbackRate],
    );
    for (const entry of ledgerRows) {
      const currency = entry.currency as Currency;
      const usd = usdCentsFrom(entry.amount_cents, currency, entry.ratio, base);
      await driver.run(
        'UPDATE customer_ledger SET exchange_rate = ?, amount_usd_cents = ? WHERE id = ?',
        [entry.ratio, usd ?? entry.amount_cents, entry.id],
      );
    }

    const expenseRows = await driver.all<{
      id: string;
      amount_cents: number;
      currency: string;
    }>(
      `SELECT id, amount_cents, currency FROM expenses WHERE amount_usd_cents IS NULL`,
    );
    for (const expense of expenseRows) {
      const currency = expense.currency as Currency;
      const usd = usdCentsFrom(expense.amount_cents, currency, fallbackRate, base);
      const inBase = baseCentsFrom(expense.amount_cents, currency, fallbackRate, base);
      await driver.run(
        'UPDATE expenses SET exchange_rate = ?, amount_usd_cents = ?, base_cents = ? WHERE id = ?',
        [fallbackRate, usd ?? expense.amount_cents, inBase ?? expense.amount_cents, expense.id],
      );
    }

    await driver.exec('PRAGMA user_version = 4');
  }

  // v5: registro de actividad (quién cambió qué y cuándo).
  if (current < 5) {
    await driver.exec(`
      CREATE TABLE IF NOT EXISTS audit_log (
        id TEXT PRIMARY KEY,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        entity TEXT NOT NULL,
        entity_id TEXT,
        detail TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
    `);
    await driver.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }
}
