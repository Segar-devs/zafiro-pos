import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

import * as SecureStore from '@/lib/secure-store';

import { derivePinHashFast } from './argon2-native';
import {
  PIN_ARGON_OPTIONS,
  timingSafeEqualHex,
  type PinArgonOptions,
} from './pin-hash';

const KEY_HASH = 'posapp.pin.hash';
const KEY_SALT = 'posapp.pin.salt';
const KEY_LENGTH = 'posapp.pin.length';
const KEY_BIOMETRIC = 'posapp.pin.biometric';
const KEY_ALGO = 'posapp.pin.algo';
const KEY_PARAMS = 'posapp.pin.params';
const KEY_FAILED = 'posapp.pin.failed';
const KEY_BLOCKED = 'posapp.pin.blockedUntil';
const KEY_ACTIVATED = 'posapp.activated';

/** Código de instalación que se pide una sola vez. */
export const ACTIVATION_PIN = '143125';

export async function isActivated(): Promise<boolean> {
  return (await SecureStore.getItemAsync(KEY_ACTIVATED)) === '1';
}

export async function markActivated(): Promise<void> {
  await SecureStore.setItemAsync(KEY_ACTIVATED, '1');
}

export interface PinConfig {
  length: number;
  biometricEnabled: boolean;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** Compatibilidad con PIN creados antes de Argon2. */
async function legacyHashPin(pin: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${salt}:${pin}`,
  );
}

function parseParams(raw: string | null): PinArgonOptions {
  if (!raw) {
    return PIN_ARGON_OPTIONS;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PinArgonOptions>;
    return {
      ...PIN_ARGON_OPTIONS,
      ...parsed,
      t: Number(parsed.t) || PIN_ARGON_OPTIONS.t,
      m: Number(parsed.m) || PIN_ARGON_OPTIONS.m,
      p: Number(parsed.p) || PIN_ARGON_OPTIONS.p,
      dkLen: Number(parsed.dkLen) || PIN_ARGON_OPTIONS.dkLen,
    };
  } catch {
    return PIN_ARGON_OPTIONS;
  }
}

export async function getPinConfig(): Promise<PinConfig | null> {
  const [hash, salt, length, biometric] = await Promise.all([
    SecureStore.getItemAsync(KEY_HASH),
    SecureStore.getItemAsync(KEY_SALT),
    SecureStore.getItemAsync(KEY_LENGTH),
    SecureStore.getItemAsync(KEY_BIOMETRIC),
  ]);
  if (!hash || !salt || !length) {
    return null;
  }
  return {
    length: Number(length),
    biometricEnabled: biometric === '1',
  };
}

export async function savePin(pin: string, biometricEnabled: boolean): Promise<void> {
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error('El PIN debe tener entre 4 y 6 dígitos.');
  }
  const salt = toHex(Crypto.getRandomBytes(16));
  const hash = await derivePinHashFast(pin, salt);
  await Promise.all([
    SecureStore.setItemAsync(KEY_SALT, salt),
    SecureStore.setItemAsync(KEY_HASH, hash),
    SecureStore.setItemAsync(KEY_LENGTH, String(pin.length)),
    SecureStore.setItemAsync(KEY_BIOMETRIC, biometricEnabled ? '1' : '0'),
    SecureStore.setItemAsync(KEY_ALGO, 'argon2id'),
    SecureStore.setItemAsync(KEY_PARAMS, JSON.stringify(PIN_ARGON_OPTIONS)),
    SecureStore.deleteItemAsync(KEY_FAILED),
    SecureStore.deleteItemAsync(KEY_BLOCKED),
  ]);
}

export async function verifyPin(pin: string): Promise<boolean> {
  const [hash, salt, algo, params, biometric] = await Promise.all([
    SecureStore.getItemAsync(KEY_HASH),
    SecureStore.getItemAsync(KEY_SALT),
    SecureStore.getItemAsync(KEY_ALGO),
    SecureStore.getItemAsync(KEY_PARAMS),
    SecureStore.getItemAsync(KEY_BIOMETRIC),
  ]);
  if (!hash || !salt) {
    return false;
  }

  if (algo === 'argon2id') {
    const derived = await derivePinHashFast(pin, salt, parseParams(params));
    return timingSafeEqualHex(derived, hash);
  }

  // PIN antiguo (SHA-256): si coincide, se actualiza a Argon2id.
  const legacy = await legacyHashPin(pin, salt);
  const ok = timingSafeEqualHex(legacy, hash);
  if (ok) {
    await savePin(pin, biometric === '1');
  }
  return ok;
}

export async function setBiometricEnabled(enabled: boolean): Promise<void> {
  await SecureStore.setItemAsync(KEY_BIOMETRIC, enabled ? '1' : '0');
}

/** Borra PIN, sal, longitud, algoritmo, intentos y preferencia de huella. */
export async function clearPin(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEY_HASH),
    SecureStore.deleteItemAsync(KEY_SALT),
    SecureStore.deleteItemAsync(KEY_LENGTH),
    SecureStore.deleteItemAsync(KEY_BIOMETRIC),
    SecureStore.deleteItemAsync(KEY_ALGO),
    SecureStore.deleteItemAsync(KEY_PARAMS),
    SecureStore.deleteItemAsync(KEY_FAILED),
    SecureStore.deleteItemAsync(KEY_BLOCKED),
  ]);
}

export interface PinLockout {
  failed: number;
  blockedUntil: number;
}

/** Lee intentos fallidos; si el bloqueo venció, los reinicia. */
export async function getPinLockout(): Promise<PinLockout> {
  const [failedRaw, blockedRaw] = await Promise.all([
    SecureStore.getItemAsync(KEY_FAILED),
    SecureStore.getItemAsync(KEY_BLOCKED),
  ]);
  let failed = Number(failedRaw) || 0;
  let blockedUntil = Number(blockedRaw) || 0;
  if (blockedUntil > 0 && blockedUntil <= Date.now()) {
    failed = 0;
    blockedUntil = 0;
    await Promise.all([
      SecureStore.deleteItemAsync(KEY_FAILED),
      SecureStore.deleteItemAsync(KEY_BLOCKED),
    ]);
  }
  return { failed, blockedUntil };
}

/** Suma un intento fallido y bloquea 30 s cada 5. Persiste al reiniciar. */
export async function recordPinFailure(): Promise<PinLockout> {
  const current = await getPinLockout();
  const failed = current.failed + 1;
  const blockedUntil = failed % 5 === 0 ? Date.now() + 30_000 : 0;
  await Promise.all([
    SecureStore.setItemAsync(KEY_FAILED, String(failed)),
    SecureStore.setItemAsync(KEY_BLOCKED, String(blockedUntil)),
  ]);
  return { failed, blockedUntil };
}

export async function clearPinFailures(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEY_FAILED),
    SecureStore.deleteItemAsync(KEY_BLOCKED),
  ]);
}

export async function canUseBiometrics(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }
  const [hardware, enrolled] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
  ]);
  return hardware && enrolled;
}

export async function authenticateBiometric(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: 'Desbloquear Zafiro POS',
    cancelLabel: 'Usar PIN',
    fallbackLabel: 'Usar PIN',
    disableDeviceFallback: true,
  });
  return result.success;
}
