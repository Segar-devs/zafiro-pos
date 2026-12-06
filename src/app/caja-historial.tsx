import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { AppText, Button, Card, EmptyState, Screen } from '@/components/ui';
import { useDatabase } from '@/data/provider';
import {
  listCashSessions,
  type CashSession,
} from '@/data/repositories/cash';
import { describeDifference } from '@/domain/cash';
import { formatMoney, money } from '@/domain/money';
import { useBusiness } from '@/features/settings/use-business';
import { useTheme } from '@/theme';

export default function CashHistoryScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { driver } = useDatabase();
  const { business } = useBusiness();
  const [sessions, setSessions] = useState<CashSession[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const rows = await listCashSessions(driver, 30);
        if (mounted) {
          setSessions(rows);
        }
      } catch (cause) {
        if (mounted) {
          setError((cause as Error).message);
        }
      } finally {
        if (mounted) {
          setLoaded(true);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [driver]);

  if (!business || !loaded) {
    return (
      <Screen>
        <AppText variant="bodySmall" muted>
          Cargando cajas…
        </AppText>
      </Screen>
    );
  }

  const currency = business.baseCurrency;
  const moneyOf = (cents: number) => formatMoney(money(cents, currency));

  return (
    <Screen scroll>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <View style={{ flex: 1 }}>
          <AppText variant="title">Cajas</AppText>
          <AppText variant="caption" muted>
            Cierres y arqueos anteriores
          </AppText>
        </View>
        <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
      </View>

      {error ? (
        <Card
          style={{
            backgroundColor: theme.colors.dangerSoft,
            borderColor: theme.colors.dangerSoft,
          }}
        >
          <AppText variant="caption" color="danger">
            {error}
          </AppText>
        </Card>
      ) : null}

      {sessions.length === 0 ? (
        <EmptyState
          icon="wallet-outline"
          title="Todavía no hay cajas"
          description="Abre una caja desde Venta para empezar a registrar turnos."
        />
      ) : null}

      {sessions.map((session) => {
        const difference = session.differenceCents ?? 0;
        const kind = describeDifference(difference);
        return (
          <Card key={session.id} style={{ gap: theme.spacing.sm }}>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <AppText variant="label">
                {session.status === 'open' ? 'Caja abierta' : 'Caja cerrada'}
              </AppText>
              <AppText
                variant="caption"
                color={session.status === 'open' ? 'warning' : 'success'}
              >
                {session.status === 'open' ? 'En curso' : 'Cerrada'}
              </AppText>
            </View>
            <AppText variant="caption" muted>
              Abierta: {formatDateTime(session.openedAt)}
            </AppText>
            {session.closedAt ? (
              <AppText variant="caption" muted>
                Cerrada: {formatDateTime(session.closedAt)}
              </AppText>
            ) : null}

            <View style={{ height: 1, backgroundColor: theme.colors.border }} />
            <Row label="Apertura" value={moneyOf(session.openingCents)} />
            {session.expectedCents !== null ? (
              <Row label="Esperado" value={moneyOf(session.expectedCents)} />
            ) : null}
            {session.countedCents !== null ? (
              <Row label="Contado" value={moneyOf(session.countedCents)} />
            ) : null}
            {session.status === 'closed' ? (
              <Row
                label={
                  kind === 'sobrante'
                    ? 'Sobrante'
                    : kind === 'faltante'
                      ? 'Faltante'
                      : 'Diferencia'
                }
                value={moneyOf(Math.abs(difference))}
                strong
              />
            ) : null}
            {session.notes ? (
              <AppText variant="caption" muted>
                Notas: {session.notes}
              </AppText>
            ) : null}
          </Card>
        );
      })}
    </Screen>
  );
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso.slice(0, 16).replace('T', ' ');
  }
  return date.toLocaleString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function Row({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
      <AppText variant={strong ? 'label' : 'bodySmall'} muted={!strong}>
        {label}
      </AppText>
      <AppText
        variant={strong ? 'subtitle' : 'bodySmall'}
        style={{ fontVariant: ['tabular-nums'] }}
      >
        {value}
      </AppText>
    </View>
  );
}
