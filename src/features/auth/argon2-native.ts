import { NativeModules } from 'react-native';

import { derivePinHash, PIN_ARGON_OPTIONS, type PinArgonOptions } from './pin-hash';

/**
 * Argon2id nativo cuando está disponible.
 *
 * En JavaScript (Motor Hermes) una derivación de 19 MiB tarda ~13 s en un
 * teléfono de gama media y dejaba la app en «verificando…». El módulo nativo
 * `ZafiroArgon2` calcula lo mismo en decenas de milisegundos, con el resultado
 * idéntico byte a byte (Argon2id v19, mismo salt y parámetros).
 *
 * Si el módulo no existe o falla, se usa la implementación en JavaScript para
 * no dejar al usuario sin acceso.
 */
interface NativeArgon2 {
  derive(
    password: string,
    saltHex: string,
    iterations: number,
    memoryKiB: number,
    parallelism: number,
    dkLen: number,
  ): Promise<string>;
}

const nativeArgon2 = NativeModules.ZafiroArgon2 as NativeArgon2 | undefined;

/** Deriva el hash del PIN con el camino más rápido disponible. */
export async function derivePinHashFast(
  pin: string,
  salt: string,
  options: PinArgonOptions = PIN_ARGON_OPTIONS,
): Promise<string> {
  if (nativeArgon2 && typeof nativeArgon2.derive === 'function') {
    try {
      const hash = await nativeArgon2.derive(
        pin,
        salt,
        options.t,
        options.m,
        options.p,
        options.dkLen,
      );
      if (typeof hash === 'string' && hash.length === options.dkLen * 2) {
        return hash;
      }
    } catch {
      // Cae al camino en JavaScript.
    }
  }
  return derivePinHash(pin, salt, options);
}
