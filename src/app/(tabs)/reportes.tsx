import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { AppText, Button, Card, Chip, Field, Screen } from '@/components/ui';
import { useDatabase } from '@/data/provider';
import { listSales } from '@/data/repositories/sales';
import { formatMoney, money } from '@/domain/money';
import {
  useRangeReport,
  useReceivables,
  useTopProducts,
} from '@/features/reports/use-reports';
import { useBusiness } from '@/features/settings/use-business';
import { shareReportCsv } from '@/lib/report-csv';
import { shareReportPdf } from '@/lib/report-pdf';
import { useTheme } from '@/theme';

const METHOD_LABEL: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  mobile: 'Pago móvil',
};

type Period = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

interface Range {
  period: Period;
  from: string;
  to: string;
  label: string;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function dateInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function shortDate(date: Date): string {
  return date.toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function presetRange(period: Exclude<Period, 'custom'>): Range {
  const today = startOfDay(new Date());
  const tomorrow = addDays(today, 1);

  if (period === 'today') {
    return {
      period,
      from: today.toISOString(),
      to: tomorrow.toISOString(),
      label: `Hoy · ${shortDate(today)}`,
    };
  }
  if (period === 'yesterday') {
    return {
      period,
      from: addDays(today, -1).toISOString(),
      to: today.toISOString(),
      label: `Ayer · ${shortDate(addDays(today, -1))}`,
    };
  }
  if (period === 'week') {
    return {
      period,
      from: addDays(today, -6).toISOString(),
      to: tomorrow.toISOString(),
      label: 'Últimos 7 días',
    };
  }
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  return {
    period,
    from: monthStart.toISOString(),
    to: tomorrow.toISOString(),
    label: today.toLocaleDateString('es-VE', { month: 'long', year: 'numeric' }),
  };
}

function parseDateInput(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export default function ReportsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { driver } = useDatabase();
  const { business } = useBusiness();
  const [range, setRange] = useState<Range>(() => presetRange('today'));
  const [customOpen, setCustomOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState(() => dateInput(new Date()));
  const [customTo, setCustomTo] = useState(() => dateInput(new Date()));
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { report } = useRangeReport(range.from, range.to);
  const { products } = useTopProducts(5, range.from, range.to);
  const { items } = useReceivables();

  if (!business || !report) {
    return (
      <Screen>
        <AppText variant="bodySmall" muted>
          Cargando…
        </AppText>
      </Screen>
    );
  }

  const currency = business.baseCurrency;
  const moneyOf = (cents: number) => formatMoney(money(cents, currency));

  const selectPeriod = (period: Exclude<Period, 'custom'>) => {
    setCustomOpen(false);
    setStatus(null);
    setError(null);
    setRange(presetRange(period));
  };

  const applyCustom = () => {
    const fromDate = parseDateInput(customFrom);
    const toDate = parseDateInput(customTo);
    if (!fromDate || !toDate) {
      setError('Usa fechas válidas con formato AAAA-MM-DD.');
      return;
    }
    if (fromDate.getTime() > toDate.getTime()) {
      setError('La fecha inicial no puede ser mayor que la final.');
      return;
    }
    setError(null);
    setStatus(null);
    setRange({
      period: 'custom',
      from: fromDate.toISOString(),
      to: addDays(toDate, 1).toISOString(),
      label: `${customFrom} – ${customTo}`,
    });
  };

  const exportReport = async (kind: 'csv' | 'pdf') => {
    setExporting(kind);
    setStatus(null);
    setError(null);
    try {
      const sales = await listSales(driver, {
        from: range.from,
        to: range.to,
        limit: 1000,
      });
      if (kind === 'csv') {
        await shareReportCsv(report, sales, products, business, range.label);
      } else {
        await shareReportPdf(report, sales, products, business, range.label);
      }
      setStatus('Reporte generado. Elige dónde guardarlo o compartirlo.');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setExporting(null);
    }
  };

  return (
    <Screen scroll>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: theme.spacing.md,
        }}
      >
        <View style={{ flex: 1 }}>
          <AppText variant="title">Reportes</AppText>
          <AppText variant="caption" muted>
            {range.label}
          </AppText>
        </View>
        <Button
          label="Historial"
          variant="secondary"
          size="md"
          icon="receipt-outline"
          onPress={() => router.push('/ventas')}
        />
      </View>

      <Card style={{ gap: theme.spacing.md }}>
        <AppText variant="subtitle">Periodo</AppText>
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
          <Chip label="Hoy" selected={range.period === 'today'} onPress={() => selectPeriod('today')} />
          <Chip
            label="Ayer"
            selected={range.period === 'yesterday'}
            onPress={() => selectPeriod('yesterday')}
          />
          <Chip
            label="7 días"
            selected={range.period === 'week'}
            onPress={() => selectPeriod('week')}
          />
          <Chip
            label="Este mes"
            selected={range.period === 'month'}
            onPress={() => selectPeriod('month')}
          />
          <Chip
            label="Personalizado"
            selected={customOpen || range.period === 'custom'}
            onPress={() => {
              setCustomOpen(true);
              setError(null);
            }}
          />
        </View>

        {customOpen ? (
          <>
            <View style={{ flexDirection: 'row', gap: theme.spacing.md }}>
              <View style={{ flex: 1 }}>
                <Field
                  label="Desde"
                  value={customFrom}
                  onChangeText={setCustomFrom}
                  placeholder="AAAA-MM-DD"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  label="Hasta"
                  value={customTo}
                  onChangeText={setCustomTo}
                  placeholder="AAAA-MM-DD"
                />
              </View>
            </View>
            <Button label="Aplicar fechas" variant="secondary" size="md" onPress={applyCustom} />
          </>
        ) : null}
      </Card>

      <Card style={{ gap: theme.spacing.sm }}>
        <AppText variant="label" muted>
          Total vendido
        </AppText>
        <AppText variant="display">{moneyOf(report.totalCents)}</AppText>
        <View style={{ flexDirection: 'row', gap: theme.spacing.lg, flexWrap: 'wrap' }}>
          <Metric label="Ventas" value={String(report.salesCount)} />
          <Metric label="Efectivo" value={moneyOf(report.cashCents)} />
          <Metric label="Devoluciones" value={moneyOf(report.returnsCents)} />
          <Metric label="Gastos" value={moneyOf(report.expensesCents)} />
          <Metric label="Neto" value={moneyOf(report.netCents)} />
        </View>
      </Card>

      <Card style={{ gap: theme.spacing.md }}>
        <AppText variant="subtitle">Exportar</AppText>
        <AppText variant="caption" muted>
          Incluye resumen, métodos de pago, productos y ventas del periodo.
        </AppText>
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
          <Button
            label="CSV"
            variant="secondary"
            size="md"
            icon="document-outline"
            style={{ flex: 1 }}
            onPress={() => void exportReport('csv')}
            loading={exporting === 'csv'}
            disabled={exporting !== null}
          />
          <Button
            label="PDF"
            variant="secondary"
            size="md"
            icon="document-text-outline"
            style={{ flex: 1 }}
            onPress={() => void exportReport('pdf')}
            loading={exporting === 'pdf'}
            disabled={exporting !== null}
          />
        </View>
        {status ? (
          <AppText variant="caption" color="success">
            {status}
          </AppText>
        ) : null}
        {error ? (
          <AppText variant="caption" color="danger">
            {error}
          </AppText>
        ) : null}
      </Card>

      <Card style={{ gap: theme.spacing.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <AppText variant="subtitle">Gastos</AppText>
          <AppText variant="subtitle">{moneyOf(report.expensesCents)}</AppText>
        </View>
        <AppText variant="caption" muted>
          Proveedores, servicios y otros gastos del periodo.
        </AppText>
        <Button
          label="Ver / añadir gastos"
          variant="secondary"
          size="md"
          icon="wallet-outline"
          onPress={() => router.push('/gastos')}
          fullWidth
        />
      </Card>

      <Card style={{ gap: theme.spacing.sm }}>
        <AppText variant="subtitle">Por método de pago</AppText>
        {report.byMethod.length === 0 ? (
          <AppText variant="caption" muted>
            Sin ventas en el periodo.
          </AppText>
        ) : (
          report.byMethod.map((method) => (
            <View
              key={method.method}
              style={{ flexDirection: 'row', justifyContent: 'space-between' }}
            >
              <AppText variant="bodySmall" muted>
                {METHOD_LABEL[method.method] ?? method.method}
              </AppText>
              <AppText variant="bodySmall" style={{ fontVariant: ['tabular-nums'] }}>
                {moneyOf(method.totalCents)}
              </AppText>
            </View>
          ))
        )}
      </Card>

      <Card style={{ gap: theme.spacing.sm }}>
        <AppText variant="subtitle">Por cobrar (fiado)</AppText>
        <AppText variant="caption" muted>
          Saldo actual de todas las cuentas, sin filtro de fecha. Toca una para abonar.
        </AppText>
        {items.length === 0 ? (
          <AppText variant="caption" muted>
            Nadie debe nada.
          </AppText>
        ) : (
          items.map((item) => (
            <Pressable
              key={item.customerId}
              accessibilityRole="button"
              accessibilityLabel={`Cobrar a ${item.name}`}
              onPress={() =>
                router.push({ pathname: '/cuenta', params: { id: item.customerId } })
              }
              style={({ pressed }) => ({
                flexDirection: 'row',
                justifyContent: 'space-between',
                gap: 8,
                paddingVertical: theme.spacing.sm,
                borderBottomWidth: 1,
                borderBottomColor: theme.colors.border,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <AppText variant="bodySmall" style={{ flex: 1 }} numberOfLines={1}>
                {item.name}
              </AppText>
              <AppText variant="bodySmall" color="warning" style={{ fontVariant: ['tabular-nums'] }}>
                {moneyOf(item.balanceCents)}
              </AppText>
            </Pressable>
          ))
        )}
      </Card>
    </Screen>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <AppText variant="caption" muted>
        {label}
      </AppText>
      <AppText variant="subtitle">{value}</AppText>
    </View>
  );
}
