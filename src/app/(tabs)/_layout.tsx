import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router/js-tabs';

import { isLowStock } from '@/domain/stock';
import { useProducts } from '@/features/catalog/use-products';
import { useTheme } from '@/theme';

export default function TabsLayout() {
  const theme = useTheme();
  const { products } = useProducts();
  const lowStock = products.filter((product) => isLowStock(product.stock, product.stockMin)).length;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.accent,
        tabBarInactiveTintColor: theme.colors.ink3,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
          borderTopWidth: 1,
          height: 72,
          paddingTop: 6,
          paddingBottom: 10,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarHideOnKeyboard: true,
        sceneStyle: { backgroundColor: theme.colors.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Venta',
          tabBarIcon: ({ color }) => (
            <Ionicons name="cart-outline" size={22} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="productos"
        options={{
          title: 'Productos',
          tabBarBadge: lowStock > 0 ? lowStock : undefined,
          tabBarBadgeStyle: { backgroundColor: theme.colors.warning, color: '#FFFFFF' },
          tabBarIcon: ({ color }) => (
            <Ionicons name="pricetags-outline" size={22} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="reportes"
        options={{
          title: 'Reportes',
          tabBarIcon: ({ color }) => (
            <Ionicons name="stats-chart-outline" size={22} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="ajustes"
        options={{
          title: 'Ajustes',
          tabBarIcon: ({ color }) => (
            <Ionicons name="options-outline" size={22} color={color as string} />
          ),
        }}
      />
    </Tabs>
  );
}
