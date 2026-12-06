/**
 * Caso de uso: registrar una venta.
 *
 * Lee la configuración del negocio (moneda base, tasa, IVA, stock negativo),
 * convierte los pagos a la moneda base y delega en el repositorio transaccional.
 */
import type { Currency } from '@/domain/money';
import { toBase } from '@/domain/money';
import type { Payment, SaleLineInput } from '@/domain/sale';

import type { SqliteDriver } from '@/data/driver';
import { currencyConfigOf, getBusiness } from '@/data/repositories/business';
import { createSale, type CreatedSale } from '@/data/repositories/sales';

export interface RegisterSaleInput {
  lines: SaleLineInput[];
  /** Pagos tal como los entrega el cliente: pueden estar en base o secundaria. */
  payments: Payment[];
  customerId?: string | null;
  /** Moneda de la venta; por defecto, la base del negocio. */
  currency?: Currency;
  /** Snapshot de la venta; por defecto, el del negocio. */
  taxRate?: number;
  pricesIncludeTax?: boolean;
}

export async function registerSale(
  driver: SqliteDriver,
  input: RegisterSaleInput,
): Promise<CreatedSale> {
  const business = await getBusiness(driver);
  const config = currencyConfigOf(business);
  const currency = input.currency ?? config.base;

  if (currency !== config.base) {
    throw new Error('Las ventas se contabilizan en la moneda base del negocio');
  }

  const payments = input.payments.map((payment) => {
    if (payment.amount.currency === currency) {
      return payment;
    }
    return { ...payment, amount: toBase(payment.amount, config) };
  });

  return createSale(driver, {
    lines: input.lines,
    payments,
    currency,
    customerId: input.customerId ?? null,
    exchangeRate: config.rate,
    taxRate: input.taxRate ?? business.taxRate,
    pricesIncludeTax: input.pricesIncludeTax ?? business.pricesIncludeTax,
    allowNegativeStock: business.allowNegativeStock,
  });
}
