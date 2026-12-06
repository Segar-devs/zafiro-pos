import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { registerSale } from '@/application/sales';
import { AppText, Button, Chip, Field } from '@/components/ui';
import { useDatabase } from '@/data/provider';
import type { Business } from '@/data/repositories/business';
import { ensureCustomerByName } from '@/data/repositories/customers';
import {
  formatMoney,
  money,
  parseMoneyInput,
  toBase,
  toSecondary,
  type Currency,
  type CurrencyConfig,
} from '@/domain/money';
import type { Payment, PaymentMethod } from '@/domain/sale';
import { useTheme } from '@/theme';

import { useCart } from './cart';

interface PaymentSheetProps {
  visible: boolean;
  business: Business;
  config: CurrencyConfig;
  onClose: () => void;
  onDone: (saleId: string) => void;
}

const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  mobile: 'Pago móvil',
  credit: 'Fiado',
};

const METHOD_ICON: Record<PaymentMethod, React.ComponentProps<typeof Ionicons>['name']> = {
  cash: 'cash-outline',
  card: 'card-outline',
  transfer: 'swap-horizontal-outline',
  mobile: 'phone-portrait-outline',
  credit: 'time-outline',
};

export function PaymentSheet({
  visible,
  business,
  config,
  onClose,
  onDone,
}: PaymentSheetProps) {
  const theme = useTheme();
  const cart = useCart();
  const { driver, bump } = useDatabase();

  const [payments, setPayments] = useState<Payment[]>([]);
  const [cashInput, setCashInput] = useState('');
  const [cashCurrency, setCashCurrency] = useState<Currency>(config.base);
  const [cashOpen, setCashOpen] = useState(false);
  const [split, setSplit] = useState(false);
  const [splitInput, setSplitInput] = useState('');
  const [customerOpen, setCustomerOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const total = cart.totals.total;

  const paidBase = useMemo(
    () =>
      payments.reduce(
        (sum, payment) => sum + toBase(payment.amount, config).amount,
        0,
      ),
    [payments, config],
  );

  const remaining = Math.max(0, total.amount - paidBase);
  const change = Math.max(0, paidBase - total.amount);
  const totalSecondary =
    config.mode === 'MIXED' && config.secondary ? toSecondary(total, config) : null;
  const remainingSecondary =
    config.mode === 'MIXED' && config.secondary
      ? toSecondary(money(remaining, config.base), config)
      : null;
  const hasCustomer = customerName.trim().length > 0;

  const addPayment = (method: PaymentMethod, raw: string | null) => {
    if (remaining <= 0) {
      return;
    }
    const currency = method === 'cash' ? cashCurrency : config.base;
    let amount = money(remaining, config.base);
    if (raw !== null && raw.trim()) {
      const parsed = parseMoneyInput(raw, currency);
      if (!parsed || parsed.amount <= 0) {
        setError('Escribe un importe válido.');
        return;
      }
      // El efectivo puede sobrar (cambio); los demás métodos no cobran de más.
      const cents =
        method === 'cash' ? parsed.amount : Math.min(parsed.amount, remaining);
      amount = method === 'cash' ? parsed : money(cents, currency);
    }
    setPayments((current) => [...current, { method, amount }]);
    setError(null);
  };

  const pickMethod = (method: PaymentMethod) => {
    if (submitting || remaining <= 0) {
      return;
    }
    if (method === 'cash') {
      if (split && splitInput.trim()) {
        setCashCurrency(config.base);
        setCashInput(splitInput);
        setSplitInput('');
      }
      setCashOpen(true);
      return;
    }
    addPayment(method, split ? splitInput : null);
    if (split) {
      setSplitInput('');
    }
    setCashOpen(false);
  };

  const addCash = () => {
    addPayment('cash', cashInput.trim() ? cashInput : null);
    setCashInput('');
    setCashOpen(false);
  };

  const removePayment = (index: number) => {
    setPayments((current) => current.filter((_, position) => position !== index));
  };

  const confirm = async () => {
    const name = customerName.trim();
    if (remaining > 0 && !name) {
      setError('Para dejar saldo pendiente, escribe el nombre del cliente.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const customer = name ? await ensureCustomerByName(driver, name) : null;
      const sale = await registerSale(driver, {
        lines: cart.lines.map((line) => ({
          productId: line.productId,
          name: line.name,
          unitPrice: money(line.unitPriceCents, line.currency),
          quantity: line.quantity,
          taxRate: line.taxRate,
          pricesIncludeTax: line.pricesIncludeTax,
          saleMode: line.saleMode,
        })),
        payments,
        customerId: customer?.id ?? null,
        taxRate: cart.lines[0]?.taxRate ?? business.taxRate,
        pricesIncludeTax:
          cart.lines[0]?.pricesIncludeTax ?? business.pricesIncludeTax,
      });
      cart.clear();
      bump();
      onDone(sale.id);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const canConfirm =
    cart.lines.length > 0 && (remaining === 0 || customerName.trim().length > 0);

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
            maxHeight: '92%',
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
            <AppText variant="subtitle">Cobrar</AppText>
            <Button label="Cerrar" variant="secondary" size="md" onPress={onClose} />
          </View>

          <ScrollView
            contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={{ alignItems: 'center', gap: 2 }}>
              <AppText variant="label" muted>
                Total a cobrar
              </AppText>
              <AppText variant="total">{formatMoney(total)}</AppText>
              {totalSecondary ? (
                <AppText variant="caption" muted>
                  {formatMoney(totalSecondary)}
                </AppText>
              ) : null}
            </View>

            <View style={{ gap: theme.spacing.sm }}>
              <AppText variant="label" muted>
                ¿Cómo paga?
              </AppText>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
                {(['cash', 'card', 'transfer', 'mobile'] as PaymentMethod[]).map((method) => {
                  const disabled = remaining <= 0 || submitting;
                  const active = method === 'cash' && cashOpen;
                  return (
                    <Pressable
                      key={method}
                      accessibilityRole="button"
                      accessibilityLabel={METHOD_LABEL[method]}
                      accessibilityState={{ disabled }}
                      disabled={disabled}
                      onPress={() => pickMethod(method)}
                      style={({ pressed }) => ({
                        flexBasis: '47%',
                        flexGrow: 1,
                        minHeight: 56,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: theme.spacing.sm,
                        paddingHorizontal: theme.spacing.md,
                        borderRadius: theme.radius.md,
                        borderWidth: 1,
                        borderColor: active ? theme.colors.accent : theme.colors.border,
                        backgroundColor: active ? theme.colors.accentSoft : theme.colors.surface2,
                        opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
                      })}
                    >
                      <Ionicons
                        name={METHOD_ICON[method]}
                        size={20}
                        color={active ? theme.colors.onAccentSoft : theme.colors.accent}
                      />
                      <AppText variant="label" style={{ flexShrink: 1 }}>
                        {METHOD_LABEL[method]}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>

              {cashOpen ? (
                <View
                  style={{
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radius.md,
                    padding: theme.spacing.md,
                    gap: theme.spacing.sm,
                  }}
                >
                  {config.mode === 'MIXED' && config.secondary ? (
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Chip
                        label={config.base}
                        selected={cashCurrency === config.base}
                        onPress={() => setCashCurrency(config.base)}
                      />
                      <Chip
                        label={config.secondary}
                        selected={cashCurrency === config.secondary}
                        onPress={() => {
                          if (config.secondary) {
                            setCashCurrency(config.secondary);
                          }
                        }}
                      />
                    </View>
                  ) : null}
                  <View
                    style={{ flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'center' }}
                  >
                    <View style={{ flex: 1 }}>
                      <Field
                        label={`Efectivo recibido (${cashCurrency})`}
                        placeholder="0,00"
                        keyboardType="decimal-pad"
                        value={cashInput}
                        onChangeText={setCashInput}
                        hint="Si sobra, se calcula el cambio."
                      />
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
                    <Button
                      label={cashInput.trim() ? 'Añadir efectivo' : 'Cobrar exacto'}
                      size="md"
                      style={{ flex: 1 }}
                      onPress={addCash}
                      disabled={submitting}
                    />
                    <Button
                      label="Cancelar"
                      variant="ghost"
                      size="md"
                      onPress={() => {
                        setCashOpen(false);
                        setCashInput('');
                      }}
                    />
                  </View>
                </View>
              ) : null}

              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: split }}
                onPress={() => {
                  setSplit((value) => !value);
                  setSplitInput('');
                }}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: theme.spacing.sm,
                  minHeight: 44,
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <Ionicons
                  name={split ? 'checkbox' : 'square-outline'}
                  size={18}
                  color={split ? theme.colors.accent : theme.colors.ink3}
                />
                <AppText variant="label">Pago dividido</AppText>
              </Pressable>

              {split ? (
                <Field
                  label="Importe de este pago"
                  placeholder="0,00"
                  keyboardType="decimal-pad"
                  value={splitInput}
                  onChangeText={setSplitInput}
                  hint={`Vacío = todo lo que falta (${formatMoney(money(remaining, config.base))}).`}
                />
              ) : null}
            </View>

            {customerOpen ? (
              <View style={{ gap: theme.spacing.sm }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: true }}
                  onPress={() => setCustomerOpen(false)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: theme.spacing.sm,
                    minHeight: 44,
                  }}
                >
                  <Ionicons name="person-outline" size={18} color={theme.colors.ink3} />
                  <View style={{ flex: 1 }}>
                    <AppText variant="label">Cliente en el ticket</AppText>
                    <AppText variant="caption" muted numberOfLines={1}>
                      {hasCustomer
                        ? customerName.trim()
                        : remaining > 0
                          ? 'Obligatorio para fiar'
                          : 'Opcional'}
                    </AppText>
                  </View>
                  <Ionicons
                    name="chevron-up"
                    size={18}
                    color={theme.colors.ink3}
                  />
                </Pressable>
                <Field
                  value={customerName}
                  onChangeText={setCustomerName}
                  placeholder="Nombre del cliente"
                  hint={
                    remaining > 0
                      ? 'Se guardará el saldo pendiente en su cuenta.'
                      : 'Solo si quieres que el nombre salga impreso.'
                  }
                />
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Fiar o añadir cliente"
                onPress={() => setCustomerOpen(true)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: theme.spacing.sm,
                  minHeight: 52,
                  paddingHorizontal: theme.spacing.md,
                  borderRadius: theme.radius.md,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: pressed ? theme.colors.surface3 : theme.colors.surface2,
                })}
              >
                <Ionicons name="person-add-outline" size={18} color={theme.colors.accent} />
                <AppText variant="label" style={{ flex: 1 }}>
                  Fiar o añadir cliente
                </AppText>
                <Ionicons name="chevron-down" size={18} color={theme.colors.ink3} />
              </Pressable>
            )}

            {payments.length > 0 ? (
              <View style={{ gap: theme.spacing.xs }}>
                <AppText variant="label" muted>
                  Pagos
                </AppText>
                {payments.map((payment, index) => (
                  <View
                    key={`${payment.method}-${index}`}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: theme.spacing.sm,
                      borderBottomWidth: 1,
                      borderBottomColor: theme.colors.border,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Ionicons
                        name={METHOD_ICON[payment.method]}
                        size={18}
                        color={theme.colors.ink2}
                      />
                      <AppText variant="bodySmall">{METHOD_LABEL[payment.method]}</AppText>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <AppText variant="bodySmall" style={{ fontVariant: ['tabular-nums'] }}>
                        {formatMoney(payment.amount)}
                      </AppText>
                      <Pressable
                        accessibilityLabel="Quitar pago"
                        onPress={() => removePayment(index)}
                        style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Ionicons name="close" size={18} color={theme.colors.ink3} />
                      </Pressable>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}

            {remaining > 0 ? (
              <View
                style={{
                  backgroundColor: theme.colors.warningSoft,
                  borderRadius: theme.radius.md,
                  padding: theme.spacing.md,
                  gap: 2,
                }}
              >
                <AppText variant="caption" muted>
                  {hasCustomer ? 'Quedará a crédito' : 'Falta por cobrar'}
                </AppText>
                <AppText variant="subtitle">
                  {formatMoney(money(remaining, config.base))}
                </AppText>
                {remainingSecondary ? (
                  <AppText variant="caption" muted>
                    {formatMoney(remainingSecondary)}
                  </AppText>
                ) : null}
                <AppText variant="caption" muted>
                  {hasCustomer
                    ? 'Se guardará en la cuenta del cliente.'
                    : 'Añade otro pago o escribe el cliente para fiar.'}
                </AppText>
              </View>
            ) : payments.length > 0 ? (
              <View
                style={{
                  backgroundColor: theme.colors.successSoft,
                  borderRadius: theme.radius.md,
                  padding: theme.spacing.md,
                  gap: 2,
                }}
              >
                <AppText variant="caption" muted>
                  {change > 0 ? 'Cambio' : 'Pago completo'}
                </AppText>
                <AppText variant="subtitle">
                  {formatMoney(money(change > 0 ? change : paidBase, config.base))}
                </AppText>
                <AppText variant="caption" muted>
                  {change > 0 ? 'Devuelve el cambio al cliente.' : 'Puedes confirmar la venta.'}
                </AppText>
              </View>
            ) : null}

            {error ? (
              <View
                style={{
                  backgroundColor: theme.colors.dangerSoft,
                  borderRadius: theme.radius.sm,
                  padding: theme.spacing.md,
                }}
              >
                <AppText variant="caption" color="danger">
                  {error}
                </AppText>
              </View>
            ) : null}

            <Button
              label={
                remaining > 0
                  ? hasCustomer
                    ? 'Fiar y cobrar'
                    : 'Falta por cobrar'
                  : 'Confirmar venta'
              }
              icon={
                remaining > 0 && hasCustomer
                  ? 'time-outline'
                  : 'checkmark-circle-outline'
              }
              onPress={confirm}
              disabled={!canConfirm || submitting}
              loading={submitting}
              fullWidth
            />
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
