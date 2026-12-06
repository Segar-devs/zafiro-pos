import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText, Button, Chip, EmptyState, FadeIn, Field } from '@/components/ui';
import { currencyConfigOf } from '@/data/repositories/business';
import type { Product } from '@/data/repositories/products';
import { formatMoney, formatOfficialRate, toSecondary } from '@/domain/money';
import { useCategories, useProducts } from '@/features/catalog/use-products';
import { useCart } from '@/features/sales/cart';
import { CartSheet } from '@/features/sales/cart-sheet';
import { PaymentSheet } from '@/features/sales/payment-sheet';
import { ProductCard } from '@/features/sales/product-card';
import { QuickActions } from '@/features/sales/quick-actions';
import { WeightSheet } from '@/features/sales/weight-sheet';
import { useBusiness } from '@/features/settings/use-business';
import { useTheme } from '@/theme';

export default function SaleScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { business } = useBusiness();
  const { products, loading } = useProducts();
  const { categories } = useCategories();
  const cart = useCart();

  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [weightProduct, setWeightProduct] = useState<Product | null>(null);

  const config = business ? currencyConfigOf(business) : null;

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return products.filter((product) => {
      if (categoryId && product.categoryId !== categoryId) {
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
  }, [products, query, categoryId]);

  if (!business || !config) {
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
          Preparando la caja…
        </AppText>
      </SafeAreaView>
    );
  }

  const total = cart.totals.total;
  const secondary =
    config.mode === 'MIXED' && config.secondary ? toSecondary(total, config) : null;
  const rateLabel =
    config.mode === 'MIXED' && config.rate && config.secondary
      ? formatOfficialRate(config.rate, config.base, business.rateSource)
      : null;

  const options = {
    currency: business.baseCurrency,
    taxRate: business.taxRate,
    pricesIncludeTax: business.pricesIncludeTax,
  };

  const addProduct = (product: Product) => {
    if (product.saleMode === 'weight') {
      setWeightProduct(product);
      return;
    }
    cart.add(product, options);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <View style={{ padding: theme.spacing.lg, gap: theme.spacing.md }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <View style={{ flex: 1, paddingRight: theme.spacing.sm }}>
            <AppText variant="title">Venta</AppText>
            <AppText variant="caption" muted numberOfLines={1}>
              {business.name}
            </AppText>
            {rateLabel ? (
              <AppText variant="caption" muted numberOfLines={1}>
                {rateLabel}
              </AppText>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
            <Pressable
              accessibilityLabel="Accesos rápidos: historial, por cobrar, caja y gastos"
              onPress={() => setMenuOpen(true)}
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: theme.colors.surface2,
              }}
            >
              <Ionicons name="grid-outline" size={20} color={theme.colors.accent} />
            </Pressable>
            {business.cashEnabled ? (
              <Pressable
                accessibilityLabel="Abrir o cerrar caja"
                onPress={() => router.push('/caja')}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: theme.colors.surface2,
                }}
              >
                <Ionicons name="wallet-outline" size={20} color={theme.colors.accent} />
              </Pressable>
            ) : null}
          </View>
        </View>

        <Field
          placeholder="Buscar producto o SKU"
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
        />

        {categories.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: theme.spacing.sm }}
          >
            <Chip label="Todos" selected={!categoryId} onPress={() => setCategoryId(null)} />
            {categories.map((category) => (
              <Chip
                key={category.id}
                label={category.name}
                selected={categoryId === category.id}
                onPress={() => setCategoryId(category.id)}
              />
            ))}
          </ScrollView>
        ) : null}
      </View>

      <FlatList
        style={{ flex: 1 }}
        data={filtered}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={{ gap: theme.spacing.md }}
        contentContainerStyle={{
          paddingHorizontal: theme.spacing.lg,
          paddingBottom: cart.count > 0 ? 128 : 24,
          gap: theme.spacing.md,
        }}
        renderItem={({ item, index }) => (
          <FadeIn delay={Math.min(index * 20, 120)} style={{ flex: 1 }}>
            <ProductCard
              product={item}
              config={config}
              allowNegativeStock={business.allowNegativeStock}
              onPress={() => addProduct(item)}
            />
          </FadeIn>
        )}
        ListEmptyComponent={
          loading ? undefined : (
            <EmptyState
              icon="cube-outline"
              title="Sin productos"
              description="Añade tu primer producto para empezar a vender."
              actionLabel="Añadir producto"
              onAction={() => router.push('/producto')}
            />
          )
        }
      />

      {cart.count > 0 ? (
        <FadeIn
          translateY={24}
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}
        >
          <View
            style={{
              padding: theme.spacing.lg,
              backgroundColor: theme.colors.surface,
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.spacing.md,
            }}
          >
            <Pressable style={{ flex: 1 }} onPress={() => setCartOpen(true)}>
              <AppText variant="label" muted>
                {cart.count} artículo{cart.count === 1 ? '' : 's'}
              </AppText>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                <AppText variant="total">{formatMoney(total)}</AppText>
                {secondary ? (
                  <AppText variant="caption" muted>
                    {formatMoney(secondary)}
                  </AppText>
                ) : null}
              </View>
            </Pressable>
            <Button label="Cobrar" icon="card-outline" onPress={() => setPayOpen(true)} />
          </View>
        </FadeIn>
      ) : null}

      <CartSheet
        visible={cartOpen}
        config={config}
        onClose={() => setCartOpen(false)}
        onCheckout={() => {
          setCartOpen(false);
          setPayOpen(true);
        }}
      />

      <PaymentSheet
        key={payOpen ? 'pay-open' : 'pay-closed'}
        visible={payOpen}
        business={business}
        config={config}
        onClose={() => setPayOpen(false)}
        onDone={(saleId) => {
          setPayOpen(false);
          router.push({ pathname: '/ticket', params: { id: saleId } });
        }}
      />

      <WeightSheet
        key={`${weightProduct?.id ?? 'none'}-${weightProduct ? 'open' : 'closed'}`}
        visible={weightProduct !== null}
        product={weightProduct}
        currency={business.baseCurrency}
        taxRate={business.taxRate}
        pricesIncludeTax={business.pricesIncludeTax}
        onClose={() => setWeightProduct(null)}
        onAdd={(quantityKg) => {
          if (weightProduct) {
            cart.add(weightProduct, options, quantityKg);
          }
          setWeightProduct(null);
        }}
      />

      <QuickActions visible={menuOpen} onClose={() => setMenuOpen(false)} />
    </SafeAreaView>
  );
}
