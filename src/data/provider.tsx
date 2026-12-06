import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { ActivityIndicator, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { runAutoBackup } from '@/lib/backup';
import { useTheme } from '@/theme';

import { openExpoDriver } from './expo-driver';
import { migrate } from './migrate';
import type { SqliteDriver } from './driver';

interface DatabaseContextValue {
  driver: SqliteDriver;
  /** Sube tras una mutación para que los hooks recarguen. */
  version: number;
  bump: () => void;
}

const DatabaseContext = createContext<DatabaseContextValue | null>(null);

export function DatabaseProvider({ children }: PropsWithChildren) {
  const theme = useTheme();
  const [driver, setDriver] = useState<SqliteDriver | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const db = await openExpoDriver();
        await migrate(db);
        if (mounted) {
          setDriver(db);
          void runAutoBackup(db).catch(() => undefined);
        }
      } catch (cause) {
        if (mounted) {
          setError((cause as Error).message || 'Error desconocido');
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const value = useMemo<DatabaseContextValue | null>(
    () =>
      driver
        ? {
            driver,
            version,
            bump: () => setVersion((current) => current + 1),
          }
        : null,
    [driver, version],
  );

  if (error) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: theme.spacing.md,
          padding: theme.spacing.xl,
          backgroundColor: theme.colors.bg,
        }}
      >
        <AppText variant="title" center>
          No se pudo abrir la caja
        </AppText>
        <AppText variant="bodySmall" muted center>
          {error}
        </AppText>
      </View>
    );
  }

  if (!value) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: theme.spacing.md,
          backgroundColor: theme.colors.bg,
        }}
      >
        <ActivityIndicator color={theme.colors.accent} size="large" />
        <AppText variant="bodySmall" muted>
          Preparando la caja…
        </AppText>
      </View>
    );
  }

  return <DatabaseContext.Provider value={value}>{children}</DatabaseContext.Provider>;
}

export function useDatabase(): DatabaseContextValue {
  const context = useContext(DatabaseContext);
  if (!context) {
    throw new Error('useDatabase debe usarse dentro de DatabaseProvider');
  }
  return context;
}
