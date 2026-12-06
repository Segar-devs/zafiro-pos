import { argon2idAsync } from '@noble/hashes/argon2.js';

/** Parámetros Argon2id para un PIN de 4–6 dígitos en un teléfono. */
export interface PinArgonOptions {
  t: number;
  m: number;
  p: number;
  dkLen: number;
  maxmem: number;
  asyncTick: number;
}

export const PIN_ARGON_OPTIONS: PinArgonOptions = {
  t: 2,
  m: 19456,
  p: 1,
  dkLen: 32,
  maxmem: 64 * 1024 * 1024,
  asyncTick: 10,
};

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let index = 0; index < out.length; index += 1) {
    out[index] = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16);
  }
  return out;
}

function pinToBytes(pin: string): Uint8Array {
  // El PIN solo admite dígitos; se evita depender de TextEncoder en Hermes.
  const out = new Uint8Array(pin.length);
  for (let index = 0; index < pin.length; index += 1) {
    out[index] = pin.charCodeAt(index) & 0xff;
  }
  return out;
}

/** Deriva el hash del PIN con Argon2id y devuelve hex. */
export async function derivePinHash(
  pin: string,
  salt: string,
  options: PinArgonOptions = PIN_ARGON_OPTIONS,
): Promise<string> {
  const result = await argon2idAsync(pinToBytes(pin), hexToBytes(salt), options);
  return toHex(result);
}

/** Comparación de hashes en tiempo constante (evita filtrar por tiempo). */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return diff === 0;
}
