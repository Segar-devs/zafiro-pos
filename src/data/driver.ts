/**
 * Contrato mínimo de SQLite.
 *
 * La app usa `expo-sqlite`; las pruebas usan `node:sqlite`. Ambos implementan
 * esta interfaz, así los repositorios se prueban sin teléfono.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

export type SqlValue = string | number | null;

export interface SqliteDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<void>;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  get<T>(sql: string, params?: SqlValue[]): Promise<T | undefined>;
  transaction<T>(fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
  /** Conexión nativa, solo en la app (para backup/restore). */
  raw?: SQLiteDatabase;
}
