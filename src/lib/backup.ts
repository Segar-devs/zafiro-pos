import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as SecureStore from '@/lib/secure-store';
import * as SQLite from 'expo-sqlite';

import type { SqliteDriver } from '@/data/driver';
import { migrate } from '@/data/migrate';

const KEY_AUTO = 'posapp.backup.auto';
const KEY_LAST = 'posapp.backup.last';
const AUTO_DIR = 'backups';
const KEEP = 7;

function stamp(): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}`;
}

async function writeBackupFile(bytes: Uint8Array, name: string): Promise<File> {
  const target = new File(Paths.cache, name);
  if (target.exists) {
    target.delete();
  }
  target.create();
  await target.write(bytes);
  return target;
}

/** Genera una copia de la base y abre el menú para guardarla/compartirla. */
export async function shareBackup(driver: SqliteDriver): Promise<void> {
  const raw = driver.raw;
  if (!raw) {
    throw new Error('La copia de seguridad solo está disponible en el teléfono.');
  }
  await driver.exec('PRAGMA wal_checkpoint(FULL);').catch(() => undefined);
  const bytes = await raw.serializeAsync();
  const file = await writeBackupFile(bytes, `posapp-backup-${stamp()}.db`);

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Compartir no está disponible en este dispositivo.');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/octet-stream',
    dialogTitle: 'Copia de seguridad de Zafiro POS',
    UTI: 'public.database',
  });
}

/**
 * Restaura una copia cifrada usando la clave del teléfono.
 * Devuelve `false` si la copia no es SQLCipher o no se puede abrir.
 */
async function restoreEncryptedFile(
  raw: SQLite.SQLiteDatabase,
  bytes: Uint8Array,
): Promise<boolean> {
  const key = await SecureStore.getItemAsync('posapp.db.key');
  if (!key) {
    return false;
  }
  const tempName = 'posapp-restore-temp.db';
  let temp = await SQLite.openDatabaseAsync(tempName);
  const tempPath = temp.databasePath.replace(/^file:\/\//, '');
  await temp.closeAsync();

  const tempFile = new File(tempPath);
  if (tempFile.exists) {
    tempFile.delete();
  }
  tempFile.create();
  await tempFile.write(bytes);

  let restored: SQLite.SQLiteDatabase | null = null;
  try {
    restored = await SQLite.openDatabaseAsync(tempName);
    await restored.execAsync(`PRAGMA key = "x'${key}'";`);
    await restored.getFirstAsync('SELECT COUNT(*) AS count FROM sqlite_master');
    await SQLite.backupDatabaseAsync({
      sourceDatabase: restored,
      destDatabase: raw,
    });
    return true;
  } finally {
    if (restored) {
      await restored.closeAsync();
    }
    if (tempFile.exists) {
      tempFile.delete();
    }
  }
}

/**
 * Restaura una copia elegida por el usuario. Antes guarda una copia de la base
 * actual en caché; si la restauración falla, intenta volver a ella.
 */
export async function restoreBackup(driver: SqliteDriver): Promise<string | null> {
  const raw = driver.raw;
  if (!raw) {
    throw new Error('La restauración solo está disponible en el teléfono.');
  }

  const picked = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (picked.canceled || !picked.assets[0]) {
    return null;
  }

  const asset = picked.assets[0];
  const file = new File(asset.uri);
  const bytes = await file.bytes();
  if (bytes.length === 0) {
    throw new Error('El archivo de copia está vacío.');
  }

  await driver.exec('PRAGMA wal_checkpoint(FULL);').catch(() => undefined);
  const safety = await raw.serializeAsync();

  try {
    if (await restoreEncryptedFile(raw, bytes).catch(() => false)) {
      await migrate(driver);
      return asset.name ?? 'copia de seguridad';
    }

    const restored = await SQLite.deserializeDatabaseAsync(bytes);
    try {
      await SQLite.backupDatabaseAsync({
        sourceDatabase: restored,
        destDatabase: raw,
      });
    } finally {
      await restored.closeAsync();
    }
    await migrate(driver);
    return asset.name ?? 'copia de seguridad';
  } catch (cause) {
    try {
      if (await restoreEncryptedFile(raw, safety).catch(() => false)) {
        await migrate(driver);
      } else {
        const rollback = await SQLite.deserializeDatabaseAsync(safety);
        try {
          await SQLite.backupDatabaseAsync({
            sourceDatabase: rollback,
            destDatabase: raw,
          });
        } finally {
          await rollback.closeAsync();
        }
        await migrate(driver);
      }
    } catch {
      // Si tampoco se puede volver atrás, se informa el error original.
    }
    throw new Error(
      `No se pudo restaurar la copia: ${(cause as Error).message || 'archivo inválido'}`,
    );
  }
}

function autoDir(): Directory {
  return new Directory(Paths.document, AUTO_DIR);
}

function ensureAutoDir(): Directory {
  const dir = autoDir();
  if (!dir.exists) {
    dir.create();
  }
  return dir;
}

function autoFiles(): File[] {
  const dir = autoDir();
  if (!dir.exists) {
    return [];
  }
  return dir
    .list()
    .filter((entry): entry is File => entry instanceof File)
    .filter((file) => file.name.startsWith('auto-') && file.name.endsWith('.db'))
    .sort((a, b) => b.name.localeCompare(a.name));
}

export interface AutoBackupInfo {
  enabled: boolean;
  lastAt: string | null;
  count: number;
}

export async function getAutoBackupInfo(): Promise<AutoBackupInfo> {
  const [enabled, lastAt] = await Promise.all([
    SecureStore.getItemAsync(KEY_AUTO),
    SecureStore.getItemAsync(KEY_LAST),
  ]);
  return {
    enabled: enabled === '1',
    lastAt,
    count: autoFiles().length,
  };
}

export async function setAutoBackupEnabled(enabled: boolean): Promise<void> {
  await SecureStore.setItemAsync(KEY_AUTO, enabled ? '1' : '0');
}

/**
 * Copia automática local (una vez al día). Guarda hasta 7 archivos en
 * `document/backups` y no interrumpe la app si falla.
 */
export async function runAutoBackup(
  driver: SqliteDriver,
  force = false,
): Promise<string | null> {
  const enabled = (await SecureStore.getItemAsync(KEY_AUTO)) === '1';
  if (!enabled && !force) {
    return null;
  }
  const last = await SecureStore.getItemAsync(KEY_LAST);
  if (!force && last) {
    const lastTime = new Date(last).getTime();
    if (Number.isFinite(lastTime) && Date.now() - lastTime < 24 * 60 * 60 * 1000) {
      return null;
    }
  }
  const raw = driver.raw;
  if (!raw) {
    return null;
  }

  await driver.exec('PRAGMA wal_checkpoint(FULL);').catch(() => undefined);
  const bytes = await raw.serializeAsync();
  const dir = ensureAutoDir();
  const target = new File(dir, `auto-${stamp()}.db`);
  if (target.exists) {
    target.delete();
  }
  target.create();
  await target.write(bytes);

  const files = autoFiles();
  for (const file of files.slice(KEEP)) {
    file.delete();
  }
  await SecureStore.setItemAsync(KEY_LAST, new Date().toISOString());
  return target.uri;
}

/** Comparte la copia automática más reciente (para guardarla fuera del teléfono). */
export async function shareLatestAutoBackup(): Promise<void> {
  const [latest] = autoFiles();
  if (!latest) {
    throw new Error('Todavía no hay una copia automática.');
  }
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Compartir no está disponible en este dispositivo.');
  }
  await Sharing.shareAsync(latest.uri, {
    mimeType: 'application/octet-stream',
    dialogTitle: 'Copia automática de Zafiro POS',
    UTI: 'public.database',
  });
}
