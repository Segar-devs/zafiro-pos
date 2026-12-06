import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import type { Business } from '@/data/repositories/business';
import type { SaleDetail } from '@/data/repositories/sales';

import { buildTicketPdf } from './ticket-pdf';

export async function saveTicketPdf(
  sale: SaleDetail,
  business: Business,
  customerName: string | null,
): Promise<string> {
  const bytes = buildTicketPdf(sale, business, customerName);
  const target = new File(Paths.cache, `ticket-${sale.number}.pdf`);
  if (target.exists) {
    target.delete();
  }
  target.create();
  await target.write(bytes);
  return target.uri;
}

export async function shareTicketPdf(
  sale: SaleDetail,
  business: Business,
  customerName: string | null,
): Promise<void> {
  const uri = await saveTicketPdf(sale, business, customerName);
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Compartir no está disponible en este dispositivo.');
  }
  await Sharing.shareAsync(uri, {
    mimeType: 'application/pdf',
    dialogTitle: `Ticket #${sale.number}`,
    UTI: 'com.adobe.pdf',
  });
}
