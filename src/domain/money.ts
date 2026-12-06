/**
 * Dinero en la unidad mínima (centavos). Nada de `float` para importes.
 *
 * Un `Money` siempre lleva su moneda. Sumar monedas distintas es un error.
 */

export type Currency = 'USD' | 'VES';

export interface Money {
  /** Importe en centavos (entero). 12,34 USD = 1234. */
  amount: number;
  currency: Currency;
}

export type CurrencyMode = 'USD' | 'VES' | 'MIXED';

export interface CurrencyConfig {
  mode: CurrencyMode;
  base: Currency;
  secondary: Currency | null;
  /** Cuántas unidades de `secondary` equivalen a 1 de `base`. */
  rate: number | null;
}

export function money(amount: number, currency: Currency): Money {
  if (!Number.isInteger(amount)) {
    throw new Error('Money.amount debe ser un entero (centavos)');
  }
  return { amount, currency };
}

export function zero(currency: Currency): Money {
  return { amount: 0, currency };
}

function assertSame(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new Error(`No se pueden operar monedas distintas: ${a.currency} y ${b.currency}`);
  }
}

export function addMoney(a: Money, b: Money): Money {
  assertSame(a, b);
  return { amount: a.amount + b.amount, currency: a.currency };
}

export function subMoney(a: Money, b: Money): Money {
  assertSame(a, b);
  return { amount: a.amount - b.amount, currency: a.currency };
}

export function negateMoney(a: Money): Money {
  return { ...a, amount: -a.amount };
}

/** Multiplica por una cantidad (admite decimales, p. ej. 1,5 kg). */
export function scaleMoney(a: Money, factor: number): Money {
  return { amount: Math.round(a.amount * factor), currency: a.currency };
}

export function sumMoney(items: Money[], currency: Currency): Money {
  return items.reduce((acc, item) => addMoney(acc, item), zero(currency));
}

export function isZero(a: Money): boolean {
  return a.amount === 0;
}

export function isNegative(a: Money): boolean {
  return a.amount < 0;
}

/** Convierte a la moneda base usando la tasa (secundaria por base). */
export function toBase(amount: Money, config: CurrencyConfig): Money {
  if (amount.currency === config.base) {
    return amount;
  }
  if (!config.secondary || amount.currency !== config.secondary || !config.rate) {
    throw new Error('No se puede convertir a la moneda base');
  }
  return { amount: Math.round(amount.amount / config.rate), currency: config.base };
}

/** Convierte de la moneda base a la secundaria. */
export function toSecondary(amount: Money, config: CurrencyConfig): Money {
  if (!config.secondary || !config.rate) {
    throw new Error('No hay moneda secundaria configurada');
  }
  if (amount.currency === config.secondary) {
    return amount;
  }
  if (amount.currency !== config.base) {
    throw new Error('Moneda no soportada');
  }
  return { amount: Math.round(amount.amount * config.rate), currency: config.secondary };
}

const CURRENCY_SYMBOL: Record<Currency, string> = {
  USD: '$',
  VES: 'Bs',
};

export function formatMoney(amount: Money, locale = 'es-VE'): string {
  const value = amount.amount / 100;
  try {
    const number = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
    return `${CURRENCY_SYMBOL[amount.currency]} ${number}`;
  } catch {
    return `${CURRENCY_SYMBOL[amount.currency]} ${value.toFixed(2)}`;
  }
}

/** Texto legible para una tasa: «1 USD = 911,62 Bs». */
export function formatRate(rate: number, from: Currency, to: Currency): string {
  const digits = rate >= 1 ? 2 : 6;
  try {
    const value = new Intl.NumberFormat('es-VE', {
      minimumFractionDigits: 0,
      maximumFractionDigits: digits,
    }).format(rate);
    return `1 ${from} = ${value} ${to}`;
  } catch {
    return `1 ${from} = ${rate.toFixed(digits)} ${to}`;
  }
}

/**
 * Muestra la tasa en su dirección natural: Bs por USD/EUR.
 * `rate` está guardada como «secundaria por base»; si la base es Bs, se invierte.
 */
export function formatOfficialRate(
  rate: number,
  base: Currency,
  source: 'manual' | 'bcv' | 'euro',
): string {
  if (!Number.isFinite(rate) || rate <= 0) {
    return 'Tasa no configurada';
  }
  const value = base === 'VES' ? 1 / rate : rate;
  const unit = source === 'euro' ? 'EUR' : 'USD';
  const label = source === 'euro' ? 'Euro' : source === 'bcv' ? 'BCV' : 'Tasa';
  const digits = value >= 1 ? 2 : 6;
  try {
    const formatted = new Intl.NumberFormat('es-VE', {
      minimumFractionDigits: 0,
      maximumFractionDigits: digits,
    }).format(value);
    return `${label}: 1 ${unit} = ${formatted} Bs`;
  } catch {
    return `${label}: 1 ${unit} = ${value.toFixed(digits)} Bs`;
  }
}

/** Convierte un texto tipo «12,34» a centavos. Devuelve null si no es válido. */
export function parseMoneyInput(value: string, currency: Currency): Money | null {
  const clean = value.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) {
    return null;
  }
  return { amount: Math.round(Number(clean) * 100), currency };
}
