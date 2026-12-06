import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText, Button, Chip, EmptyState, Field } from '@/components/ui';
import { formatMoney, money } from '@/domain/money';
import { isLowStock } from '@/domain/stock';
import { useProducts } from '@/features/catalog/use-products';
import { useBusiness } from '@/features/settings/use-business';
import { useTheme } from '@/theme';

type Filter = 'all' | 'low';

export default function ProductsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { products, loading } = useProducts();
  const { business } = useBusiness();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const lowStockCount = useMemo(
    () => products.filter((product) => isLowStock(product.stock, product.stockMin)).length,
    [products],
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return products.filter((product) => {
      if (filter === 'low' && !isLowStock(product.stock, product.stockMin)) {
        return false;
      }
      if (!term) {
        return true;
      }
      return (
        product.name.toLowerCase().includes(term) ||
        (product.sku ?? '').toLowerCase().includes(term)
      );
    });
  }, [products, query, filter]);

  if (!business) {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: theme.colors.bg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <AppText variant="bodySmall" muted>
          Cargando…
        </AppText>
      </SafeAreaView>
    );
  }

  const empty = loading ? undefined : (
    <EmptyState
      icon={filter === 'low' ? 'checkmark-circle-outline' : 'pricetags-outline'}
      title={
        filter === 'low'
          ? 'Sin bajo stock'
          : query
            ? 'Sin resultados'
            : 'Sin productos'
      }
      description={
        filter === 'low'
          ? 'Todos los productos están por encima de su mínimo.'
          : query
            ? 'Prueba con otro nombre o código.'
            : 'Crea tu primer producto para empezar a vender.'
      }
      actionLabel={filter === 'low' || query ? undefined : 'Añadir producto'}
      onAction={filter === 'low' || query ? undefined : () => router.push('/producto')}
    />
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <View style={{ padding: theme.spacing.lg, gap: theme.spacing.md }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: theme.spacing.sm,
          }}
        >
          <View style={{ flex: 1 }}>
            <AppText variant="title">Productos</AppText>
            <AppText variant="caption" muted>
              {products.length} en el catálogo · {lowStockCount} bajo stock
            </AppText>
          </View>
          <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
            <Button
              label="Stock"
              icon="layers-outline"
              variant="secondary"
              size="md"
              onPress={() => router.push('/stock')}
            />
            <Button
              label="Añadir"
              icon="add"
              size="md"
              onPress={() => router.push('/producto')}
            />
          </View>
        </View>

        <Field
          placeholder="Buscar producto o SKU"
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
        />

        <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
          <Chip
            label="Todos"
            selected={filter === 'all'}
            onPress={() => setFilter('all')}
          />
          <Chip
            label={`Bajo stock${lowStockCount > 0 ? ` (${lowStockCount})` : ''}`}
            selected={filter === 'low'}
            onPress={() => setFilter('low')}
          />
        </View>
      </View>

      <FlatList
        style={{ flex: 1 }}
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{
          paddingHorizontal: theme.spacing.lg,
          paddingBottom: theme.spacing.huge,
          gap: theme.spacing.sm,
        }}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({ pathname: '/producto', params: { id: item.id } })
            }
            style={({ pressed }) => [
              {
                flexDirection: 'row',
                alignItems: 'center',
                gap: theme.spacing.md,
                backgroundColor: theme.colors.surface,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.md,
                padding: theme.spacing.md,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="label" numberOfLines={1}>
                {item.name}
              </AppText>
              <AppText
                variant="caption"
                color={isLowStock(item.stock, item.stockMin) ? 'warning' : 'ink3'}
                numberOfLines={1}
              >
                {item.sku ? `${item.sku} · ` : ''}
                Stock {item.stock}
                {item.saleMode === 'weight' ? ' kg' : ''}
                {isLowStock(item.stock, item.stockMin) ? ' · Bajo stock' : ''}
              </AppText>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <AppText variant="subtitle" style={{ fontVariant: ['tabular-nums'] }}>
                {formatMoney(money(item.priceCents, business.baseCurrency))}
                {item.saleMode === 'weight' ? ' / kg' : ''}
              </AppText>
              {!item.active ? (
                <AppText variant="caption" color="warning">
                  Inactivo
                </AppText>
              ) : null}
            </View>
          </Pressable>
        )}
        ListEmptyComponent={empty}
      />
    </SafeAreaView>
  );
}
