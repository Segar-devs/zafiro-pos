import type { SqliteDriver } from '../driver';
import { newId, nowIso } from '../ids';

export interface Category {
  id: string;
  name: string;
  sortOrder: number;
  createdAt: string;
}

interface CategoryRow {
  id: string;
  name: string;
  sort_order: number;
  created_at: string;
}

function toCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

export async function createCategory(
  driver: SqliteDriver,
  input: { name: string; sortOrder?: number },
): Promise<Category> {
  const name = input.name.trim();
  if (name.length < 2) {
    throw new Error('El nombre de la categoría es obligatorio');
  }
  const id = newId('cat');
  const now = nowIso();
  await driver.run(
    `INSERT INTO categories (id, name, sort_order, created_at)
     VALUES (?, ?, ?, ?)`,
    [id, name, input.sortOrder ?? 0, now],
  );
  return { id, name, sortOrder: input.sortOrder ?? 0, createdAt: now };
}

export async function listCategories(driver: SqliteDriver): Promise<Category[]> {
  const rows = await driver.all<CategoryRow>(
    'SELECT * FROM categories ORDER BY sort_order ASC, name COLLATE NOCASE',
  );
  return rows.map(toCategory);
}

export async function deleteCategory(
  driver: SqliteDriver,
  id: string,
): Promise<void> {
  await driver.run('DELETE FROM categories WHERE id = ?', [id]);
}
