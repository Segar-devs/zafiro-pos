import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { AppText, Button, Card, EmptyState, Field, Screen } from '@/components/ui';
import { vesCentsFromUsd } from '@/domain/exchange';
import { formatMoney, formatOfficialRate, money } from '@/domain/money';
import { useReceivables } from '@/features/reports/use-reports';
import { useBusiness } from '@/features/settings/use-business';
import { useTheme } from '@/theme';

function formatRateDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso.slice(0, 10);
  }
  return date.toLocaleDateString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export default function ReceivablesScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { business } = useBusiness();
  const { items } = useReceivables();
  const [query, setQuery] = useState('');

  const base = business?.baseCurrency ?? 'USD';
  const rate = business?.exchangeRate ?? null;
  // La deuda vive en dólares; los bolívares cambian todos los días con la tasa.
  const total = items.reduce((sum, item) => sum + item.balanceCents, 0);
  const totalVes = vesCentsFromUsd(total, rate, base);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term ? items.filter((item) => item.name.toLowerCase().includes(term)) : items;
  }, [items, query]);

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
          <AppText variant="title">Por cobrar</AppText>
          <AppText variant="caption" muted>
            Fiados pendientes, valorados al dólar de hoy
          </AppText>
        </View>
        <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
      </View>

      <Card style={{ gap: theme.spacing.xs }}>
        <AppText variant="caption" muted>
          Total pendiente
        </AppText>
        <AppText variant="total">{formatMoney(money(total, 'USD'))}</AppText>
        {totalVes !== null ? (
          <AppText variant="subtitle" muted>
            ≈ {formatMoney(money(totalVes, 'VES'))} hoy
          </AppText>
        ) : null}
        <AppText variant="caption" muted>
          {business
            ? formatOfficialRate(business.exchangeRate ?? 0, base, business.rateSource)
            : 'Tasa no configurada'}
        </AppText>
        {business?.rateUpdatedAt ? (
          <AppText variant="caption" muted>
            Actualizada el {formatRateDate(business.rateUpdatedAt)}
          </AppText>
        ) : null}
        <AppText variant="caption" muted>
          {items.length === 0
            ? 'Sin cuentas abiertas'
            : `${items.length} ${items.length === 1 ? 'cuenta' : 'cuentas'} con saldo · la deuda se mantiene en dólares`}
        </AppText>
      </Card>

      {items.length === 0 ? (
        <EmptyState
          icon="checkmark-done-outline"
          title="Nadie debe nada"
          description="Cuando fíes una venta, la cuenta aparecerá aquí."
          actionLabel="Volver a vender"
          onAction={() => router.back()}
        />
      ) : (
        <>
          <Field
            placeholder="Buscar cliente"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />

          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {filtered.length === 0 ? (
              <AppText variant="caption" muted style={{ padding: theme.spacing.lg }}>
                Ningún cliente coincide con «{query.trim()}».
              </AppText>
            ) : (
              filtered.map((item) => {
                const inBs = vesCentsFromUsd(item.balanceCents, rate, base);
                return (
                  <Pressable
                    key={item.customerId}
                    accessibilityRole="button"
                    accessibilityLabel={`Cobrar a ${item.name}`}
                    onPress={() =>
                      router.push({
                        pathname: '/cuenta',
                        params: { id: item.customerId },
                      })
                    }
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: theme.spacing.md,
                      paddingVertical: theme.spacing.md,
                      paddingHorizontal: theme.spacing.lg,
                      minHeight: 64,
                      borderBottomWidth: 1,
                      borderBottomColor: theme.colors.border,
                      backgroundColor: pressed ? theme.colors.surface2 : 'transparent',
                    })}
                  >
                    <View
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 18,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: theme.colors.warningSoft,
                      }}
                    >
                      <Ionicons
                        name="person-outline"
                        size={18}
                        color={theme.colors.warning}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <AppText variant="bodySmall" numberOfLines={1}>
                        {item.name}
                      </AppText>
                      <AppText variant="caption" muted>
                        Toca para abonar
                      </AppText>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <AppText
                        variant="label"
                        color="warning"
                        style={{ fontVariant: ['tabular-nums'] }}
                      >
                        {formatMoney(money(item.balanceCents, 'USD'))}
                      </AppText>
                      {inBs !== null ? (
                        <AppText variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
                          {formatMoney(money(inBs, 'VES'))}
                        </AppText>
                      ) : null}
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={theme.colors.ink3}
                    />
                  </Pressable>
                );
              })
            )}
          </Card>
        </>
      )}
    </Screen>
  );
}
