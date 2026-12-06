import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Share, View } from 'react-native';

import { AppText, Button, Card, Field, Screen } from '@/components/ui';
import { useDatabase } from '@/data/provider';
import {
  getCustomer,
  listLedger,
  payCredit,
  type Customer,
  type LedgerEntry,
} from '@/data/repositories/customers';
import {
  listSalesByCustomer,
  listSaleItemsByCustomer,
  type CustomerSaleItem,
  type SaleSummary,
} from '@/data/repositories/sales';
import { formatMoney, formatOfficialRate, money, parseMoneyInput } from '@/domain/money';
import { usdCentsFrom, vesCentsFromUsd } from '@/domain/exchange';
import { useBusiness } from '@/features/settings/use-business';
import { useTheme } from '@/theme';

const SALE_STATUS: Record<
  string,
  { label: string; color: 'success' | 'warning' | 'danger' | 'ink3' }
> = {
  paid: { label: 'Pagada', color: 'success' },
  partial: { label: 'Parcial', color: 'warning' },
  credit: { label: 'Fiada', color: 'warning' },
  voided: { label: 'Anulada', color: 'danger' },
};

function formatDateOnly(iso: string): string {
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

export default function AccountScreen() {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const { driver, bump } = useDatabase();
  const { business } = useBusiness();

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [sales, setSales] = useState<SaleSummary[]>([]);
  const [saleItems, setSaleItems] = useState<CustomerSaleItem[]>([]);
  const [abono, setAbono] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!params.id) {
      setError('Cuenta no encontrada');
      setLoading(false);
      return;
    }
    try {
      const found = await getCustomer(driver, params.id);
      if (!found) {
        setError('Cuenta no encontrada');
        return;
      }
      setCustomer(found);
      const [led, saleList] = await Promise.all([
        listLedger(driver, found.id),
        listSalesByCustomer(driver, found.id),
      ]);
      setLedger(led);
      setSales(saleList);
      setSaleItems(await listSaleItemsByCustomer(driver, found.id));
      setError(null);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }, [driver, params.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde SQLite
    void load();
  }, [load]);

  if (!business || loading) {
    return (
      <Screen>
        <AppText variant="bodySmall" muted>
          Cargando…
        </AppText>
      </Screen>
    );
  }

  if (!customer) {
    return (
      <Screen>
        <AppText variant="title">Por cobrar</AppText>
        <Card>
          <AppText variant="bodySmall" color="danger">
            {error ?? 'No se encontró la cuenta.'}
          </AppText>
        </Card>
        <Button label="Volver" variant="secondary" onPress={() => router.back()} fullWidth />
      </Screen>
    );
  }

  const currency = business.baseCurrency;
  const rate = business.exchangeRate ?? null;
  // El saldo se lleva en dólares; los bolívares se muestran a la tasa de hoy.
  const balanceUsd = customer.balanceCents;
  const balanceVes = vesCentsFromUsd(Math.abs(balanceUsd), rate, currency);
  const itemsBySale = new Map<string, CustomerSaleItem[]>();
  for (const item of saleItems) {
    const list = itemsBySale.get(item.saleId) ?? [];
    list.push(item);
    itemsBySale.set(item.saleId, list);
  }
  const parsedAbono = parseMoneyInput(abono, currency);
  const abonoUsd = parsedAbono
    ? usdCentsFrom(parsedAbono.amount, currency, rate, currency)
    : null;

  const addAbono = async () => {
    const parsed = parseMoneyInput(abono, currency);
    if (!parsed || parsed.amount <= 0) {
      setError('Escribe un abono válido.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const nextBalance = await payCredit(driver, customer.id, parsed.amount, currency, {
        exchangeRate: rate,
        baseCurrency: currency,
      });
      setCustomer((current) =>
        current ? { ...current, balanceCents: nextBalance } : current,
      );
      setLedger(await listLedger(driver, customer.id));
      setAbono('');
      bump();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const shareStatement = async () => {
    const usdLabel = formatMoney(money(Math.abs(balanceUsd), 'USD'));
    const vesLabel = balanceVes !== null ? ` (≈ ${formatMoney(money(balanceVes, 'VES'))} hoy)` : '';
    const balanceLabel =
      balanceUsd > 0
        ? `Debe ${usdLabel}${vesLabel}`
        : balanceUsd < 0
          ? `A favor ${usdLabel}${vesLabel}`
          : 'Al día';
    const lines = [
      `${business.name} · Estado de cuenta`,
      `Cliente: ${customer.name}`,
      `Saldo: ${balanceLabel}`,
      formatOfficialRate(rate ?? 0, currency, business.rateSource),
      '',
      'Movimientos:',
      ...(ledger.length
        ? ledger.map(
            (entry) =>
              `${formatDateOnly(entry.createdAt)} · ${
                entry.type === 'charge' ? 'Cargo' : 'Abono'
              } · ${formatMoney(money(entry.amountCents, entry.currency))}${
                entry.currency === 'VES'
                  ? ` (${formatMoney(money(entry.amountUsdCents, 'USD'))})`
                  : ''
              }${entry.note ? ` · ${entry.note}` : ''}`,
          )
        : ['(sin movimientos)']),
      '',
      'Compras:',
      ...(sales.length
        ? sales.map(
            (sale) =>
              `#${sale.number} · ${formatDateOnly(sale.createdAt)} · ${
                SALE_STATUS[sale.status]?.label ?? sale.status
              } · ${formatMoney(money(sale.totalCents, sale.currency))}`,
          )
        : ['(sin compras)']),
    ].filter(Boolean);
    try {
      await Share.share({ message: lines.join('\n') });
    } catch (cause) {
      setError((cause as Error).message);
    }
  };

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
            Estado de cuenta y abonos
          </AppText>
        </View>
        <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
      </View>

      <Card style={{ gap: theme.spacing.sm }}>
        <AppText variant="subtitle">{customer.name}</AppText>
        <View style={{ height: 1, backgroundColor: theme.colors.border }} />
        <AppText variant="label" muted>
          Saldo en dólares
        </AppText>
        <AppText
          variant="display"
          color={balanceUsd > 0 ? 'warning' : balanceUsd < 0 ? 'success' : 'ink'}
        >
          {formatMoney(money(Math.abs(balanceUsd), 'USD'))}
        </AppText>
        {balanceVes !== null ? (
          <AppText variant="subtitle" muted>
            ≈ {formatMoney(money(balanceVes, 'VES'))} hoy
          </AppText>
        ) : null}
        <AppText variant="caption" muted>
          {formatOfficialRate(rate ?? 0, currency, business.rateSource)}
        </AppText>
        {business.rateUpdatedAt ? (
          <AppText variant="caption" muted>
            Actualizada el {formatDateOnly(business.rateUpdatedAt)}
          </AppText>
        ) : null}
        <AppText variant="caption" muted>
          {balanceUsd > 0
            ? 'La deuda se mantiene en dólares: si la tasa sube, se cobra más en bolívares.'
            : balanceUsd < 0
              ? 'Saldo a favor del cliente.'
              : 'El cliente está al día.'}
        </AppText>
      </Card>

      <Card style={{ gap: theme.spacing.md }}>
        <AppText variant="subtitle">Registrar abono</AppText>
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field
              label={`Importe (${currency})`}
              value={abono}
              onChangeText={setAbono}
              keyboardType="decimal-pad"
              placeholder="0,00"
            />
          </View>
          <Button label="Abonar" size="md" onPress={addAbono} loading={saving} />
        </View>
        {abonoUsd !== null ? (
          <AppText variant="caption" muted>
            ≈ {formatMoney(money(abonoUsd, 'USD'))} a la tasa de hoy
          </AppText>
        ) : null}
        <Button
          label="Compartir estado de cuenta"
          variant="secondary"
          icon="share-outline"
          onPress={shareStatement}
          fullWidth
        />
      </Card>

      <Card style={{ gap: theme.spacing.sm }}>
        <AppText variant="subtitle">Compras ({sales.length})</AppText>
        {sales.length === 0 ? (
          <AppText variant="caption" muted>
            Sin compras todavía.
          </AppText>
        ) : (
          sales.map((sale) => {
            const status = SALE_STATUS[sale.status] ?? {
              label: sale.status,
              color: 'ink3' as const,
            };
            return (
              <Pressable
                key={sale.id}
                onPress={() =>
                  router.push({ pathname: '/ticket', params: { id: sale.id } })
                }
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingVertical: theme.spacing.sm,
                  borderBottomWidth: 1,
                  borderBottomColor: theme.colors.border,
                }}
              >
                <View style={{ flex: 1 }}>
                  <AppText variant="bodySmall">
                    #{sale.number} · {formatDateOnly(sale.createdAt)}
                  </AppText>
                  <AppText variant="caption" color={status.color}>
                    {status.label}
                  </AppText>
                  {itemsBySale.get(sale.id)?.length ? (
                    <AppText variant="caption" muted numberOfLines={2}>
                      {itemsBySale
                        .get(sale.id)!
                        .map(
                          (line) =>
                            `${Number.isInteger(line.quantity) ? line.quantity : line.quantity.toFixed(2)}× ${line.name}`,
                        )
                        .join(' · ')}
                    </AppText>
                  ) : null}
                </View>
                <AppText variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                  {formatMoney(money(sale.totalCents, sale.currency))}
                </AppText>
              </Pressable>
            );
          })
        )}
      </Card>

      <Card style={{ gap: theme.spacing.sm }}>
        <AppText variant="subtitle">Movimientos</AppText>
        {ledger.length === 0 ? (
          <AppText variant="caption" muted>
            Sin movimientos todavía.
          </AppText>
        ) : (
          ledger.map((entry) => (
            <View
              key={entry.id}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingVertical: theme.spacing.sm,
                borderBottomWidth: 1,
                borderBottomColor: theme.colors.border,
              }}
            >
              <View style={{ flex: 1 }}>
                <AppText variant="bodySmall">
                  {entry.type === 'charge' ? 'Cargo por venta' : 'Abono'}
                </AppText>
                <AppText variant="caption" muted>
                  {formatDateOnly(entry.createdAt)}
                  {entry.note ? ` · ${entry.note}` : ''}
                </AppText>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <AppText
                  variant="label"
                  color={entry.type === 'charge' ? 'warning' : 'success'}
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  {entry.type === 'charge' ? '+' : '−'}
                  {formatMoney(money(entry.amountCents, entry.currency))}
                </AppText>
                {entry.currency !== 'USD' ? (
                  <AppText variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
                    {formatMoney(money(entry.amountUsdCents, 'USD'))}
                  </AppText>
                ) : null}
              </View>
            </View>
          ))
        )}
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
    </Screen>
  );
}
