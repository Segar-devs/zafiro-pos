/**
 * Ticket PDF de 80 mm generado en el teléfono (sin WebView).
 *
 * Un solo page con altura dinámica según el contenido. Helvetica + WinAnsi y
 * mapa /ToUnicode para que los acentos se vean, se copien y se busquen.
 */
import type { Business } from '@/data/repositories/business';
import type { SaleDetail } from '@/data/repositories/sales';
import { formatMoney, money } from '@/domain/money';
import { formatQuantity, priceUnitSuffix, unitLabel } from '@/lib/format-quantity';

const WIDTH = 226.77; // 80 mm en puntos
const MARGIN = 12;
const CONTENT = WIDTH - MARGIN * 2;

const WIN_ANSI: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86,
  '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c,
  'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95,
  '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b,
  'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};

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

function wrap(text: string, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (let word of words) {
    while (word && textWidth(word, size) > maxWidth) {
      const cut = Math.max(1, Math.floor((word.length * maxWidth) / textWidth(word, size)));
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    if (!word) continue;
    const candidate = line ? `${line} ${word}` : word;
    if (textWidth(candidate, size) <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

interface TicketLine {
  text?: string;
  left?: string;
  right?: string;
  bold?: boolean;
  size?: number;
  align?: 'left' | 'right' | 'center';
  gap?: number;
  rule?: boolean;
}

const METHOD_LABEL: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  mobile: 'Pago móvil',
};

function buildLines(
  sale: SaleDetail,
  business: Business,
  customerName: string | null,
): TicketLine[] {
  const lines: TicketLine[] = [];
  const push = (
    text: string,
    options: Omit<TicketLine, 'text' | 'left' | 'right'> = {},
  ) => {
    const size = options.size ?? 8.5;
    if (options.align && options.align !== 'left') {
      lines.push({ text, ...options });
      return;
    }
    for (const part of wrap(text, size, CONTENT)) {
      lines.push({ text: part, ...options });
    }
  };
  const columns = (left: string, right: string, bold = false, size = 8.5) => {
    lines.push({ left, right, bold, size });
  };

  push(business.name, { bold: true, size: 13, align: 'center', gap: 6 });
  if (business.ticketHeader) {
    push(business.ticketHeader, { size: 7.5, align: 'center', gap: 2 });
  }
  push(`Ticket #${sale.number}`, { bold: true, size: 9, gap: 4 });
  push(`Fecha: ${sale.createdAt.slice(0, 16).replace('T', ' ')}`, { size: 8 });
  if (customerName) {
    push(`Cliente: ${customerName}`, { size: 8 });
  }
  lines.push({ rule: true, gap: 4 });

  for (const item of sale.items) {
    push(item.name, { size: 8.5, gap: 2 });
    columns(
      `${formatQuantity(item.quantity, item.saleMode)} ${unitLabel(
        item.saleMode,
      )} × ${formatMoney(money(item.unitPriceCents, sale.currency))}${priceUnitSuffix(
        item.saleMode,
      )}`,
      formatMoney(money(item.totalCents, sale.currency)),
      false,
      8,
    );
  }

  lines.push({ rule: true, gap: 4 });
  columns('Subtotal', formatMoney(money(sale.subtotalCents, sale.currency)));
  if (sale.taxCents > 0) {
    columns('IVA', formatMoney(money(sale.taxCents, sale.currency)));
  }
  columns('Total', formatMoney(money(sale.totalCents, sale.currency)), true, 11);

  const returnedCents = sale.returns.reduce(
    (sum, item) => sum + item.amountCents,
    0,
  );
  if (returnedCents > 0) {
    columns('Devuelto', formatMoney(money(returnedCents, sale.currency)));
    columns(
      'Neto',
      formatMoney(money(sale.totalCents - returnedCents, sale.currency)),
      true,
    );
  }

  if (sale.payments.length > 0) {
    lines.push({ rule: true, gap: 4 });
    for (const payment of sale.payments) {
      columns(
        METHOD_LABEL[payment.method] ?? payment.method,
        formatMoney(money(payment.amountCents, payment.currency)),
      );
    }
  }

  if (sale.creditCents > 0) {
    columns(
      'A crédito',
      formatMoney(money(sale.creditCents, sale.currency)),
      true,
    );
  }

  if (business.ticketFooter) {
    lines.push({ rule: true, gap: 4 });
    push(business.ticketFooter, { size: 7.5, align: 'center', gap: 2 });
  }

  return lines;
}

function lineHeight(line: TicketLine): number {
  if (line.rule) {
    return 8;
  }
  return (line.gap ?? 2) + (line.size ?? 8.5) * 1.35;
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

function serialize(lines: TicketLine[], height: number): Uint8Array {
  const ops: string[] = [];
  let y = height - MARGIN;

  for (const line of lines) {
    const size = line.size ?? 8.5;
    const font = line.bold ? 'F2' : 'F1';
    y -= lineHeight(line);

    if (line.rule) {
      ops.push(
        `0.6 w 0.7 0.7 0.7 RG ${MARGIN} ${y.toFixed(2)} m ${(WIDTH - MARGIN).toFixed(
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

  const stream = ops.join('\n');
  const font1 = 5;
  const font2 = 6;
  const cmapObj = 7;
  const cmap = toUnicodeCMap();

  const objects: string[] = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objects.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH.toFixed(2)} ${height.toFixed(
      2,
    )}] /Resources << /Font << /F1 ${font1} 0 R /F2 ${font2} 0 R >> >> /Contents 4 0 R >>`,
  );
  objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  objects.push(
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode ${cmapObj} 0 R >>`,
  );
  objects.push(
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding /ToUnicode ${cmapObj} 0 R >>`,
  );
  objects.push(`<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`);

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

export function buildTicketPdf(
  sale: SaleDetail,
  business: Business,
  customerName: string | null,
): Uint8Array {
  const lines = buildLines(sale, business, customerName);
  const height = Math.max(
    220,
    MARGIN * 2 + lines.reduce((sum, line) => sum + lineHeight(line), 0),
  );
  return serialize(lines, height);
}
