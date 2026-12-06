import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Almacén seguro con respaldo para la vista previa en navegador.
 *
 * En Android usa `expo-secure-store` (Keystore). En web no existe, así que se
 * usa `localStorage`. La app real siempre corre en el teléfono, donde el
 * comportamiento es el de siempre.
 */
const isWeb = Platform.OS === 'web';

function webKey(key: string): string {
  return `posapp:${key}`;
}

export async function getItemAsync(key: string): Promise<string | null> {
  if (!isWeb) {
    return SecureStore.getItemAsync(key);
  }
  try {
    return globalThis.localStorage?.getItem(webKey(key)) ?? null;
  } catch {
    return null;
  }
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  if (!isWeb) {
    return SecureStore.setItemAsync(key, value);
  }
  try {
    globalThis.localStorage?.setItem(webKey(key), value);
  } catch {
    // Sin almacenamiento: la vista previa sigue, simplemente no persiste.
  }
}

export async function deleteItemAsync(key: string): Promise<void> {
  if (!isWeb) {
    return SecureStore.deleteItemAsync(key);
  }
  try {
    globalThis.localStorage?.removeItem(webKey(key));
  } catch {
    // Nada que borrar.
  }
}
