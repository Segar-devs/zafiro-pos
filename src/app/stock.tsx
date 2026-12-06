import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { AppText, Button, Card, Chip, EmptyState, Field, Screen } from '@/components/ui';
import { useDatabase } from '@/data/provider';
import {
  adjustStock,
  listStockMovements,
  type StockMovement,
} from '@/data/repositories/products';
import { isLowStock, type StockMovementType } from '@/domain/stock';
import { useProducts } from '@/features/catalog/use-products';
import { useBusiness } from '@/features/settings/use-business';
import { useTheme } from '@/theme';

type AdjustType = 'purchase' | 'out' | 'set';

const MOVEMENT_LABEL: Record<StockMovementType, string> = {
  initial: 'Inicial',
  purchase: 'Entrada',
  sale: 'Venta',
  return: 'Devolución',
  adjustment: 'Ajuste',
  void: 'Anulación',
};

function movementDelta(movement: StockMovement): number {
  return movement.type === 'sale' ? -movement.quantity : movement.quantity;
}

export default function StockScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { driver, version, bump } = useDatabase();
  const { business } = useBusiness();
  const { products } = useProducts();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [type, setType] = useState<AdjustType>('purchase');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const lowStock = useMemo(
    () => products.filter((product) => isLowStock(product.stock, product.stockMin)),
    [products],
  );
  const selected = products.find((product) => product.id === selectedId) ?? null;

  useEffect(() => {
    if (!selectedId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- limpia la lista al cerrar la selección
      setMovements([]);
      return;
    }
    let mounted = true;
    listStockMovements(driver, selectedId, 10)
      .then((list) => {
        if (mounted) {
          setMovements(list);
        }
      })
      .catch(() => {
        if (mounted) {
          setMovements([]);
        }
      });
    return () => {
      mounted = false;
    };
  }, [driver, selectedId, version]);

  if (!business) {
    return (
      <Screen>
        <AppText variant="bodySmall" muted>
          Cargando…
        </AppText>
      </Screen>
    );
  }

  const apply = async () => {
    if (!selected) {
      setError('Elige un producto.');
      return;
    }
    const qty = Number(String(quantity).replace(',', '.'));
    if (!Number.isFinite(qty) || qty < 0) {
      setError('Cantidad inválida.');
      return;
    }
    if (type !== 'set' && qty <= 0) {
      setError('La cantidad debe ser mayor que 0.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (type === 'purchase') {
        await adjustStock(
          driver,
          selected.id,
          'purchase',
          qty,
          reason.trim() || 'entrada de mercancía',
          business.allowNegativeStock,
        );
      } else if (type === 'out') {
        await adjustStock(
          driver,
          selected.id,
          'adjustment',
          -qty,
          reason.trim() || 'salida / merma',
          business.allowNegativeStock,
        );
      } else {
        const delta = qty - selected.stock;
        if (delta !== 0) {
          await adjustStock(
            driver,
            selected.id,
            'adjustment',
            delta,
            reason.trim() || 'ajuste de inventario',
            business.allowNegativeStock,
          );
        }
      }
      setQuantity('');
      setReason('');
      bump();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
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
        <View>
          <AppText variant="title">Stock</AppText>
          <AppText variant="caption" muted>
            {products.length} productos · {lowStock.length} bajo stock
          </AppText>
        </View>
        <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
      </View>

      {products.length === 0 ? (
        <EmptyState
          icon="layers-outline"
          title="Sin productos"
          description="Crea un producto para controlar su stock."
          actionLabel="Añadir producto"
          onAction={() => router.push('/producto')}
        />
      ) : (
        <>
          {lowStock.length > 0 ? (
            <Card style={{ gap: theme.spacing.sm }}>
              <AppText variant="subtitle">Bajo stock</AppText>
              {lowStock.map((product) => (
                <View
                  key={product.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: theme.spacing.sm,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <AppText variant="label" numberOfLines={1}>
                      {product.name}
                    </AppText>
                    <AppText variant="caption" muted>
                      Stock {product.stock}
                      {product.saleMode === 'weight' ? ' kg' : ''} · mínimo{' '}
                      {product.stockMin}
                      {product.saleMode === 'weight' ? ' kg' : ''}
                    </AppText>
                  </View>
                  <Button
                    label="Reponer"
                    size="md"
                    variant="secondary"
                    onPress={() => {
                      setSelectedId(product.id);
                      setType('purchase');
                      setQuantity(
                        String(Math.max(1, Math.ceil(product.stockMin - product.stock))),
                      );
                      setReason('reposición');
                      setError(null);
                    }}
                  />
                </View>
              ))}
            </Card>
          ) : null}

          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {products.map((product, index) => {
              const active = product.id === selectedId;
              return (
                <Pressable
                  key={product.id}
                  onPress={() => {
                    setSelectedId(product.id);
                    setError(null);
                  }}
                  style={{
                    padding: theme.spacing.md,
                    borderTopWidth: index === 0 ? 0 : 1,
                    borderTopColor: theme.colors.border,
                    backgroundColor: active ? theme.colors.accentSoft : theme.colors.surface,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: theme.spacing.sm,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <AppText variant="label" numberOfLines={1}>
                      {product.name}
                    </AppText>
                    <AppText variant="caption" muted>
                      Stock {product.stock}
                      {product.saleMode === 'weight' ? ' kg' : ''} · mínimo{' '}
                      {product.stockMin}
                      {product.saleMode === 'weight' ? ' kg' : ''}
                    </AppText>
                  </View>
                  {isLowStock(product.stock, product.stockMin) ? (
                    <AppText variant="caption" color="warning">
                      Bajo
                    </AppText>
                  ) : null}
                </Pressable>
              );
            })}
          </Card>

          {selected ? (
            <Card style={{ gap: theme.spacing.md }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <AppText variant="subtitle">Ajustar stock</AppText>
                <AppText variant="subtitle">
                  {selected.stock}
                  {selected.saleMode === 'weight' ? ' kg' : ''}
                </AppText>
              </View>
              <AppText variant="caption" muted>
                {selected.name}
              </AppText>

              <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
                <Chip
                  label="Entrada"
                  selected={type === 'purchase'}
                  onPress={() => {
                    setType('purchase');
                    setError(null);
                  }}
                />
                <Chip
                  label="Salida"
                  selected={type === 'out'}
                  onPress={() => {
                    setType('out');
                    setError(null);
                  }}
                />
                <Chip
                  label="Fijar"
                  selected={type === 'set'}
                  onPress={() => {
                    setType('set');
                    setQuantity(String(selected.stock));
                    setError(null);
                  }}
                />
              </View>

              <Field
                label={`${type === 'set' ? 'Nuevo stock' : 'Cantidad'}${
                  selected.saleMode === 'weight' ? ' (kg)' : ''
                }`}
                value={quantity}
                onChangeText={setQuantity}
                keyboardType="decimal-pad"
                placeholder="0"
              />
              <Field
                label="Motivo (opcional)"
                value={reason}
                onChangeText={setReason}
                placeholder="Compra, merma, conteo…"
              />

              {error ? (
                <AppText variant="caption" color="danger">
                  {error}
                </AppText>
              ) : null}

              <Button
                label={
                  type === 'purchase'
                    ? 'Registrar entrada'
                    : type === 'out'
                      ? 'Registrar salida'
                      : 'Fijar stock'
                }
                onPress={apply}
                loading={saving}
                fullWidth
              />
            </Card>
          ) : null}

          {selected ? (
            <Card style={{ gap: theme.spacing.sm }}>
              <AppText variant="subtitle">Movimientos recientes</AppText>
              {movements.length === 0 ? (
                <AppText variant="caption" muted>
                  Sin movimientos.
                </AppText>
              ) : (
                movements.map((movement) => {
                  const delta = movementDelta(movement);
                  return (
                    <View
                      key={movement.id}
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingVertical: theme.spacing.sm,
                        borderBottomWidth: 1,
                        borderBottomColor: theme.colors.border,
                        gap: theme.spacing.sm,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <AppText variant="bodySmall">
                          {MOVEMENT_LABEL[movement.type]}
                        </AppText>
                        <AppText variant="caption" muted numberOfLines={1}>
                          {movement.createdAt.slice(0, 16).replace('T', ' ')}
                          {movement.reason ? ` · ${movement.reason}` : ''}
                        </AppText>
                      </View>
                      <AppText
                        variant="label"
                        color={delta >= 0 ? 'success' : 'danger'}
                        style={{ fontVariant: ['tabular-nums'] }}
                      >
                        {delta > 0 ? '+' : ''}
                        {delta}
                        {selected.saleMode === 'weight' ? ' kg' : ''}
                      </AppText>
                    </View>
                  );
                })
              )}
            </Card>
          ) : null}
        </>
      )}
    </Screen>
  );
}
