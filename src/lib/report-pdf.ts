import type { Business } from '@/data/repositories/business';
import type { RangeReport, TopProduct } from '@/data/repositories/reports';
import type { SaleSummary } from '@/data/repositories/sales';
import { formatMoney, money } from '@/domain/money';
import { formatQuantity, unitLabel } from '@/lib/format-quantity';

const WIDTH = 595.28;
const HEIGHT = 841.89;
const MARGIN = 40;

const WIN_ANSI: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86,
  '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c,
  'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95,
  '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b,
  'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};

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

interface PdfLine {
  text?: string;
  left?: string;
  right?: string;
  size?: number;
  bold?: boolean;
  gap?: number;
  rule?: boolean;
  align?: 'left' | 'center' | 'right';
}

function toWinAnsi(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += ' ';
    } else if (code >= 0x20 && code <= 0x7e) {
      out += ch;
    } else if (code >= 0xa0 && code <= 0xff) {
      out += String.fromCharCode(code);
    } else {
      const mapped = WIN_ANSI[ch];
      out += mapped !== undefined ? String.fromCharCode(mapped) : '?';
    }
  }
  return out;
}

function pdfEscape(text: string): string {
  let out = '';
  for (const ch of toWinAnsi(text)) {
    out += ch === '(' || ch === ')' || ch === '\\' ? `\\${ch}` : ch;
  }
  return out;
}

function charWidth(ch: string): number {
  if (ch === ' ') return 0.28;
  if ('iljI.,:;!|\'`'.includes(ch)) return 0.28;
  if ('ftr()[]{}'.includes(ch)) return 0.38;
  if ('mwMW'.includes(ch)) return 0.86;
  if ('ABCDEFGHJKLMNOPQRSTUVWXYZ'.includes(ch)) return 0.68;
  if (/[0-9]/.test(ch)) return 0.56;
  return 0.52;
}

function textWidth(text: string, size: number): number {
  let width = 0;
  for (const ch of text) {
    width += charWidth(ch);
  }
  return width * size;
}

