/**
 * Driver de SQLite para las pruebas en Node (sin teléfono).
 * No se importa desde la app: solo lo usa `scripts/test-local.ts`.
 */
/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';

import type { SqliteDriver, SqlValue } from '../src/data/driver';

export function openNodeDriver(): SqliteDriver {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');

  return {
    exec: async (sql) => {
      db.exec(sql);
    },
    run: async (sql, params = []) => {
      db.prepare(sql).run(...(params as SqlValue[]));
    },
    all: async <T>(sql: string, params: SqlValue[] = []) =>
      db.prepare(sql).all(...(params as SqlValue[])) as unknown as T[],
    get: async <T>(sql: string, params: SqlValue[] = []) =>
      (db.prepare(sql).get(...(params as SqlValue[])) as unknown as T | undefined) ??
      undefined,
    transaction: async <T>(fn: () => Promise<T>) => {
      db.exec('BEGIN');
      try {
        const result = await fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: async () => {
      db.close();
    },
  };
}
