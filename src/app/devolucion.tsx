import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { AppText, Button, Card, Chip, Field, Screen } from '@/components/ui';
import { useDatabase } from '@/data/provider';
import { getSale, type SaleDetail } from '@/data/repositories/sales';
import {
  createReturn,
  type RefundMethod,
} from '@/data/repositories/returns';
import { formatMoney, money } from '@/domain/money';
import { formatQuantity, unitLabel } from '@/lib/format-quantity';
import { useTheme } from '@/theme';

const REFUND_LABEL: Record<RefundMethod, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  mobile: 'Pago móvil',
  none: 'Ajustar saldo',
};

export default function ReturnScreen() {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const { driver, bump } = useDatabase();
  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState('');
  const [refundMethod, setRefundMethod] = useState<RefundMethod>('cash');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (!params.id) {
          setError('Venta no encontrada');
          return;
        }
        const found = await getSale(driver, params.id);
        if (!active) {
          return;
        }
        setSale(found);
        if (found) {
          const first = found.items.find(
            (item) => item.quantity - item.returnedQuantity > 0,
          );
          setSelectedId(first?.id ?? null);
          if (found.status === 'credit' || found.status === 'partial') {
            setRefundMethod('none');
          }
        } else {
          setError('Venta no encontrada');
        }
      } catch (cause) {
        if (active) {
          setError((cause as Error).message);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [driver, params.id]);

  if (loading) {
    return (
      <Screen>
        <AppText variant="bodySmall" muted>
          Cargando venta…
        </AppText>
      </Screen>
    );
  }

  if (!sale) {
    return (
      <Screen>
        <AppText variant="title">Devolución</AppText>
        <Card>
          <AppText variant="bodySmall" color="danger">
            {error ?? 'No se encontró la venta.'}
          </AppText>
        </Card>
        <Button label="Volver" variant="secondary" onPress={() => router.back()} fullWidth />
      </Screen>
    );
  }

  const selected = sale.items.find((item) => item.id === selectedId) ?? null;
  const available = selected
    ? selected.quantity - selected.returnedQuantity
    : 0;
  const numeric = Number(quantity.replace(',', '.'));
  const validQuantity =
    Number.isFinite(numeric) && numeric > 0 && numeric <= available + 1e-9;
  const estimated =
    selected && validQuantity
      ? Math.max(
          1,
          Math.round((selected.totalCents * numeric) / selected.quantity),
        )
      : 0;
  const creditSale = sale.status === 'credit' || sale.status === 'partial';

  const submit = async () => {
    if (!selected) {
      setError('Elige un producto.');
      return;
    }
    if (!validQuantity) {
      setError(`Escribe una cantidad entre 0 y ${available}.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createReturn(driver, {
        saleId: sale.id,
        saleItemId: selected.id,
        quantity: numeric,
        refundMethod,
        reason,
      });
      bump();
      setDone(true);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (done) {
    return (
      <Screen scroll>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <AppText variant="title">Devolución</AppText>
          <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
        </View>
        <Card style={{ gap: theme.spacing.md }}>
          <AppText variant="subtitle" center>
            Devolución registrada
          </AppText>
          <AppText variant="bodySmall" muted center>
            Se repuso el stock y se actualizó el estado de cuenta si era fiado.
          </AppText>
          <Button label="Volver al ticket" onPress={() => router.back()} fullWidth />
        </Card>
      </Screen>
    );
  }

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
          <AppText variant="title">Devolución</AppText>
          <AppText variant="caption" muted>
            Ticket #{sale.number}
          </AppText>
        </View>
        <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
      </View>

      <Card style={{ gap: theme.spacing.sm }}>
        <AppText variant="subtitle">Elige el producto</AppText>
        {sale.items.map((item) => {
          const remaining = item.quantity - item.returnedQuantity;
          if (remaining <= 0) {
            return null;
          }
          const active = item.id === selectedId;
          return (
            <Pressable
              key={item.id}
              onPress={() => {
                setSelectedId(item.id);
                setQuantity('');
                setError(null);
              }}
              style={{
                padding: theme.spacing.md,
                borderRadius: theme.radius.sm,
                borderWidth: 1,
                borderColor: active ? theme.colors.accent : theme.colors.border,
                backgroundColor: active ? theme.colors.accentSoft : theme.colors.surface,
                gap: 2,
              }}
            >
              <AppText variant="bodySmall">{item.name}</AppText>
              <AppText variant="caption" muted>
                Vendido: {formatQuantity(item.quantity, item.saleMode)}{' '}
                {unitLabel(item.saleMode)} · Disponible para devolver:{' '}
                {formatQuantity(remaining, item.saleMode)}{' '}
                {unitLabel(item.saleMode)}
              </AppText>
            </Pressable>
          );
        })}
      </Card>

      {selected ? (
        <Card style={{ gap: theme.spacing.md }}>
          <AppText variant="subtitle">Cantidad a devolver</AppText>
          <Field
            label={`Cantidad (${unitLabel(selected.saleMode)})`}
            value={quantity}
            onChangeText={setQuantity}
            keyboardType="decimal-pad"
            placeholder="0"
            hint={`Máximo ${available} ${unitLabel(selected.saleMode)}`}
          />

          <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
            <Chip label="Todo" selected={false} onPress={() => setQuantity(String(available))} />
          </View>

          <AppText variant="label" muted>
            Forma de devolución
          </AppText>
          {creditSale ? (
            <AppText variant="caption" muted>
              Esta venta tiene saldo fiado: la devolución se descuenta del saldo
              del cliente.
            </AppText>
          ) : (
            <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
              {(['cash', 'card', 'transfer', 'mobile'] as RefundMethod[]).map(
                (method) => (
                  <Chip
                    key={method}
                    label={REFUND_LABEL[method]}
                    selected={refundMethod === method}
                    onPress={() => setRefundMethod(method)}
                  />
                ),
              )}
            </View>
          )}

          <Field
            label="Motivo (opcional)"
            value={reason}
            onChangeText={setReason}
            placeholder="Producto dañado, error de cobro…"
          />

          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <AppText variant="label" muted>
              Importe a devolver
            </AppText>
            <AppText variant="subtitle" style={{ fontVariant: ['tabular-nums'] }}>
              {formatMoney(money(estimated, sale.currency))}
            </AppText>
          </View>

          <Button
            label="Registrar devolución"
            onPress={() => void submit()}
            loading={saving}
            disabled={!validQuantity || saving}
            fullWidth
          />
        </Card>
      ) : (
        <AppText variant="bodySmall" muted>
          No quedan productos por devolver en esta venta.
        </AppText>
      )}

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
