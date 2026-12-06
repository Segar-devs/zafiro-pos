import * as SecureStore from '@/lib/secure-store';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { useColorScheme } from 'react-native';

import {
  darkColors,
  layout,
  lightColors,
  motion,
  radius,
  shadow,
  spacing,
  typography,
  type Theme,
  type ThemeMode,
} from './tokens';

const KEY_THEME = 'posapp.theme';

const lightTheme: Theme = {
  colors: lightColors,
  spacing,
  radius,
  typography,
  motion,
  layout,
  shadow,
  isDark: false,
  mode: 'light',
  setMode: () => undefined,
};

const ThemeContext = createContext<Theme>(lightTheme);

export function ThemeProvider({ children }: PropsWithChildren) {
  const system = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('light');

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(KEY_THEME)
      .then((saved) => {
        if (active && (saved === 'light' || saved === 'dark' || saved === 'system')) {
          setModeState(saved);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void SecureStore.setItemAsync(KEY_THEME, next).catch(() => undefined);
  }, []);

  const isDark = mode === 'system' ? system === 'dark' : mode === 'dark';

  const value = useMemo<Theme>(
    () => ({
      colors: isDark ? darkColors : lightColors,
      spacing,
      radius,
      typography,
      motion,
      layout,
      shadow,
      isDark,
      mode,
      setMode,
    }),
    [isDark, mode, setMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}

export {
  colors,
  darkColors,
  layout,
  lightColors,
  motion,
  radius,
  shadow,
  spacing,
  typography,
  type Theme,
  type ThemeMode,
} from './tokens';
