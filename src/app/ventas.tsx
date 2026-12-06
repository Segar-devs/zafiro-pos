import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { AppText, Button, Card, Chip, EmptyState, Field, Screen } from '@/components/ui';
import type { SaleStatus, SaleStatusFilter } from '@/data/repositories/sales';
import { formatMoney, money } from '@/domain/money';
import { useSales } from '@/features/sales/use-sales';
import { useTheme } from '@/theme';

type Period = 'today' | 'week' | 'all';

const STATUS: Record<SaleStatus, { label: string; color: 'success' | 'warning' | 'danger' }> = {
  paid: { label: 'Pagada', color: 'success' },
  partial: { label: 'Con saldo', color: 'warning' },
  credit: { label: 'Fiada', color: 'warning' },
  voided: { label: 'Anulada', color: 'danger' },
};

function formatSaleDate(iso: string): string {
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

function startOfDay(daysAgo: number): string {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);
  return date.toISOString();
}

export default function SalesHistoryScreen() {
  const theme = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<SaleStatusFilter>('all');
  const [period, setPeriod] = useState<Period>('week');

  const from = useMemo(() => {
    if (period === 'all') {
      return undefined;
    }
    return startOfDay(period === 'week' ? 6 : 0);
  }, [period]);

  const filter = useMemo(
    () => ({ query, status, from, limit: 100 }),
    [query, status, from],
  );
  const { sales, loading, error } = useSales(filter);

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
          <AppText variant="title">Ventas</AppText>
          <AppText variant="caption" muted>
            Historial, cobros y anulaciones
          </AppText>
        </View>
        <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
      </View>

      <Card style={{ gap: theme.spacing.md }}>
        <Field
          label="Buscar"
          value={query}
          onChangeText={setQuery}
          placeholder="N.º de ticket o cliente"
        />

        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="label" muted>
            Estado
          </AppText>
          <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
            <Chip label="Todas" selected={status === 'all'} onPress={() => setStatus('all')} />
            <Chip
              label="Pagadas"
              selected={status === 'paid'}
              onPress={() => setStatus('paid')}
            />
            <Chip
              label="Con saldo"
              selected={status === 'debt'}
              onPress={() => setStatus('debt')}
            />
            <Chip
              label="Anuladas"
              selected={status === 'voided'}
              onPress={() => setStatus('voided')}
            />
          </View>
        </View>

        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="label" muted>
            Periodo
          </AppText>
          <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
            <Chip label="Hoy" selected={period === 'today'} onPress={() => setPeriod('today')} />
            <Chip label="7 días" selected={period === 'week'} onPress={() => setPeriod('week')} />
            <Chip label="Todo" selected={period === 'all'} onPress={() => setPeriod('all')} />
          </View>
        </View>
      </Card>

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

      {loading && sales.length === 0 ? (
        <AppText variant="bodySmall" muted>
          Cargando ventas…
        </AppText>
      ) : null}

      {!loading && sales.length === 0 ? (
        <EmptyState
          icon="receipt-outline"
          title="Sin ventas en este filtro"
          description="Prueba con otro periodo, otro estado o limpia la búsqueda."
        />
      ) : null}

      {sales.map((sale) => {
        const badge = STATUS[sale.status];
        return (
          <Pressable
            key={sale.id}
            accessibilityRole="button"
            accessibilityLabel={`Ticket ${sale.number}, ${badge.label}, ${formatMoney(
              money(sale.totalCents, sale.currency),
            )}`}
            onPress={() => router.push({ pathname: '/ticket', params: { id: sale.id } })}
            style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}
          >
            <Card style={{ gap: theme.spacing.sm }}>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: theme.spacing.sm,
                }}
              >
                <AppText variant="label">Ticket #{sale.number}</AppText>
                <AppText variant="caption" color={badge.color}>
                  {badge.label}
                </AppText>
              </View>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'flex-end',
                  gap: theme.spacing.sm,
                }}
              >
                <View style={{ flex: 1 }}>
                  <AppText variant="caption" muted>
                    {formatSaleDate(sale.createdAt)}
                  </AppText>
                  <AppText variant="caption" muted numberOfLines={1}>
                    {sale.customerName ?? 'Mostrador'}
                  </AppText>
                </View>
                <AppText variant="subtitle" style={{ fontVariant: ['tabular-nums'] }}>
                  {formatMoney(money(sale.totalCents, sale.currency))}
                </AppText>
              </View>
            </Card>
          </Pressable>
        );
      })}
    </Screen>
  );
}
