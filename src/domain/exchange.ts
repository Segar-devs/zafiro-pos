import type { Currency } from './money';

/**
 * Conversiones entre bolívares y dólares.
 *
 * La tasa se guarda en la app como «unidades de la moneda secundaria por 1 de
 * la base»: si la base es Bs y la secundaria USD, la tasa es USD por bolívar
 * (≈ 0,001097); si la base es USD, es Bs por dólar (≈ 911,62).
 */

/** Cuántos dólares vale 1 bolívar según la tasa configurada. */
export function usdPerVes(rate: number | null, base: Currency): number | null {
  if (!rate || !Number.isFinite(rate) || rate <= 0) {
    return null;
  }
  return base === 'VES' ? rate : 1 / rate;
}

/** Cuántos bolívares vale 1 dólar según la tasa configurada. */
export function vesPerUsd(rate: number | null, base: Currency): number | null {
  const inverse = usdPerVes(rate, base);
  return inverse ? 1 / inverse : null;
}

/**
 * Convierte un importe a centavos de dólar.
 * Devuelve `null` si se pide convertir bolívares y no hay tasa.
 */
export function usdCentsFrom(
  amountCents: number,
  currency: Currency,
  rate: number | null,
  base: Currency,
): number | null {
  if (currency === 'USD') {
    return amountCents;
  }
  const factor = usdPerVes(rate, base);
  return factor === null ? null : Math.round(amountCents * factor);
}

/**
 * Convierte centavos de dólar a bolívares.
 * Devuelve `null` si no hay tasa.
 */
export function vesCentsFromUsd(
  usdCents: number,
  rate: number | null,
  base: Currency,
): number | null {
  const factor = vesPerUsd(rate, base);
  return factor === null ? null : Math.round(usdCents * factor);
}

/**
 * Convierte un importe a la moneda base del negocio.
 * Devuelve `null` si hace falta una tasa y no la hay.
 */
export function baseCentsFrom(
  amountCents: number,
  currency: Currency,
  rate: number | null,
  base: Currency,
): number | null {
  if (currency === base) {
    return amountCents;
  }
  return currency === 'USD'
    ? vesCentsFromUsd(amountCents, rate, base)
    : usdCentsFrom(amountCents, currency, rate, base);
}
