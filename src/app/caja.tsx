import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { AppText, Button, Card, Field, Screen } from '@/components/ui';
import { useDatabase } from '@/data/provider';
import {
  cashSessionReport,
  closeCashSession,
  getOpenCashSession,
  openCashSession,
  type CashSession,
  type CashSessionReport,
} from '@/data/repositories/cash';
import { describeDifference } from '@/domain/cash';
import { formatMoney, money, parseMoneyInput } from '@/domain/money';
import { useBusiness } from '@/features/settings/use-business';
import { useTheme } from '@/theme';

const METHOD_LABEL: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  mobile: 'Pago móvil',
};

export default function CashScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { driver, bump } = useDatabase();
  const { business } = useBusiness();
  const [session, setSession] = useState<CashSession | null>(null);
  const [report, setReport] = useState<CashSessionReport | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [opening, setOpening] = useState('');
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [finished, setFinished] = useState<CashSession | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const open = await getOpenCashSession(driver);
        const summary = open ? await cashSessionReport(driver, open) : null;
        if (mounted) {
          setSession(open);
          setReport(summary);
        }
      } catch (cause) {
        if (mounted) {
          setError((cause as Error).message);
        }
      } finally {
        if (mounted) {
          setLoaded(true);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [driver]);

  if (!business || !loaded) {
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

  const open = async () => {
    const parsed = parseMoneyInput(opening, currency);
    if (!parsed || parsed.amount < 0) {
      setError('Escribe un monto de apertura válido.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const created = await openCashSession(driver, parsed.amount);
      setSession(created);
      setReport(await cashSessionReport(driver, created));
      setOpening('');
      bump();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const close = async () => {
    const parsed = parseMoneyInput(counted, currency);
    if (!parsed || parsed.amount < 0) {
      setError('Escribe el efectivo contado.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const closed = await closeCashSession(
        driver,
        parsed.amount,
        notes.trim() || null,
      );
      setSession(null);
      setFinished(closed);
      setReport(await cashSessionReport(driver, closed));
      setCounted('');
      setNotes('');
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
          gap: theme.spacing.sm,
        }}
      >
        <View style={{ flex: 1 }}>
          <AppText variant="title">Caja</AppText>
          <AppText variant="caption" muted>
            Turno, arqueo y cierres
          </AppText>
        </View>
        <Button
          label="Historial"
          variant="secondary"
          size="md"
          onPress={() => router.push('/caja-historial')}
        />
        <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
      </View>

      {finished ? (
        <Card style={{ gap: theme.spacing.md }}>
          <AppText variant="subtitle">Caja cerrada</AppText>
          <Row label="Apertura" value={moneyOf(finished.openingCents)} />
          <Row label="Esperado" value={moneyOf(finished.expectedCents ?? 0)} />
          <Row label="Contado" value={moneyOf(finished.countedCents ?? 0)} />
          <Row
            label={differenceLabel(finished.differenceCents ?? 0)}
            value={moneyOf(Math.abs(finished.differenceCents ?? 0))}
            strong
          />
          {finished.closedAt ? (
            <AppText variant="caption" muted>
              Cerrada: {formatDateTime(finished.closedAt)}
            </AppText>
          ) : null}
          {finished.notes ? (
            <AppText variant="caption" muted>
              Notas: {finished.notes}
            </AppText>
          ) : null}
          {report ? <ShiftSummary report={report} moneyOf={moneyOf} /> : null}
          <Button
            label="Ver historial de cajas"
            variant="secondary"
            onPress={() => router.push('/caja-historial')}
            fullWidth
          />
          <Button label="Volver a la venta" onPress={() => router.back()} fullWidth />
        </Card>
      ) : session ? (
        <Card style={{ gap: theme.spacing.md }}>
          <AppText variant="subtitle">Caja abierta</AppText>
          <Row label="Apertura" value={moneyOf(session.openingCents)} />
          <Row label="Abierta" value={formatDateTime(session.openedAt)} />
          {report ? <ShiftSummary report={report} moneyOf={moneyOf} /> : null}
          <View style={{ height: 1, backgroundColor: theme.colors.border }} />
          <Field
            label={`Efectivo contado (${currency})`}
            value={counted}
            onChangeText={setCounted}
            keyboardType="decimal-pad"
            placeholder="0,00"
            hint="El esperado incluye la apertura y las ventas en efectivo del turno."
          />
          <Field
            label="Notas del cierre (opcional)"
            value={notes}
            onChangeText={setNotes}
            placeholder="Novedades, faltante, observaciones…"
            multiline
          />
          <Button label="Cerrar caja" onPress={close} loading={saving} fullWidth />
        </Card>
      ) : (
        <Card style={{ gap: theme.spacing.md }}>
          <AppText variant="subtitle">Abrir caja</AppText>
          <AppText variant="caption" muted>
            La caja es opcional. Si la usas, registra el monto inicial del día y
            consulta el resumen del turno antes de cerrar.
          </AppText>
          <Field
            label={`Monto inicial (${currency})`}
            value={opening}
            onChangeText={setOpening}
            keyboardType="decimal-pad"
            placeholder="0,00"
          />
          <Button label="Abrir caja" onPress={open} loading={saving} fullWidth />
          <AppText variant="caption" muted>
            Puedes revisar los cierres anteriores desde <AppText variant="caption">Historial</AppText>.
          </AppText>
        </Card>
      )}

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

function ShiftSummary({
  report,
  moneyOf,
}: {
  report: CashSessionReport;
  moneyOf: (cents: number) => string;
}) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <View style={{ height: 1, backgroundColor: theme.colors.border }} />
      <AppText variant="label">Resumen del turno</AppText>
      <Row label="Ventas" value={String(report.salesCount)} />
      <Row label="Total vendido" value={moneyOf(report.totalCents)} />
      <Row label="IVA" value={moneyOf(report.taxCents)} />
      {report.creditCents > 0 ? (
        <Row label="Fiado" value={moneyOf(report.creditCents)} />
      ) : null}
      <AppText variant="caption" muted>
        Cobros por método
      </AppText>
      {report.byMethod.length === 0 ? (
        <AppText variant="caption" muted>
          Sin cobros todavía.
        </AppText>
      ) : (
        report.byMethod.map((method) => (
          <Row
            key={method.method}
            label={METHOD_LABEL[method.method] ?? method.method}
            value={moneyOf(method.totalCents)}
          />
        ))
      )}
      <View style={{ height: 1, backgroundColor: theme.colors.border }} />
      <Row label="Efectivo del turno" value={moneyOf(report.cashCents)} />
      {report.refundsCents > 0 ? (
        <Row label="Devoluciones en efectivo" value={moneyOf(report.refundsCents)} />
      ) : null}
      <Row label="Esperado en caja" value={moneyOf(report.expectedCents)} strong />
    </View>
  );
}

function differenceLabel(difference: number): string {
  const kind = describeDifference(difference);
  if (kind === 'sobrante') {
    return 'Sobrante';
  }
  if (kind === 'faltante') {
    return 'Faltante';
  }
  return 'Diferencia';
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso.slice(0, 16).replace('T', ' ');
  }
  return date.toLocaleString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function Row({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
      <AppText variant={strong ? 'label' : 'bodySmall'} muted={!strong}>
        {label}
      </AppText>
      <AppText
        variant={strong ? 'subtitle' : 'bodySmall'}
        style={{ fontVariant: ['tabular-nums'] }}
      >
        {value}
      </AppText>
    </View>
  );
}
