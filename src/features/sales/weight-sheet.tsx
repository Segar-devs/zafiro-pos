import { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText, Button, Chip, Field } from '@/components/ui';
import type { Product } from '@/data/repositories/products';
import { formatMoney, money, zero, type Currency } from '@/domain/money';
import { lineTotal } from '@/domain/sale';
import { formatQuantity } from '@/lib/format-quantity';
import { useTheme } from '@/theme';

interface WeightSheetProps {
  visible: boolean;
  product: Product | null;
  currency: Currency;
  taxRate: number;
  pricesIncludeTax: boolean;
  onClose: () => void;
  onAdd: (quantityKg: number) => void;
}

type Unit = 'kg' | 'g';

const PRESETS: { label: string; unit: Unit; value: string }[] = [
  { label: '250 g', unit: 'g', value: '250' },
  { label: '500 g', unit: 'g', value: '500' },
  { label: '750 g', unit: 'g', value: '750' },
  { label: '1 kg', unit: 'kg', value: '1' },
];

export function WeightSheet({
  visible,
  product,
  currency,
  taxRate,
  pricesIncludeTax,
  onClose,
  onAdd,
}: WeightSheetProps) {
  const theme = useTheme();
  const [value, setValue] = useState('');
  const [unit, setUnit] = useState<Unit>('kg');
  const [error, setError] = useState<string | null>(null);

  const numeric = Number(value.replace(',', '.'));
  const quantityKg = unit === 'g' ? numeric / 1000 : numeric;
  const valid = Number.isFinite(quantityKg) && quantityKg > 0;

  const total =
    product && valid
      ? lineTotal(
          money(product.priceCents, currency),
          quantityKg,
          taxRate,
          pricesIncludeTax,
        )
      : zero(currency);

  const add = () => {
    if (!product) {
      return;
    }
    if (!valid) {
      setError('Escribe un peso válido.');
      return;
    }
    onAdd(quantityKg);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(28,25,23,0.45)',
          justifyContent: 'flex-end',
        }}
      >
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <SafeAreaView
          edges={['bottom']}
          style={{
            backgroundColor: theme.colors.surface,
            borderTopLeftRadius: theme.radius.lg,
            borderTopRightRadius: theme.radius.lg,
            maxHeight: '90%',
          }}
        >
          <View style={{ padding: theme.spacing.lg, gap: theme.spacing.md }}>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: theme.spacing.sm,
              }}
            >
              <View style={{ flex: 1 }}>
                <AppText variant="subtitle">Pesar producto</AppText>
                <AppText variant="caption" muted numberOfLines={1}>
                  {product?.name ?? ''}
                </AppText>
              </View>
              <Button label="Cerrar" variant="secondary" size="md" onPress={onClose} />
            </View>

            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <AppText variant="label" muted>
                Precio por kilo
              </AppText>
              <AppText variant="subtitle">
                {product ? formatMoney(money(product.priceCents, currency)) : '—'}
              </AppText>
            </View>

            <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
              <Chip label="Kilos" selected={unit === 'kg'} onPress={() => setUnit('kg')} />
              <Chip label="Gramos" selected={unit === 'g'} onPress={() => setUnit('g')} />
            </View>

            <Field
              label={unit === 'kg' ? 'Peso en kilos' : 'Peso en gramos'}
              value={value}
              onChangeText={(next) => {
                setValue(next);
                setError(null);
              }}
              keyboardType="decimal-pad"
              placeholder={unit === 'kg' ? '0,000' : '0'}
              autoFocus
            />

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
              {PRESETS.map((preset) => (
                <Chip
                  key={preset.label}
                  label={preset.label}
                  selected={unit === preset.unit && value === preset.value}
                  onPress={() => {
                    setUnit(preset.unit);
                    setValue(preset.value);
                    setError(null);
                  }}
                />
              ))}
            </View>

            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                gap: theme.spacing.md,
              }}
            >
              <View>
                <AppText variant="label" muted>
                  Peso
                </AppText>
                <AppText variant="body">
                  {valid ? `${formatQuantity(quantityKg, 'weight')} kg` : '—'}
                </AppText>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <AppText variant="label" muted>
                  Total
                </AppText>
                <AppText variant="total">{formatMoney(total)}</AppText>
              </View>
            </View>

            {error ? (
              <AppText variant="caption" color="danger">
                {error}
              </AppText>
            ) : null}

            <Button
              label="Añadir al carrito"
              icon="cart-outline"
              onPress={add}
              disabled={!valid}
              fullWidth
            />
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
