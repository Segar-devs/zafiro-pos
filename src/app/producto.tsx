import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { AppText, Button, Card, Chip, Field, Screen } from '@/components/ui';
import { useDatabase } from '@/data/provider';
import {
  adjustStock,
  createProduct,
  deleteProduct,
  getProduct,
  updateProduct,
} from '@/data/repositories/products';
import { money, parseMoneyInput } from '@/domain/money';
import type { SaleMode } from '@/domain/sale';
import { useCategories } from '@/features/catalog/use-products';
import { useBusiness } from '@/features/settings/use-business';
import { useTheme } from '@/theme';

export default function ProductFormScreen() {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const { driver, bump } = useDatabase();
  const { business } = useBusiness();
  const { categories } = useCategories();
  const editing = typeof params.id === 'string' && params.id.length > 0;

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [price, setPrice] = useState('');
  const [cost, setCost] = useState('');
  const [stock, setStock] = useState('0');
  const [stockMin, setStockMin] = useState('0');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [saleMode, setSaleMode] = useState<SaleMode>('unit');
  const [active, setActive] = useState(true);
  const [originalStock, setOriginalStock] = useState(0);
  const [loading, setLoading] = useState(editing);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) {
      return;
    }
    let mounted = true;
    (async () => {
      try {
        const product = await getProduct(driver, params.id!);
        if (!mounted) {
          return;
        }
        if (!product) {
          setError('Producto no encontrado');
          return;
        }
        setName(product.name);
        setSku(product.sku ?? '');
        setPrice((product.priceCents / 100).toFixed(2).replace('.', ','));
        setCost((product.costCents / 100).toFixed(2).replace('.', ','));
        setStock(String(product.stock));
        setOriginalStock(product.stock);
        setStockMin(String(product.stockMin));
        setCategoryId(product.categoryId);
        setSaleMode(product.saleMode);
        setActive(product.active);
      } catch (cause) {
        setError((cause as Error).message);
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [driver, editing, params.id]);

  if (!business || loading) {
    return (
      <Screen>
        <AppText variant="bodySmall" muted>
          Cargando…
        </AppText>
      </Screen>
    );
  }

  const save = async () => {
    setError(null);
    if (name.trim().length < 2) {
      setError('Escribe el nombre del producto.');
      return;
    }
    const priceMoney = parseMoneyInput(price, business.baseCurrency);
    if (!priceMoney) {
      setError('El precio no es válido.');
      return;
    }
    const costMoney =
      parseMoneyInput(cost || '0', business.baseCurrency) ??
      money(0, business.baseCurrency);
    const stockValue = Number(String(stock).replace(',', '.'));
    const stockMinValue = Number(String(stockMin).replace(',', '.')) || 0;
    if (!Number.isFinite(stockValue) || stockValue < 0) {
      setError('El stock no es válido.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await updateProduct(driver, params.id!, {
          name: name.trim(),
          sku: sku.trim() || null,
          categoryId,
          priceCents: priceMoney.amount,
          costCents: costMoney.amount,
          stockMin: stockMinValue,
          saleMode,
          active,
        });
        const delta = stockValue - originalStock;
        if (delta !== 0) {
          await adjustStock(
            driver,
            params.id!,
            'adjustment',
            delta,
            'ajuste manual',
            business.allowNegativeStock,
          );
        }
      } else {
        await createProduct(driver, {
          name: name.trim(),
          sku: sku.trim() || null,
          categoryId,
          priceCents: priceMoney.amount,
          costCents: costMoney.amount,
          stock: stockValue,
          stockMin: stockMinValue,
          saleMode,
          active,
        });
      }
      bump();
      router.back();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    Alert.alert(
      'Eliminar producto',
      `Se quitará «${name.trim() || 'este producto'}» del catálogo. Si tiene ventas o movimientos, se ocultará para conservar el historial.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            setSaving(true);
            try {
              const result = await deleteProduct(driver, params.id!);
              bump();
              Alert.alert(
                'Producto eliminado',
                result === 'archived'
                  ? 'Tenía ventas o movimientos: se desactivó y ya no aparece en la venta.'
                  : 'Se eliminó del catálogo.',
                [{ text: 'OK', onPress: () => router.back() }],
              );
            } catch (cause) {
              setError((cause as Error).message);
              setSaving(false);
            }
          },
        },
      ],
    );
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
        <AppText variant="title">{editing ? 'Editar producto' : 'Nuevo producto'}</AppText>
        <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
      </View>

      <Field
        label="Nombre"
        value={name}
        onChangeText={setName}
        placeholder="Ej. Café 1 kg"
        autoFocus={!editing}
      />
      <Field
        label="SKU / código (opcional)"
        value={sku}
        onChangeText={setSku}
        autoCapitalize="characters"
        placeholder="Ej. CAF-001"
      />

      <View style={{ flexDirection: 'row', gap: theme.spacing.md }}>
        <View style={{ flex: 1 }}>
          <Field
            label={
              saleMode === 'weight'
                ? `Precio por kg (${business.baseCurrency})`
                : `Precio (${business.baseCurrency})`
            }
            value={price}
            onChangeText={setPrice}
            keyboardType="decimal-pad"
            placeholder="0,00"
          />
        </View>
        <View style={{ flex: 1 }}>
          <Field
            label="Costo (opcional)"
            value={cost}
            onChangeText={setCost}
            keyboardType="decimal-pad"
            placeholder="0,00"
          />
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: theme.spacing.md }}>
        <View style={{ flex: 1 }}>
          <Field
            label={saleMode === 'weight' ? 'Stock (kg)' : 'Stock'}
            value={stock}
            onChangeText={setStock}
            keyboardType="decimal-pad"
          />
        </View>
        <View style={{ flex: 1 }}>
          <Field
            label={saleMode === 'weight' ? 'Stock mínimo (kg)' : 'Stock mínimo'}
            value={stockMin}
            onChangeText={setStockMin}
            keyboardType="decimal-pad"
          />
        </View>
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="label" muted>
          Tipo de venta
        </AppText>
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
          <Chip
            label="Por pieza"
            selected={saleMode === 'unit'}
            onPress={() => setSaleMode('unit')}
          />
          <Chip
            label="Por kilo"
            selected={saleMode === 'weight'}
            onPress={() => setSaleMode('weight')}
          />
        </View>
        <AppText variant="caption" muted>
          {saleMode === 'weight'
            ? 'El precio es por kilo; al vender se pesa la pieza (gramos o kilos).'
            : 'Se vende por unidad.'}
        </AppText>
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="label" muted>
          Categoría
        </AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          <Chip
            label="Sin categoría"
            selected={!categoryId}
            onPress={() => setCategoryId(null)}
          />
          {categories.map((category) => (
            <Chip
              key={category.id}
              label={category.name}
              selected={categoryId === category.id}
              onPress={() => setCategoryId(category.id)}
            />
          ))}
        </View>
        {categories.length === 0 ? (
          <AppText variant="caption" muted>
            Puedes crear categorías en Ajustes.
          </AppText>
        ) : null}
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="label" muted>
          Estado
        </AppText>
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
          <Chip label="Activo" selected={active} onPress={() => setActive(true)} />
          <Chip label="Inactivo" selected={!active} onPress={() => setActive(false)} />
        </View>
      </View>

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

      <Button
        label={editing ? 'Guardar cambios' : 'Crear producto'}
        onPress={save}
        loading={saving}
        fullWidth
      />
      <Button
        label="Cancelar"
        variant="secondary"
        onPress={() => router.back()}
        fullWidth
      />
      {editing ? (
        <Button
          label="Eliminar producto"
          variant="danger"
          icon="trash-outline"
          onPress={remove}
          disabled={saving}
          fullWidth
        />
      ) : null}
    </Screen>
  );
}
