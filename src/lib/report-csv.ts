import type { Business } from '@/data/repositories/business';
import type { RangeReport, TopProduct } from '@/data/repositories/reports';
import type { SaleSummary } from '@/data/repositories/sales';
import { formatQuantity, unitLabel } from '@/lib/format-quantity';

const METHOD_LABEL: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  mobile: 'Pago móvil',
};

const STATUS_LABEL: Record<string, string> = {
  paid: 'Pagada',
  partial: 'Con saldo',
  credit: 'Fiada',
  voided: 'Anulada',
};

function amount(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function csvCell(value: string): string {
  if (/[;"\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function csvRow(cells: (string | number)[]): string {
  return cells.map((cell) => csvCell(String(cell))).join(';');
}

function formatDate(iso: string): string {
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

export function buildReportCsv(
  report: RangeReport,
  sales: SaleSummary[],
  products: TopProduct[],
  business: Business,
  rangeLabel: string,
): string {
  const rows: string[] = [];
  rows.push(csvRow(['Reporte de ventas']));
  rows.push(csvRow(['Negocio', business.name]));
  rows.push(csvRow(['Periodo', rangeLabel]));
  rows.push(csvRow(['Generado', formatDate(new Date().toISOString())]));
  rows.push(csvRow(['Moneda', business.baseCurrency]));
  rows.push('');

  rows.push(csvRow(['Resumen']));
  rows.push(csvRow(['Ventas', report.salesCount]));
  rows.push(csvRow(['Total vendido', amount(report.totalCents)]));
  rows.push(csvRow(['Fiado', amount(report.creditCents)]));
  rows.push(csvRow(['Efectivo', amount(report.cashCents)]));
  rows.push(csvRow(['Devoluciones', amount(report.returnsCents)]));
  rows.push(csvRow(['Gastos', amount(report.expensesCents)]));
  rows.push(csvRow(['Neto', amount(report.netCents)]));
  rows.push(
    csvRow([
      'Ticket promedio',
      amount(report.salesCount > 0 ? Math.round(report.totalCents / report.salesCount) : 0),
    ]),
  );
  rows.push('');

  rows.push(csvRow(['Cobros por método']));
  rows.push(csvRow(['Método', 'Total']));
  if (report.byMethod.length === 0) {
    rows.push(csvRow(['Sin cobros', '0,00']));
  } else {
    for (const method of report.byMethod) {
      rows.push(
        csvRow([METHOD_LABEL[method.method] ?? method.method, amount(method.totalCents)]),
      );
    }
  }
  rows.push('');

  rows.push(csvRow(['Productos más vendidos']));
  rows.push(csvRow(['Producto', 'Cantidad', 'Unidad', 'Total']));
  if (products.length === 0) {
    rows.push(csvRow(['Sin ventas', '0', '', '0,00']));
  } else {
    for (const product of products) {
      rows.push(
        csvRow([
          product.name,
          formatQuantity(product.quantity, product.saleMode),
          unitLabel(product.saleMode),
          amount(product.totalCents),
        ]),
      );
    }
  }
  rows.push('');

  rows.push(csvRow(['Ventas del periodo']));
  rows.push(csvRow(['Ticket', 'Fecha', 'Cliente', 'Estado', 'Total']));
  if (sales.length === 0) {
    rows.push(csvRow(['Sin ventas', '', '', '', '0,00']));
  } else {
    for (const sale of sales) {
      rows.push(
        csvRow([
          sale.number,
          formatDate(sale.createdAt),
          sale.customerName ?? 'Mostrador',
          STATUS_LABEL[sale.status] ?? sale.status,
          amount(sale.totalCents),
        ]),
      );
    }
  }

  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

function stamp(): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}`;
}

export async function shareReportCsv(
  report: RangeReport,
  sales: SaleSummary[],
  products: TopProduct[],
  business: Business,
  rangeLabel: string,
): Promise<void> {
  const csv = buildReportCsv(report, sales, products, business, rangeLabel);
  const { File, Paths } = await import('expo-file-system');
  const Sharing = await import('expo-sharing');
  const target = new File(Paths.cache, `reporte-ventas-${stamp()}.csv`);
  if (target.exists) {
    target.delete();
  }
  target.create();
  await target.write(csv);

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Compartir no está disponible en este dispositivo.');
  }
  await Sharing.shareAsync(target.uri, {
    mimeType: 'text/csv',
    dialogTitle: 'Reporte de ventas',
    UTI: 'public.comma-separated-values-text',
  });
}