function lineHeight(line: PdfLine): number {
  if (line.rule) {
    return 10;
  }
  return (line.gap ?? 3) + (line.size ?? 9) * 1.35;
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

function columns(left: string, right: string, size = 9, bold = false): PdfLine {
  return { left, right, size, bold };
}

function push(lines: PdfLine[], text: string, size = 9, bold = false, gap = 3): void {
  lines.push({ text, size, bold, gap });
}

function buildLines(
  report: RangeReport,
  sales: SaleSummary[],
  products: TopProduct[],
  business: Business,
  rangeLabel: string,
): PdfLine[] {
  const moneyOf = (cents: number) => formatMoney(money(cents, business.baseCurrency));
  const lines: PdfLine[] = [];

  push(lines, 'Reporte de ventas', 18, true, 4);
  push(lines, business.name, 12, true, 2);
  push(lines, `Periodo: ${rangeLabel}`, 9, false, 2);
  push(lines, `Generado: ${formatDate(new Date().toISOString())}`, 8, false, 2);
  push(lines, `Moneda: ${business.baseCurrency}`, 8, false, 2);
  lines.push({ rule: true });

  push(lines, 'Resumen', 11, true, 6);
  lines.push(columns('Ventas', String(report.salesCount)));
  lines.push(columns('Total vendido', moneyOf(report.totalCents)));
  lines.push(columns('Fiado', moneyOf(report.creditCents)));
  lines.push(columns('Efectivo', moneyOf(report.cashCents)));
  lines.push(columns('Devoluciones', moneyOf(report.returnsCents)));
  lines.push(columns('Gastos', moneyOf(report.expensesCents)));
  lines.push(columns('Neto', moneyOf(report.netCents)));
  lines.push(
    columns(
      'Ticket promedio',
      moneyOf(report.salesCount > 0 ? Math.round(report.totalCents / report.salesCount) : 0),
    ),
  );

  lines.push({ rule: true });
  push(lines, 'Cobros por método', 11, true, 6);
  if (report.byMethod.length === 0) {
    push(lines, 'Sin cobros en el periodo.', 9, false, 2);
  } else {
    for (const method of report.byMethod) {
      lines.push(
        columns(METHOD_LABEL[method.method] ?? method.method, moneyOf(method.totalCents)),
      );
    }
  }

  lines.push({ rule: true });
  push(lines, 'Productos más vendidos', 11, true, 6);
  if (products.length === 0) {
    push(lines, 'Sin ventas en el periodo.', 9, false, 2);
  } else {
    for (const product of products) {
      lines.push(
        columns(
          product.name,
          `${formatQuantity(product.quantity, product.saleMode)} ${unitLabel(
            product.saleMode,
          )} · ${moneyOf(product.totalCents)}`,
          8.5,
        ),
      );
    }
  }

  lines.push({ rule: true });
  push(lines, 'Ventas del periodo', 11, true, 6);
  if (sales.length === 0) {
    push(lines, 'Sin ventas en el periodo.', 9, false, 2);
  } else {
    for (const sale of sales.slice(0, 40)) {
      lines.push(
        columns(
          `#${sale.number}  ${formatDate(sale.createdAt)}  ${sale.customerName ?? 'Mostrador'}`,
          `${STATUS_LABEL[sale.status] ?? sale.status}  ${moneyOf(sale.totalCents)}`,
          8,
        ),
      );
    }
    if (sales.length > 40) {
      push(lines, `Mostrando 40 de ${sales.length} ventas. El CSV incluye todas.`, 8, false, 6);
    }
  }

  lines.push({ rule: true });
  push(lines, 'Generado con Zafiro POS · datos locales del teléfono', 7.5, false, 8);
  return lines;
}

function paginate(lines: PdfLine[]): PdfLine[][] {
  const pages: PdfLine[][] = [];
  let current: PdfLine[] = [];
  let used = 0;
  const available = HEIGHT - MARGIN * 2;

  for (const line of lines) {
    const height = lineHeight(line);
    if (used + height > available && current.length > 0) {
      pages.push(current);
      current = [{ text: 'Reporte de ventas (continuación)', size: 10, bold: true, gap: 10 }];
      used = lineHeight(current[0]);
    }
    current.push(line);
    used += height;
  }
  if (current.length > 0) {
    pages.push(current);
  }
  return pages;
}

function pageStream(lines: PdfLine[]): string {
  const ops: string[] = [];
  let y = HEIGHT - MARGIN;

  for (const line of lines) {
    const size = line.size ?? 9;
    const font = line.bold ? 'F2' : 'F1';
    y -= lineHeight(line);

    if (line.rule) {
      ops.push(
        `0.6 w 0.72 0.72 0.72 RG ${MARGIN} ${y.toFixed(2)} m ${(WIDTH - MARGIN).toFixed(
          2,
        )} ${y.toFixed(2)} l S`,
      );
      continue;
    }

    if (line.left !== undefined && line.right !== undefined) {
      const rightX = WIDTH - MARGIN - textWidth(line.right, size);
      ops.push(
        `0 0 0 rg BT /${font} ${size} Tf 1 0 0 1 ${MARGIN} ${y.toFixed(2)} Tm (${pdfEscape(
          line.left,
        )}) Tj ET`,
      );
      ops.push(
        `0 0 0 rg BT /${font} ${size} Tf 1 0 0 1 ${rightX.toFixed(2)} ${y.toFixed(
          2,
        )} Tm (${pdfEscape(line.right)}) Tj ET`,
      );
      continue;
    }

    const text = line.text ?? '';
    let x = MARGIN;
    if (line.align === 'right') {
      x = WIDTH - MARGIN - textWidth(text, size);
    } else if (line.align === 'center') {
      x = (WIDTH - textWidth(text, size)) / 2;
    }
    ops.push(
      `0 0 0 rg BT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(
        2,
      )} Tm (${pdfEscape(text)}) Tj ET`,
    );
  }

  return ops.join('\n');
}

function toUnicodeCMap(): string {
  const specials: [number, string][] = [
    [0x80, '20AC'], [0x82, '201A'], [0x83, '0192'], [0x84, '201E'],
    [0x85, '2026'], [0x86, '2020'], [0x87, '2021'], [0x88, '02C6'],
    [0x89, '2030'], [0x8a, '0160'], [0x8b, '2039'], [0x8c, '0152'],
    [0x8e, '017D'], [0x91, '2018'], [0x92, '2019'], [0x93, '201C'],
    [0x94, '201D'], [0x95, '2022'], [0x96, '2013'], [0x97, '2014'],
    [0x98, '02DC'], [0x99, '2122'], [0x9a, '0161'], [0x9b, '203A'],
    [0x9c, '0153'], [0x9e, '017E'], [0x9f, '0178'],
  ];
  const hex = (value: number) => value.toString(16).toUpperCase().padStart(2, '0');
  return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CMapName /WinAnsi-UTF16 def
/CMapType 2 def
1 begincodespacerange
<00> <FF>
endcodespacerange
2 beginbfrange
<20> <7E> <0020>
<A0> <FF> <00A0>
endbfrange
${specials.length} beginbfchar
${specials.map(([code, unicode]) => `<${hex(code)}> <${unicode}>`).join('\n')}
endbfchar
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
}

function serialize(pages: PdfLine[][]): Uint8Array {
  const streams = pages.map(pageStream);
  const cmap = toUnicodeCMap();
  const objects: string[] = [];

  const kids = pages.map((_, index) => `${6 + index * 2} 0 R`).join(' ');
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objects.push(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 5 0 R >>',
  );
  objects.push(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding /ToUnicode 5 0 R >>',
  );
  objects.push(`<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`);

  streams.forEach((stream, index) => {
    const contentObject = 7 + index * 2;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH.toFixed(2)} ${HEIGHT.toFixed(
        2,
      )}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObject} 0 R >>`,
    );
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let index = 0; index < pdf.length; index += 1) {
    bytes[index] = pdf.charCodeAt(index) & 0xff;
  }
  return bytes;
}

export function buildReportPdf(
  report: RangeReport,
  sales: SaleSummary[],
  products: TopProduct[],
  business: Business,
  rangeLabel: string,
): Uint8Array {
  const lines = buildLines(report, sales, products, business, rangeLabel);
  return serialize(paginate(lines));
}

function stamp(): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}`;
}

export async function shareReportPdf(
  report: RangeReport,
  sales: SaleSummary[],
  products: TopProduct[],
  business: Business,
  rangeLabel: string,
): Promise<void> {
  const { File, Paths } = await import('expo-file-system');
  const Sharing = await import('expo-sharing');
  const bytes = buildReportPdf(report, sales, products, business, rangeLabel);
  const target = new File(Paths.cache, `reporte-ventas-${stamp()}.pdf`);
  if (target.exists) {
    target.delete();
  }
  target.create();
  await target.write(bytes);

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Compartir no está disponible en este dispositivo.');
  }
  await Sharing.shareAsync(target.uri, {
    mimeType: 'application/pdf',
    dialogTitle: 'Reporte de ventas',
    UTI: 'com.adobe.pdf',
  });
}
