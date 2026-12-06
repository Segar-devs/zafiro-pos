/**
 * Cálculo de impuesto (IVA) por línea.
 *
 * El IVA puede estar incluido en el precio o sumarse aparte. La tasa y el modo
 * se congelan en la venta: un cambio futuro no altera tickets anteriores.
 */

export interface TaxConfig {
  /** Tasa como fracción: 0,16 = 16 %. */
  rate: number;
  pricesIncludeTax: boolean;
}

export interface LineTax {
  subtotal: number;
  tax: number;
  total: number;
}

export function computeLineTax(
  unitPriceCents: number,
  quantity: number,
  config: TaxConfig,
): LineTax {
  if (!Number.isFinite(config.rate) || config.rate < 0) {
    throw new Error('Tasa de impuesto inválida');
  }
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('Cantidad inválida');
  }

  const gross = Math.round(unitPriceCents * quantity);

  if (config.pricesIncludeTax) {
    const subtotal = Math.round(gross / (1 + config.rate));
    return { subtotal, tax: gross - subtotal, total: gross };
  }

  const tax = Math.round(gross * config.rate);
  return { subtotal: gross, tax, total: gross + tax };
}
