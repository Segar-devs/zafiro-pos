import { usePreventScreenCapture as useNativeGuard } from 'expo-screen-capture';
import { Platform } from 'react-native';

/**
 * Bloquea capturas en Android. En la vista previa web no existe, así que se
 * sustituye por un no-op para no ensuciar la consola.
 */
export const usePreventScreenCapture: () => void =
  Platform.OS === 'web' ? () => undefined : useNativeGuard;
