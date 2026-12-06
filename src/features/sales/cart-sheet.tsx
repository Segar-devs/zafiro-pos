import { Ionicons } from '@expo/vector-icons';
import { Alert, Modal, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import {
  formatMoney,
  money,
  toSecondary,
  type CurrencyConfig,
} from '@/domain/money';
import { lineTotal } from '@/domain/sale';
import { formatQuantity, priceUnitSuffix, unitLabel } from '@/lib/format-quantity';
import { useTheme } from '@/theme';

import { useCart, type CartLine } from './cart';

interface CartSheetProps {
  visible: boolean;
  config: CurrencyConfig;
  onClose: () => void;
  onCheckout: () => void;
}

function LineRow({ line, config }: { line: CartLine; config: CurrencyConfig }) {
  const theme = useTheme();
  const cart = useCart();
  const unit = money(line.unitPriceCents, line.currency);
  const total = lineTotal(unit, line.quantity, line.taxRate, line.pricesIncludeTax);
  const isWeight = line.saleMode === 'weight';
  const secondary =
    config.mode === 'MIXED' && config.secondary ? toSecondary(total, config) : null;

  return (
    <View
      style={{
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        paddingBottom: theme.spacing.md,
        gap: theme.spacing.sm,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <AppText variant="label" numberOfLines={2}>
            {line.name}
          </AppText>
          <AppText variant="caption" muted>
            {formatMoney(unit)}
            {priceUnitSuffix(line.saleMode)}
          </AppText>
        </View>
        <Pressable
          accessibilityLabel={`Quitar ${line.name}`}
          onPress={() => cart.remove(line.productId)}
          style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name="trash-outline" size={18} color={theme.colors.ink3} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
          <Pressable
            accessibilityLabel={isWeight ? 'Quitar 100 gramos' : 'Quitar una unidad'}
            onPress={() => cart.decrement(line.productId)}
            style={{
              width: 44,
              height: 44,
              borderRadius: theme.radius.sm,
              borderWidth: 1,
              borderColor: theme.colors.borderStrong,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="remove" size={20} color={theme.colors.ink} />
          </Pressable>
          <View style={{ minWidth: 48, alignItems: 'center' }}>
            <AppText variant="subtitle" style={{ fontVariant: ['tabular-nums'] }}>
              {formatQuantity(line.quantity, line.saleMode)}
            </AppText>
            <AppText variant="caption" muted>
              {unitLabel(line.saleMode)}
            </AppText>
          </View>
          <Pressable
            accessibilityLabel={isWeight ? 'Añadir 100 gramos' : 'Añadir una unidad'}
            onPress={() => cart.increment(line.productId)}
            style={{
              width: 44,
              height: 44,
              borderRadius: theme.radius.sm,
              borderWidth: 1,
              borderColor: theme.colors.borderStrong,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="add" size={20} color={theme.colors.ink} />
          </Pressable>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <AppText variant="subtitle" style={{ fontVariant: ['tabular-nums'] }}>
            {formatMoney(total)}
          </AppText>
          {secondary ? (
            <AppText variant="caption" muted>
              {formatMoney(secondary)}
            </AppText>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <AppText variant="bodySmall" muted>
        {label}
      </AppText>
      <AppText variant="bodySmall" style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </AppText>
    </View>
  );
}

export function CartSheet({ visible, config, onClose, onCheckout }: CartSheetProps) {
  const theme = useTheme();
  const cart = useCart();
  const total = cart.totals.total;
  const secondary =
    config.mode === 'MIXED' && config.secondary ? toSecondary(total, config) : null;

  const askClear = () =>
    Alert.alert('Vaciar carrito', 'Se quitarán todos los productos.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Vaciar', style: 'destructive', onPress: () => cart.clear() },
    ]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <SafeAreaView
          edges={['bottom']}
          style={{
            backgroundColor: theme.colors.surface,
            borderTopLeftRadius: theme.radius.lg,
            borderTopRightRadius: theme.radius.lg,
            maxHeight: '88%',
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: theme.spacing.lg,
              borderBottomWidth: 1,
              borderBottomColor: theme.colors.border,
            }}
          >
            <AppText variant="subtitle">Carrito · {cart.count}</AppText>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {cart.lines.length > 0 ? (
                <Button label="Vaciar" variant="ghost" size="md" onPress={askClear} />
              ) : null}
              <Button label="Cerrar" variant="secondary" size="md" onPress={onClose} />
            </View>
          </View>

          {cart.lines.length === 0 ? (
            <EmptyState
              icon="cart-outline"
              title="El carrito está vacío"
              description="Toca un producto para añadirlo."
              actionLabel="Seguir vendiendo"
              onAction={onClose}
            />
          ) : (
            <ScrollView
              contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
              showsVerticalScrollIndicator={false}
            >
              {cart.lines.map((line) => (
                <LineRow key={line.productId} line={line} config={config} />
              ))}
            </ScrollView>
          )}

          <View
            style={{
              padding: theme.spacing.lg,
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
              gap: theme.spacing.sm,
            }}
          >
            <Row label="Subtotal" value={formatMoney(cart.totals.subtotal)} />
            {cart.totals.tax.amount > 0 ? (
              <Row label="IVA" value={formatMoney(cart.totals.tax)} />
            ) : null}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'flex-end',
                justifyContent: 'space-between',
              }}
            >
              <AppText variant="label" muted>
                Total
              </AppText>
              <View style={{ alignItems: 'flex-end' }}>
                <AppText variant="total">{formatMoney(total)}</AppText>
                {secondary ? (
                  <AppText variant="caption" muted>
                    {formatMoney(secondary)}
                  </AppText>
                ) : null}
              </View>
            </View>
            <Button
              label="Cobrar"
              icon="card-outline"
              onPress={onCheckout}
              disabled={cart.lines.length === 0}
              fullWidth
            />
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
