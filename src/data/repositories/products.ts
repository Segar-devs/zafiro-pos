import { applyAdjustment, applyStock, type StockMovementType } from '@/domain/stock';
import type { SaleMode } from '@/domain/sale';

import { recordAudit } from '@/data/audit';

import type { SqliteDriver } from '../driver';
import { newId, nowIso } from '../ids';

export interface Product {
  id: string;
  name: string;
  sku: string | null;
  categoryId: string | null;
  priceCents: number;
  costCents: number;
  stock: number;
  stockMin: number;
  saleMode: SaleMode;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ProductRow {
  id: string;
  name: string;
  sku: string | null;
  category_id: string | null;
  price_cents: number;
  cost_cents: number;
  stock: number;
  stock_min: number;
  sale_mode: string;
  active: number;
  created_at: string;
  updated_at: string;
}

function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    sku: row.sku,
    categoryId: row.category_id,
    priceCents: row.price_cents,
    costCents: row.cost_cents,
    stock: row.stock,
    stockMin: row.stock_min,
    saleMode: row.sale_mode === 'weight' ? 'weight' : 'unit',
    active: row.active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CreateProductInput {
  name: string;
  sku?: string | null;
  categoryId?: string | null;
  priceCents: number;
  costCents?: number;
  stock?: number;
  stockMin?: number;
  saleMode?: SaleMode;
  active?: boolean;
}

export async function createProduct(
  driver: SqliteDriver,
  input: CreateProductInput,
): Promise<Product> {
  const name = input.name.trim();
  if (name.length < 2) {
    throw new Error('El nombre del producto es obligatorio');
  }
  if (input.priceCents < 0) {
    throw new Error('El precio no puede ser negativo');
  }

  const id = newId('prod');
  const now = nowIso();
  const stock = input.stock ?? 0;

  await driver.transaction(async () => {
    await driver.run(
      `INSERT INTO products
        (id, name, sku, category_id, price_cents, cost_cents, stock, stock_min,
         sale_mode, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        name,
        input.sku?.trim() || null,
        input.categoryId ?? null,
        input.priceCents,
        input.costCents ?? 0,
        stock,
        input.stockMin ?? 0,
        input.saleMode ?? 'unit',
        input.active === false ? 0 : 1,
        now,
        now,
      ],
    );

    if (stock !== 0) {
      await driver.run(
        `INSERT INTO stock_movements
          (id, product_id, type, quantity, reason, sale_id, created_at)
         VALUES (?, ?, 'initial', ?, 'stock inicial', NULL, ?)`,
        [newId('mov'), id, Math.abs(stock), now],
      );
    }
  });

  return (await getProduct(driver, id))!;
}

export async function getProduct(
  driver: SqliteDriver,
  id: string,
): Promise<Product | null> {
  const row = await driver.get<ProductRow>('SELECT * FROM products WHERE id = ?', [id]);
  return row ? toProduct(row) : null;
}

export interface ProductPatch {
  name?: string;
  sku?: string | null;
  categoryId?: string | null;
  priceCents?: number;
  costCents?: number;
  stockMin?: number;
  saleMode?: SaleMode;
  active?: boolean;
}

export async function updateProduct(
  driver: SqliteDriver,
  id: string,
  patch: ProductPatch,
): Promise<Product> {
  const current = await getProduct(driver, id);
  if (!current) {
    throw new Error('Producto no encontrado');
  }

  const next = { ...current, ...patch };
  await driver.run(
    `UPDATE products SET
       name = ?, sku = ?, category_id = ?, price_cents = ?, cost_cents = ?,
       stock_min = ?, sale_mode = ?, active = ?, updated_at = ?
     WHERE id = ?`,
    [
      next.name,
      next.sku,
      next.categoryId,
      next.priceCents,
      next.costCents,
      next.stockMin,
      next.saleMode,
      next.active ? 1 : 0,
      nowIso(),
      id,
    ],
  );
  if (current.priceCents !== next.priceCents) {
    const before = (current.priceCents / 100).toFixed(2).replace('.', ',');
    const after = (next.priceCents / 100).toFixed(2).replace('.', ',');
    await recordAudit(driver, {
      action: 'Precio actualizado',
      entity: 'producto',
      entityId: id,
      detail: `${next.name}: ${before} → ${after}`,
    });
  }
  return (await getProduct(driver, id))!;
}

/**
 * Multiplica precios y costos del catálogo por un factor de moneda.
 * Las cantidades y el stock no se tocan.
 */
export async function convertProductPrices(
  driver: SqliteDriver,
  factor: number,
  wrapInTransaction = true,
): Promise<number> {
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new Error('El factor de conversión no es válido');
  }
  let updated = 0;
  const now = nowIso();
  const work = async () => {
    const rows = await driver.all<{
      id: string;
      price_cents: number;
      cost_cents: number;
    }>('SELECT id, price_cents, cost_cents FROM products');
    for (const row of rows) {
      await driver.run(
        'UPDATE products SET price_cents = ?, cost_cents = ?, updated_at = ? WHERE id = ?',
        [
          Math.round(row.price_cents * factor),
          Math.round(row.cost_cents * factor),
          now,
          row.id,
        ],
      );
      updated += 1;
    }
  };
  if (wrapInTransaction) {
    await driver.transaction(work);
  } else {
    await work();
  }
  return updated;
}

/**
 * Elimina un producto. Si tiene ventas o movimientos, se desactiva para no
 * romper el histórico y desaparece de la venta.
 */
export async function deleteProduct(
  driver: SqliteDriver,
  id: string,
): Promise<'deleted' | 'archived'> {
  const sales = await driver.get<{ count: number }>(
    'SELECT COUNT(*) AS count FROM sale_items WHERE product_id = ?',
    [id],
  );
  const movements = await driver.get<{ count: number }>(
    `SELECT COUNT(*) AS count FROM stock_movements
     WHERE product_id = ? AND type != 'initial'`,
    [id],
  );
  if ((sales?.count ?? 0) === 0 && (movements?.count ?? 0) === 0) {
    await driver.run('DELETE FROM stock_movements WHERE product_id = ?', [id]);
    await driver.run('DELETE FROM products WHERE id = ?', [id]);
    return 'deleted';
  }
  await driver.run('UPDATE products SET active = 0, updated_at = ? WHERE id = ?', [
    nowIso(),
    id,
  ]);
  return 'archived';
}

export async function listProducts(
  driver: SqliteDriver,
  query = '',
  includeInactive = false,
): Promise<Product[]> {
  const term = query.trim();
  const active = includeInactive ? '' : 'AND active = 1';
  const rows = term
    ? await driver.all<ProductRow>(
        `SELECT * FROM products
         WHERE (name LIKE ? OR sku LIKE ?) ${active}
         ORDER BY name COLLATE NOCASE`,
        [`%${term}%`, `%${term}%`],
      )
    : await driver.all<ProductRow>(
        `SELECT * FROM products WHERE 1 = 1 ${active} ORDER BY name COLLATE NOCASE`,
      );
  return rows.map(toProduct);
}

export interface StockMovement {
  id: string;
  productId: string;
  type: StockMovementType;
  quantity: number;
  reason: string | null;
  saleId: string | null;
  createdAt: string;
}

export async function adjustStock(
  driver: SqliteDriver,
  productId: string,
  type: StockMovementType,
  quantity: number,
  reason: string | null = null,
  allowNegative = false,
): Promise<Product> {
  return driver.transaction(async () => {
    const product = await getProduct(driver, productId);
    if (!product) {
      throw new Error('Producto no encontrado');
    }
    const next =
      type === 'adjustment'
        ? applyAdjustment(product.stock, quantity, allowNegative)
        : applyStock(product.stock, type, quantity, allowNegative);
    const now = nowIso();
    await driver.run('UPDATE products SET stock = ?, updated_at = ? WHERE id = ?', [
      next,
      now,
      productId,
    ]);
    await driver.run(
      `INSERT INTO stock_movements
        (id, product_id, type, quantity, reason, sale_id, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?)`,
      [newId('mov'), productId, type, quantity, reason, now],
    );
    await recordAudit(driver, {
      action: 'Stock ajustado',
      entity: 'producto',
      entityId: productId,
      detail: `${product.name}: ${quantity > 0 ? '+' : ''}${quantity}${
        reason ? ` · ${reason}` : ''
      }`,
    });
    return { ...product, stock: next, updatedAt: now };
  });
}

export async function listStockMovements(
  driver: SqliteDriver,
  productId: string,
  limit = 50,
): Promise<StockMovement[]> {
  const rows = await driver.all<{
    id: string;
    product_id: string;
    type: string;
    quantity: number;
    reason: string | null;
    sale_id: string | null;
    created_at: string;
  }>(
    `SELECT * FROM stock_movements
     WHERE product_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [productId, limit],
  );
  return rows.map((row) => ({
    id: row.id,
    productId: row.product_id,
    type: row.type as StockMovementType,
    quantity: row.quantity,
    reason: row.reason,
    saleId: row.sale_id,
    createdAt: row.created_at,
  }));
}
