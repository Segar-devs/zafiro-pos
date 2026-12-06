import type { Currency, CurrencyConfig, CurrencyMode } from '@/domain/money';

import { recordAudit } from '@/data/audit';

import type { SqliteDriver } from '../driver';
import { nowIso } from '../ids';

export interface Business {
  id: 1;
  name: string;
  currencyMode: CurrencyMode;
  baseCurrency: Currency;
  secondaryCurrency: Currency | null;
  exchangeRate: number | null;
  rateSource: 'manual' | 'bcv' | 'euro';
  rateUpdatedAt: string | null;
  taxRate: number;
  pricesIncludeTax: boolean;
  allowNegativeStock: boolean;
  cashEnabled: boolean;
  ticketHeader: string | null;
  ticketFooter: string | null;
}

interface BusinessRow {
  id: number;
  name: string;
  currency_mode: string;
  base_currency: string;
  secondary_currency: string | null;
  exchange_rate: number | null;
  rate_source: string;
  rate_updated_at: string | null;
  tax_rate: number;
  prices_include_tax: number;
  allow_negative_stock: number;
  cash_enabled: number;
  ticket_header: string | null;
  ticket_footer: string | null;
}

function toBusiness(row: BusinessRow): Business {
  return {
    id: 1,
    name: row.name,
    currencyMode: row.currency_mode as CurrencyMode,
    baseCurrency: row.base_currency as Currency,
    secondaryCurrency: (row.secondary_currency as Currency | null) ?? null,
    exchangeRate: row.exchange_rate,
    rateSource:
      row.rate_source === 'bcv' || row.rate_source === 'euro'
        ? row.rate_source
        : 'manual',
    rateUpdatedAt: row.rate_updated_at,
    taxRate: row.tax_rate,
    pricesIncludeTax: row.prices_include_tax === 1,
    allowNegativeStock: row.allow_negative_stock === 1,
    cashEnabled: row.cash_enabled === 1,
    ticketHeader: row.ticket_header,
    ticketFooter: row.ticket_footer,
  };
}

export async function getBusiness(driver: SqliteDriver): Promise<Business> {
  const row = await driver.get<BusinessRow>('SELECT * FROM business WHERE id = 1');
  if (!row) {
    throw new Error('No hay configuración de negocio');
  }
  return toBusiness(row);
}

export interface BusinessPatch {
  name?: string;
  currencyMode?: CurrencyMode;
  baseCurrency?: Currency;
  secondaryCurrency?: Currency | null;
  exchangeRate?: number | null;
  rateSource?: 'manual' | 'bcv' | 'euro';
  rateUpdatedAt?: string | null;
  taxRate?: number;
  pricesIncludeTax?: boolean;
  allowNegativeStock?: boolean;
  cashEnabled?: boolean;
  ticketHeader?: string | null;
  ticketFooter?: string | null;
}

export async function saveBusiness(
  driver: SqliteDriver,
  patch: BusinessPatch,
): Promise<Business> {
  const current = await getBusiness(driver);
  const next: Business = { ...current, ...patch };

  if (next.currencyMode !== 'MIXED') {
    next.baseCurrency = next.currencyMode === 'VES' ? 'VES' : 'USD';
    next.secondaryCurrency = null;
    // Se conserva la última tasa como referencia para futuras conversiones.
  }

  await driver.run(
    `UPDATE business SET
       name = ?, currency_mode = ?, base_currency = ?, secondary_currency = ?,
       exchange_rate = ?, rate_source = ?, rate_updated_at = ?, tax_rate = ?,
       prices_include_tax = ?, allow_negative_stock = ?, cash_enabled = ?,
       ticket_header = ?, ticket_footer = ?, updated_at = ?
     WHERE id = 1`,
    [
      next.name,
      next.currencyMode,
      next.baseCurrency,
      next.secondaryCurrency,
      next.exchangeRate,
      next.rateSource,
      next.rateUpdatedAt,
      next.taxRate,
      next.pricesIncludeTax ? 1 : 0,
      next.allowNegativeStock ? 1 : 0,
      next.cashEnabled ? 1 : 0,
      next.ticketHeader,
      next.ticketFooter,
      nowIso(),
    ],
  );

  const changed = Object.keys(patch).filter(
    (key) => key !== 'exchangeRate' && key !== 'rateUpdatedAt',
  );
  if (changed.length > 0 || patch.rateSource === 'manual') {
    await recordAudit(driver, {
      action: 'Ajustes actualizados',
      entity: 'negocio',
      detail: changed.length > 0 ? changed.join(', ') : 'tasa manual',
    });
  }

  return next;
}

export function currencyConfigOf(business: Business): CurrencyConfig {
  if (business.currencyMode === 'MIXED') {
    return {
      mode: 'MIXED',
      base: business.baseCurrency,
      secondary: business.secondaryCurrency,
      rate: business.exchangeRate,
    };
  }
  const base: Currency = business.currencyMode === 'VES' ? 'VES' : 'USD';
  return { mode: business.currencyMode, base, secondary: null, rate: null };
}
