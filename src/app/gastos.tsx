import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { AppText, Button, Card, Chip, Field, Screen } from '@/components/ui';
import { useDatabase } from '@/data/provider';
import {
  createExpense,
  listExpenses,
  type Expense,
} from '@/data/repositories/expenses';
import { formatMoney, money, parseMoneyInput, type Currency } from '@/domain/money';
import { usdCentsFrom, vesCentsFromUsd } from '@/domain/exchange';
import { useBusiness } from '@/features/settings/use-business';
import { useTheme } from '@/theme';

const CATEGORIES = ['Proveedor', 'Servicios', 'Transporte', 'Otros'] as const;
const currencies: Record<Currency, string> = {
  VES: 'Bolívares',
  USD: 'Dólares',
};
const METHODS = [
  { key: 'cash', label: 'Efectivo' },
  { key: 'card', label: 'Tarjeta' },
  { key: 'transfer', label: 'Transferencia' },
  { key: 'mobile', label: 'Pago móvil' },
] as const;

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

export default function ExpensesScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { driver, bump } = useDatabase();
  const { business } = useBusiness();
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [category, setCategory] = useState<string>('Proveedor');
  const [supplier, setSupplier] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<string>('cash');
  const [inputCurrency, setInputCurrency] = useState<Currency | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = async () => {
    setExpenses(await listExpenses(driver, { limit: 100 }));
  };

  useEffect(() => {
    let active = true;
    listExpenses(driver, { limit: 100 })
      .then((rows) => {
        if (active) {
          setExpenses(rows);
          setLoaded(true);
        }
      })
      .catch((cause) => {
        if (active) {
          setError((cause as Error).message);
          setLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [driver]);

  if (!business || !loaded) {
    return (
      <Screen>
        <AppText variant="bodySmall" muted>
          Cargando gastos…
        </AppText>
      </Screen>
    );
  }

  const currency = business.baseCurrency;
  const rate = business.exchangeRate ?? null;
  const expenseCurrency = inputCurrency ?? currency;
  const parsedAmount = parseMoneyInput(amount, expenseCurrency);
  // Vista previa a la tasa de hoy: se congela al guardar.
  const previewOther =
    parsedAmount && rate
      ? expenseCurrency === 'USD'
        ? vesCentsFromUsd(parsedAmount.amount, rate, currency)
        : usdCentsFrom(parsedAmount.amount, expenseCurrency, rate, currency)
      : null;
  const total = expenses.reduce((sum, expense) => sum + expense.amountUsdCents, 0);

  const save = async () => {
    const parsed = parseMoneyInput(amount, expenseCurrency);
    if (!parsed || parsed.amount <= 0) {
      setError('Escribe un monto válido.');
      return;
    }
    if (description.trim().length < 2) {
      setError('Describe el gasto.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createExpense(driver, {
        category,
        supplier: supplier.trim() || null,
        description: description.trim(),
        amountCents: parsed.amount,
        currency: expenseCurrency,
        exchangeRate: rate,
        baseCurrency: currency,
        paymentMethod: method,
      });
      setSupplier('');
      setDescription('');
      setAmount('');
      setInputCurrency(null);
      await load();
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
        <View style={{ flex: 1 }}>
          <AppText variant="title">Gastos</AppText>
          <AppText variant="caption" muted>
            Proveedores, servicios y otros
          </AppText>
        </View>
        <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
      </View>

      <Card style={{ gap: theme.spacing.md }}>
        <AppText variant="subtitle">Nuevo gasto</AppText>
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
          {CATEGORIES.map((item) => (
            <Chip
              key={item}
              label={item}
              selected={category === item}
              onPress={() => setCategory(item)}
            />
          ))}
        </View>
        <Field
          label="Proveedor (opcional)"
          value={supplier}
          onChangeText={setSupplier}
          placeholder="Nombre del proveedor"
        />
        <Field
          label="Descripción"
          value={description}
          onChangeText={setDescription}
          placeholder="Ej. Compra de mercancía"
        />
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
          {business.secondaryCurrency ? (
            <>
              <Chip
                label={currencies[currency]}
                selected={expenseCurrency === currency}
                onPress={() => setInputCurrency(currency)}
              />
              <Chip
                label={currencies[business.secondaryCurrency]}
                selected={expenseCurrency === business.secondaryCurrency}
                onPress={() => setInputCurrency(business.secondaryCurrency)}
              />
            </>
          ) : null}
        </View>
        <Field
          label={`Monto (${expenseCurrency})`}
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          placeholder="0,00"
        />
        {previewOther !== null ? (
          <AppText variant="caption" muted>
            ≈{' '}
            {formatMoney(
              money(previewOther, expenseCurrency === 'USD' ? 'VES' : 'USD'),
            )}{' '}
            a la tasa de hoy. Se congela al guardar: es el costo real de la compra.
          </AppText>
        ) : null}
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
          {METHODS.map((item) => (
            <Chip
              key={item.key}
              label={item.label}
              selected={method === item.key}
              onPress={() => setMethod(item.key)}
            />
          ))}
        </View>
        <Button label="Guardar gasto" onPress={() => void save()} loading={saving} fullWidth />
      </Card>

      <Card style={{ gap: theme.spacing.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <AppText variant="subtitle">Últimos gastos</AppText>
          <AppText variant="subtitle">{formatMoney(money(total, 'USD'))}</AppText>
        </View>
        <AppText variant="caption" muted>
          Total en dólares: cada compra queda congelada a la tasa del día en que se
          registró.
        </AppText>
        {expenses.length === 0 ? (
          <AppText variant="caption" muted>
            Todavía no hay gastos.
          </AppText>
        ) : (
          expenses.map((expense) => {
            const frozenVes =
              expense.currency === 'USD' && expense.exchangeRate
                ? vesCentsFromUsd(expense.amountUsdCents, expense.exchangeRate, currency)
                : null;
            return (
              <View
                key={expense.id}
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingVertical: theme.spacing.sm,
                  borderBottomWidth: 1,
                  borderBottomColor: theme.colors.border,
                }}
              >
                <View style={{ flex: 1 }}>
                  <AppText variant="bodySmall">{expense.description}</AppText>
                  <AppText variant="caption" muted>
                    {expense.category}
                    {expense.supplier ? ` · ${expense.supplier}` : ''} ·{' '}
                    {formatDateOnly(expense.createdAt)}
                  </AppText>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <AppText variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                    {formatMoney(money(expense.amountCents, expense.currency))}
                  </AppText>
                  {expense.currency === 'USD' ? (
                    frozenVes !== null ? (
                      <AppText variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
                        {formatMoney(money(frozenVes, 'VES'))} del día
                      </AppText>
                    ) : null
                  ) : (
                    <AppText variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
                      {formatMoney(money(expense.amountUsdCents, 'USD'))} del día
                    </AppText>
                  )}
                </View>
              </View>
            );
          })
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
