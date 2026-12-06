import type { SaleMode } from '@/domain/sale';

/** Cantidad legible: «0,75» para kilos; «2» para piezas. */
export function formatQuantity(quantity: number, mode: SaleMode): string {
  if (mode === 'weight') {
    return quantity.toFixed(3).replace(/\.?0+$/, '').replace('.', ',');
  }
  return Number.isInteger(quantity)
    ? String(quantity)
    : quantity.toFixed(2).replace('.', ',');
}

export function unitLabel(mode: SaleMode): string {
  return mode === 'weight' ? 'kg' : 'und';
}

export function priceUnitSuffix(mode: SaleMode): string {
  return mode === 'weight' ? '/ kg' : '';
}
