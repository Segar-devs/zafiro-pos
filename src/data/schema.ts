/**
 * Esquema SQLite.
 *
 * Dinero en centavos (INTEGER). Cantidades y stock en REAL para admitir peso.
 * La tasa de cambio y el IVA se copian a cada venta (snapshot histórico).
 */

export const SCHEMA_VERSION = 5;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS business (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT 'Mi negocio',
  currency_mode TEXT NOT NULL DEFAULT 'USD' CHECK (currency_mode IN ('USD','VES','MIXED')),
  base_currency TEXT NOT NULL DEFAULT 'USD' CHECK (base_currency IN ('USD','VES')),
  secondary_currency TEXT CHECK (secondary_currency IN ('USD','VES')),
  exchange_rate REAL,
  rate_source TEXT NOT NULL DEFAULT 'manual' CHECK (rate_source IN ('manual','bcv','euro')),
  rate_updated_at TEXT,
  tax_rate REAL NOT NULL DEFAULT 0.16,
  prices_include_tax INTEGER NOT NULL DEFAULT 0,
  allow_negative_stock INTEGER NOT NULL DEFAULT 0,
  cash_enabled INTEGER NOT NULL DEFAULT 0,
  ticket_header TEXT,
  ticket_footer TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sku TEXT,
  category_id TEXT REFERENCES categories(id),
  price_cents INTEGER NOT NULL DEFAULT 0,
  cost_cents INTEGER NOT NULL DEFAULT 0,
  stock REAL NOT NULL DEFAULT 0,
  stock_min REAL NOT NULL DEFAULT 0,
  sale_mode TEXT NOT NULL DEFAULT 'unit' CHECK (sale_mode IN ('unit','weight')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_sku ON products(sku) WHERE sku IS NOT NULL;

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  type TEXT NOT NULL CHECK (type IN ('initial','purchase','sale','return','adjustment','void')),
  quantity REAL NOT NULL,
  reason TEXT,
  sale_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stock_product ON stock_movements(product_id, created_at);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);

CREATE TABLE IF NOT EXISTS customer_ledger (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  type TEXT NOT NULL CHECK (type IN ('charge','payment')),
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD','VES')),
  exchange_rate REAL,
  amount_usd_cents INTEGER,
  sale_id TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_customer ON customer_ledger(customer_id, created_at);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL,
  customer_id TEXT REFERENCES customers(id),
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid','partial','credit','voided')),
  subtotal_cents INTEGER NOT NULL,
  tax_cents INTEGER NOT NULL,
  total_cents INTEGER NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD','VES')),
  exchange_rate REAL,
  tax_rate REAL NOT NULL,
  prices_include_tax INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  voided_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_number ON sales(number);
CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at);

CREATE TABLE IF NOT EXISTS sale_items (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id),
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  quantity REAL NOT NULL,
  unit_price_cents INTEGER NOT NULL,
  sale_mode TEXT NOT NULL DEFAULT 'unit' CHECK (sale_mode IN ('unit','weight')),
  tax_rate REAL NOT NULL,
  subtotal_cents INTEGER NOT NULL,
  tax_cents INTEGER NOT NULL,
  total_cents INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id),
  method TEXT NOT NULL CHECK (method IN ('cash','card','transfer','mobile')),
  currency TEXT NOT NULL CHECK (currency IN ('USD','VES')),
  amount_cents INTEGER NOT NULL,
  exchange_rate REAL,
  reference TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_sale ON payments(sale_id);

CREATE TABLE IF NOT EXISTS cash_sessions (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opening_cents INTEGER NOT NULL,
  counted_cents INTEGER,
  expected_cents INTEGER,
  difference_cents INTEGER,
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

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
  exchange_rate REAL,
  amount_usd_cents INTEGER,
  base_cents INTEGER,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','card','transfer','mobile')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_expenses_created ON expenses(created_at);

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
`;
