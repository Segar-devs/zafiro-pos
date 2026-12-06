import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import * as SecureStore from '@/lib/secure-store';
import * as SQLite from 'expo-sqlite';

import type { SqliteDriver, SqlValue } from './driver';

const DB_KEY = 'posapp.db.key';
const DB_ENCRYPTED = 'posapp.db.encrypted';

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function getDatabaseKey(): Promise<string> {
  const existing = await SecureStore.getItemAsync(DB_KEY);
  if (existing) {
    return existing;
  }
  const key = toHex(Crypto.getRandomBytes(32));
  await SecureStore.setItemAsync(DB_KEY, key);
  return key;
}

function quoteKey(key: string): string {
  return `"x'${key}'"`;
}

function rawPath(uri: string): string {
  return uri.replace(/^file:\/\//, '');
}

function sqlPath(path: string): string {
  return path.replace(/'/g, "''");
}

function makeDriver(db: SQLite.SQLiteDatabase): SqliteDriver {
  return {
    raw: db,
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params = []) => {
      await db.runAsync(sql, params as SQLite.SQLiteBindValue[]);
    },
    all: <T>(sql: string, params: SqlValue[] = []) =>
      db.getAllAsync<T>(sql, params as SQLite.SQLiteBindValue[]),
    get: async <T>(sql: string, params: SqlValue[] = []) =>
      (await db.getFirstAsync<T>(sql, params as SQLite.SQLiteBindValue[])) ?? undefined,
    transaction: async <T>(fn: () => Promise<T>) => {
      let result!: T;
      await db.withTransactionAsync(async () => {
        result = await fn();
      });
      return result;
    },
    close: () => db.closeAsync(),
  };
}

async function applyKey(db: SQLite.SQLiteDatabase, key: string): Promise<void> {
  await db.execAsync(`PRAGMA key = ${quoteKey(key)};`);
}

async function verifyEncrypted(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.getFirstAsync('SELECT COUNT(*) AS count FROM sqlite_master');
}

/**
 * `PRAGMA cipher_version` solo devuelve algo si el binario incluye SQLCipher.
 * Evita marcar la base como cifrada cuando la compilación no trae cifrado.
 */
async function cipherAvailable(db: SQLite.SQLiteDatabase): Promise<boolean> {
  try {
    const row = await db.getFirstAsync<{ cipher_version: string | null }>(
      'PRAGMA cipher_version',
    );
    return Boolean(row?.cipher_version);
  } catch {
    return false;
  }
}

async function openWithKey(
  name: string,
  key: string,
): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(name);
  await applyKey(db, key);
  await verifyEncrypted(db);
  return db;
}

/**
 * Migra la base plana existente a SQLCipher.
 * Guarda una copia plana temporal; si algo falla, la restaura.
 */
async function encryptPlaintextDatabase(
  name: string,
  key: string,
): Promise<SQLite.SQLiteDatabase> {
  let db = await SQLite.openDatabaseAsync(name);
  const path = rawPath(db.databasePath);
  const encPath = `${path}.enc`;
  const safetyPath = `${path}.plain-backup`;
  const encFile = new File(encPath);
  const safetyFile = new File(safetyPath);
  let replaced = false;

  try {
    await db.execAsync('PRAGMA wal_checkpoint(FULL);');
    if (encFile.exists) {
      encFile.delete();
    }
    await db.execAsync(
      `ATTACH DATABASE '${sqlPath(encPath)}' AS encrypted KEY ${quoteKey(key)};`,
    );
    await db.getAllAsync("SELECT sqlcipher_export('encrypted') AS result;");
    await db.execAsync('DETACH DATABASE encrypted;');
    await db.closeAsync();

    const original = new File(path);
    if (safetyFile.exists) {
      safetyFile.delete();
    }
    await original.copy(safetyFile);

    original.delete();
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = new File(`${path}${suffix}`);
      if (sidecar.exists) {
        sidecar.delete();
      }
    }
    await encFile.move(original);
    replaced = true;

    const encrypted = await openWithKey(name, key);
    return encrypted;
  } catch (cause) {
    try {
      await db.closeAsync();
    } catch {
      // ya estaba cerrada
    }
    try {
      if (encFile.exists) {
        encFile.delete();
      }
    } catch {
      // nada
    }
    try {
      const original = new File(path);
      if (replaced && safetyFile.exists) {
        if (original.exists) {
          original.delete();
        }
        await safetyFile.copy(original);
      } else if (!original.exists && safetyFile.exists) {
        await safetyFile.copy(original);
      }
    } catch {
      // nada
    }
    await SecureStore.deleteItemAsync(DB_ENCRYPTED);
    throw cause;
  }
}

/** Indica si la base se abrió con SQLCipher en este dispositivo. */
export async function isDatabaseEncrypted(): Promise<boolean> {
  return (await SecureStore.getItemAsync(DB_ENCRYPTED)) === '1';
}

/** Driver real de la app (teléfono), con SQLCipher si está disponible. */
export async function openExpoDriver(databaseName = 'posapp.db'): Promise<SqliteDriver> {
  const key = await getDatabaseKey();
  const encryptedFlag = (await SecureStore.getItemAsync(DB_ENCRYPTED)) === '1';

  if (encryptedFlag) {
    try {
      const db = await openWithKey(databaseName, key);
      if (await cipherAvailable(db)) {
        // Si el arranque anterior dejó una copia plana de la migración, ya no hace falta.
        const safety = new File(`${rawPath(db.databasePath)}.plain-backup`);
        if (safety.exists) {
          safety.delete();
        }
        await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
        return makeDriver(db);
      }
      // El binario no trae SQLCipher: seguir en plano en vez de fingir cifrado.
      await db.closeAsync();
    } catch {
      // Puede ser una base plana con la bandera antigua: se intenta abrir sin clave.
    }
    await SecureStore.deleteItemAsync(DB_ENCRYPTED);
  }

  let db = await SQLite.openDatabaseAsync(databaseName);
  let version: { user_version: number } | undefined;
  try {
    version =
      (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version')) ??
      undefined;
  } catch {
    // La base ya estaba cifrada pero se perdió la bandera: se abre con la clave.
    await db.closeAsync();
    db = await openWithKey(databaseName, key);
    await SecureStore.setItemAsync(DB_ENCRYPTED, '1');
    await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    return makeDriver(db);
  }
  const hasSchema = (version?.user_version ?? 0) > 0;

  if (hasSchema) {
    if (await cipherAvailable(db)) {
      try {
        db = await encryptPlaintextDatabase(databaseName, key);
        await SecureStore.setItemAsync(DB_ENCRYPTED, '1');
      } catch {
        // Si la migración falla, la app sigue con la base plana.
        db = await SQLite.openDatabaseAsync(databaseName);
      }
    }
  } else if (await cipherAvailable(db)) {
    await applyKey(db, key);
    await verifyEncrypted(db);
    await SecureStore.setItemAsync(DB_ENCRYPTED, '1');
  }

  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  return makeDriver(db);
}
