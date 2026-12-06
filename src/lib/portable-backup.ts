import { gcm } from '@noble/ciphers/aes.js';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as SQLite from 'expo-sqlite';

import type { SqliteDriver } from '@/data/driver';
import { migrate } from '@/data/migrate';
import { derivePinHashFast } from '@/features/auth/argon2-native';
import { PIN_ARGON_OPTIONS } from '@/features/auth/pin-hash';
import { isDatabaseEncrypted } from '@/data/expo-driver';
import * as SecureStore from '@/lib/secure-store';

/**
 * Copia portable: la base se exporta en claro y se cifra con una contraseña
 * elegida por el usuario (AES-256-GCM, clave derivada con Argon2id).
 *
 * A diferencia del backup `.db`, este archivo se puede restaurar en cualquier
 * teléfono: no depende de la clave del Keystore.
 */

const MAGIC = 'ZAFIRPOS1';
const SALT_LEN = 16;
const NONCE_LEN = 12;
const MIN_PASSWORD = 8;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let index = 0; index < out.length; index += 1) {
    out[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function stamp(): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}`;
}

async function keyFromPassword(password: string, salt: Uint8Array): Promise<Uint8Array> {
  const hex = await derivePinHashFast(password, toHex(salt), {
    ...PIN_ARGON_OPTIONS,
    dkLen: 32,
  });
  return hexToBytes(hex);
}

function assertPassword(password: string): void {
  if (password.trim().length < MIN_PASSWORD) {
    throw new Error(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`);
  }
}

/** Ruta real del sistema de archivos (SQLCipher no acepta `file://`). */
function pathOf(file: File): string {
  return file.uri.replace(/^file:\/\//, '');
}

/** Exporta la base en claro a un archivo temporal. */
async function exportPlain(raw: SQLite.SQLiteDatabase): Promise<Uint8Array> {
  if (!(await isDatabaseEncrypted())) {
    return raw.serializeAsync();
  }
  const target = new File(Paths.cache, 'zafiro-plain.db');
  if (target.exists) {
    target.delete();
  }
  target.create();
  await raw.execAsync(`ATTACH DATABASE '${pathOf(target)}' AS portable KEY '';`);
  try {
    await raw.execAsync('SELECT sqlcipher_export(portable);');
  } finally {
    await raw.execAsync('DETACH DATABASE portable;');
  }
  const bytes = await target.bytes();
  if (target.exists) {
    target.delete();
  }
  return bytes;
}

/** Crea el archivo portable y abre el menú para compartirlo. */
export async function createPortableBackup(
  driver: SqliteDriver,
  password: string,
): Promise<void> {
  assertPassword(password);
  const raw = driver.raw;
  if (!raw) {
    throw new Error('La copia portable solo está disponible en el teléfono.');
  }

  await driver.exec('PRAGMA wal_checkpoint(FULL);').catch(() => undefined);
  const plain = await exportPlain(raw);

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_LEN));
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(NONCE_LEN));
  const key = await keyFromPassword(password, salt);
  const ciphertext = gcm(key, nonce).encrypt(plain);

  const payload = concat([new TextEncoder().encode(MAGIC), salt, nonce, ciphertext]);
  const file = new File(Paths.cache, `zafiro-portable-${stamp()}.zafiro`);
  if (file.exists) {
    file.delete();
  }
  file.create();
  file.write(payload);

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Compartir no está disponible en este dispositivo.');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/octet-stream',
    dialogTitle: 'Copia portable de Zafiro POS',
  });
}

/** Restaura una copia portable. Devuelve el número de bytes restaurados. */
export async function restorePortableBackup(
  driver: SqliteDriver,
  password: string,
): Promise<number> {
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
    return 0;
  }

  const bytes = await new File(picked.assets[0].uri).bytes();
  const magic = new TextEncoder().encode(MAGIC);
  if (bytes.length < magic.length + SALT_LEN + NONCE_LEN + 16) {
    throw new Error('El archivo no es una copia de Zafiro POS.');
  }
  for (let index = 0; index < magic.length; index += 1) {
    if (bytes[index] !== magic[index]) {
      throw new Error('El archivo no es una copia de Zafiro POS.');
    }
  }
  const salt = bytes.slice(magic.length, magic.length + SALT_LEN);
  const nonce = bytes.slice(magic.length + SALT_LEN, magic.length + SALT_LEN + NONCE_LEN);
  const ciphertext = bytes.slice(magic.length + SALT_LEN + NONCE_LEN);

  const key = await keyFromPassword(password, salt);
  let plain: Uint8Array;
  try {
    plain = gcm(key, nonce).decrypt(ciphertext);
  } catch {
    throw new Error('Contraseña incorrecta o archivo dañado.');
  }

  const plainFile = new File(Paths.cache, 'zafiro-restore-plain.db');
  if (plainFile.exists) {
    plainFile.delete();
  }
  plainFile.create();
  plainFile.write(plain);

  const deviceKey = await SecureStore.getItemAsync('posapp.db.key');
  const encrypted = await isDatabaseEncrypted();

  if (!encrypted || !deviceKey) {
    // Base sin cifrar: se copia directamente.
    const source = await SQLite.openDatabaseAsync('zafiro-restore-plain.db');
    try {
      await SQLite.backupDatabaseAsync({ sourceDatabase: source, destDatabase: raw });
    } finally {
      await source.closeAsync();
      if (plainFile.exists) {
        plainFile.delete();
      }
    }
    await migrate(driver);
    return plain.length;
  }

  // Base cifrada: se re-cifra el archivo en claro con la clave del teléfono.
  const keyed = new File(Paths.cache, 'zafiro-restore-keyed.db');
  if (keyed.exists) {
    keyed.delete();
  }
  keyed.create();

  const source = await SQLite.openDatabaseAsync('zafiro-restore-plain.db');
  try {
    await source.execAsync(`ATTACH DATABASE '${pathOf(keyed)}' AS enc KEY "x'${deviceKey}'";`);
    try {
      await source.execAsync('SELECT sqlcipher_export(enc);');
    } finally {
      await source.execAsync('DETACH DATABASE enc;');
    }
  } finally {
    await source.closeAsync();
  }

  const keyedDb = await SQLite.openDatabaseAsync('zafiro-restore-keyed.db');
  try {
    await keyedDb.execAsync(`PRAGMA key = "x'${deviceKey}'";`);
    await keyedDb.getFirstAsync('SELECT COUNT(*) AS count FROM sqlite_master');
    await SQLite.backupDatabaseAsync({ sourceDatabase: keyedDb, destDatabase: raw });
  } finally {
    await keyedDb.closeAsync();
    if (plainFile.exists) {
      plainFile.delete();
    }
    if (keyed.exists) {
      keyed.delete();
    }
  }

  await migrate(driver);
  return plain.length;
}
