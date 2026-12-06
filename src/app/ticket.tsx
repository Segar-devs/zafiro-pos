import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { AppText, Button, Card, FadeIn, Screen } from '@/components/ui';
import { useDatabase } from '@/data/provider';
import { getBusiness, type Business } from '@/data/repositories/business';
import { getSale, voidSale, type SaleDetail } from '@/data/repositories/sales';
import { formatMoney, money } from '@/domain/money';
import {
  buildTicket,
  connectPrinter,
  getSavedPrinter,
  printEscPos,
} from '@/lib/printer';
import { formatQuantity, priceUnitSuffix, unitLabel } from '@/lib/format-quantity';
import { shareTicketPdf } from '@/lib/ticket-file';
import { useTheme } from '@/theme';

const METHOD_LABEL: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  mobile: 'Pago móvil',
};

function formatTicketDate(iso: string): string {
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

export default function TicketScreen() {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const { driver, version, bump } = useDatabase();
  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        if (!params.id) {
          setError('Ticket no encontrado');
          return;
        }
        const [foundSale, foundBusiness] = await Promise.all([
          getSale(driver, params.id),
          getBusiness(driver),
        ]);
        if (mounted) {
          setSale(foundSale);
          setBusiness(foundBusiness);
          if (!foundSale) {
            setError('Ticket no encontrado');
          }
        }
      } catch (cause) {
        if (mounted) {
          setError((cause as Error).message);
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [driver, params.id, version]);

  if (loading || !business) {
    return (
      <Screen>
        <AppText variant="bodySmall" muted>
          Cargando ticket…
        </AppText>
      </Screen>
    );
  }

  if (!sale) {
    return (
      <Screen>
        <AppText variant="title">Ticket</AppText>
        <Card>
          <AppText variant="bodySmall" color="danger">
            {error ?? 'No se encontró la venta.'}
          </AppText>
        </Card>
        <Button label="Volver" variant="secondary" onPress={() => router.back()} fullWidth />
      </Screen>
    );
  }

  const currency = sale.currency;
  const moneyOf = (cents: number) => formatMoney(money(cents, currency));
  const returnedCents = sale.returns.reduce(
    (sum, item) => sum + item.amountCents,
    0,
  );
  const hasRemaining = sale.items.some(
    (item) => item.quantity - item.returnedQuantity > 0,
  );

  const share = async () => {
    setSharing(true);
    setError(null);
    setStatus(null);
    try {
      await shareTicketPdf(sale, business, sale.customerName);
      setStatus('PDF generado. Elige dónde guardarlo o compartirlo.');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSharing(false);
    }
  };

  const print = async () => {
    setPrinting(true);
    setError(null);
    setStatus(null);
    try {
      const saved = await getSavedPrinter();
      if (!saved) {
        throw new Error('Configura la impresora en Ajustes → Impresora.');
      }
      await connectPrinter(saved.address);
      await printEscPos(
        buildTicket({
          business: business.name,
          number: sale.number,
          date: new Date(sale.createdAt).toLocaleString('es-VE'),
          customer: sale.customerName,
          items: sale.items.map((item) => ({
            name: item.name,
            quantity: item.quantity,
            totalLabel: moneyOf(item.totalCents),
          })),
          subtotal: moneyOf(sale.subtotalCents),
          tax: moneyOf(sale.taxCents),
          total: moneyOf(sale.totalCents),
          footer: business.ticketFooter,
        }),
      );
      setStatus('Ticket enviado a la impresora.');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setPrinting(false);
    }
  };

  const doVoid = async () => {
    const saleId = sale.id;
    setVoiding(true);
    setError(null);
    setStatus(null);
    try {
      await voidSale(driver, saleId);
      const updated = await getSale(driver, saleId);
      setSale(updated);
      bump();
      setStatus('Venta anulada. Se repuso el stock y se revirtió el saldo.');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setVoiding(false);
    }
  };

  const confirmVoid = () => {
    Alert.alert(
      `Anular ticket #${sale.number}`,
      'Se repondrá el stock vendido y se revertirá el fiado o el saldo del cliente. La venta quedará marcada como anulada y no contará en los reportes.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Anular venta', style: 'destructive', onPress: () => void doVoid() },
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
        <AppText variant="title">Ticket</AppText>
        <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
      </View>

      <FadeIn>
      <Card style={{ gap: theme.spacing.sm }}>
        <AppText variant="subtitle" center>
          {business.name}
        </AppText>
        {business.ticketHeader ? (
          <AppText variant="caption" muted center>
            {business.ticketHeader}
          </AppText>
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <AppText variant="caption" muted>
            Ticket #{sale.number}
          </AppText>
          <AppText variant="caption" muted>
            {formatTicketDate(sale.createdAt)}
          </AppText>
        </View>
        {sale.customerName ? (
          <AppText variant="caption" muted>
            Cliente: {sale.customerName}
          </AppText>
        ) : null}
        {sale.status === 'voided' ? (
          <AppText variant="label" color="danger" center>
            ANULADA
          </AppText>
        ) : null}

        <View style={{ height: 1, backgroundColor: theme.colors.border }} />

        {sale.items.map((item, index) => (
          <View
            key={`${item.productId}-${index}`}
            style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}
          >
            <View style={{ flex: 1 }}>
              <AppText variant="bodySmall" numberOfLines={2}>
                {item.name}
              </AppText>
              <AppText variant="caption" muted>
                {formatQuantity(item.quantity, item.saleMode)}{' '}
                {unitLabel(item.saleMode)} × {moneyOf(item.unitPriceCents)}
                {priceUnitSuffix(item.saleMode)}
              </AppText>
              {item.returnedQuantity > 0 ? (
                <AppText variant="caption" color="danger">
                  Devuelto: {formatQuantity(item.returnedQuantity, item.saleMode)}{' '}
                  {unitLabel(item.saleMode)}
                </AppText>
              ) : null}
            </View>
            <AppText variant="bodySmall" style={{ fontVariant: ['tabular-nums'] }}>
              {moneyOf(item.totalCents)}
            </AppText>
          </View>
        ))}

        <View style={{ height: 1, backgroundColor: theme.colors.border }} />

        <Row label="Subtotal" value={moneyOf(sale.subtotalCents)} />
        {sale.taxCents > 0 ? (
          <Row label="IVA" value={moneyOf(sale.taxCents)} />
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <AppText variant="subtitle">Total</AppText>
          <AppText variant="subtitle" style={{ fontVariant: ['tabular-nums'] }}>
            {moneyOf(sale.totalCents)}
          </AppText>
        </View>
        {returnedCents > 0 ? (
          <>
            <Row label="Devuelto" value={moneyOf(returnedCents)} />
            <Row label="Neto" value={moneyOf(sale.totalCents - returnedCents)} />
          </>
        ) : null}

        {sale.payments.length > 0 ? (
          <>
            <View style={{ height: 1, backgroundColor: theme.colors.border }} />
            {sale.payments.map((payment, index) => (
              <Row
                key={`${payment.method}-${index}`}
                label={METHOD_LABEL[payment.method] ?? payment.method}
                value={formatMoney(money(payment.amountCents, payment.currency))}
              />
            ))}
          </>
        ) : null}

        {sale.creditCents > 0 ? (
          <Row label="A crédito" value={moneyOf(sale.creditCents)} />
        ) : null}

        {business.ticketFooter ? (
          <AppText variant="caption" muted center>
            {business.ticketFooter}
          </AppText>
        ) : null}
      </Card>
      </FadeIn>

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

      {status ? (
        <Card
          style={{
            backgroundColor: theme.colors.successSoft,
            borderColor: theme.colors.successSoft,
          }}
        >
          <AppText variant="caption" color="success">
            {status}
          </AppText>
        </Card>
      ) : null}

      <Button
        label="Guardar / compartir PDF"
        icon="document-text-outline"
        onPress={share}
        loading={sharing}
        fullWidth
      />
      <Button
        label="Imprimir ticket"
        variant="secondary"
        icon="print-outline"
        onPress={() => void print()}
        loading={printing}
        fullWidth
      />
      {sale.status !== 'voided' && hasRemaining ? (
        <Button
          label="Devolver productos"
          variant="secondary"
          icon="return-down-back-outline"
          onPress={() =>
            router.push({ pathname: '/devolucion', params: { id: sale.id } })
          }
          fullWidth
        />
      ) : null}
      {sale.status !== 'voided' ? (
        <Button
          label="Anular venta"
          variant="danger"
          icon="close-circle-outline"
          onPress={confirmVoid}
          loading={voiding}
          fullWidth
        />
      ) : null}
      <Button
        label="Nueva venta"
        variant="secondary"
        icon="add"
        onPress={() => router.back()}
        fullWidth
      />
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <AppText variant="bodySmall" muted>
        {label}
      </AppText>
      <AppText variant="bodySmall" style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </AppText>
    </View>
  );
}
