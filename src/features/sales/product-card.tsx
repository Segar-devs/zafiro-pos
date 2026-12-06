import { Animated, Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { usePressScale } from '@/components/ui/motion';
import type { Product } from '@/data/repositories/products';
import { formatMoney, money, toSecondary, type CurrencyConfig } from '@/domain/money';
import { useTheme } from '@/theme';

interface ProductCardProps {
  product: Product;
  config: CurrencyConfig;
  allowNegativeStock: boolean;
  onPress: () => void;
}

export function ProductCard({
  product,
  config,
  allowNegativeStock,
  onPress,
}: ProductCardProps) {
  const theme = useTheme();
  const base = money(product.priceCents, config.base);
  const secondary =
    config.mode === 'MIXED' && config.secondary ? toSecondary(base, config) : null;
  const out = product.stock <= 0;
  const disabled = out && !allowNegativeStock;
  const isWeight = product.saleMode === 'weight';
  const { scale, onPressIn, onPressOut } = usePressScale(0.97);

  return (
    <Animated.View style={{ flex: 1, transform: [{ scale }] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${product.name}, ${formatMoney(base)}${
          isWeight ? ' por kilo' : ''
        }${out ? ', agotado' : ''}`}
        disabled={disabled}
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={({ pressed }) => [
          {
            flex: 1,
            minHeight: 112,
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            borderWidth: 1,
            borderRadius: theme.radius.md,
            padding: theme.spacing.md,
            gap: 2,
            opacity: disabled ? 0.55 : pressed ? 0.9 : 1,
          },
        ]}
      >
        <AppText variant="label" numberOfLines={2} style={{ minHeight: 36 }}>
          {product.name}
        </AppText>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
          <AppText
            variant="subtitle"
            style={{ fontVariant: ['tabular-nums'] }}
            numberOfLines={1}
          >
            {formatMoney(base)}
          </AppText>
          {isWeight ? (
            <AppText variant="caption" muted>
              / kg
            </AppText>
          ) : null}
        </View>
        {secondary ? (
          <AppText variant="caption" muted numberOfLines={1}>
            {formatMoney(secondary)}
          </AppText>
        ) : null}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 'auto',
            gap: 4,
          }}
        >
          <AppText variant="caption" color={out ? 'danger' : 'ink3'}>
            {out
              ? 'Agotado'
              : `Stock ${product.stock}${isWeight ? ' kg' : ''}`}
          </AppText>
          {product.sku ? (
            <AppText variant="caption" muted numberOfLines={1} style={{ maxWidth: 72 }}>
              {product.sku}
            </AppText>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}
