/**
 * Stock: el disponible se mueve con deltas auditables.
 *
 * Las ventas restan, las devoluciones/anulaciones suman, las compras y ajustes
 * suman o restan. `allowNegative` permite vender sin stock (configurable).
 */

export type StockMovementType =
  | 'initial'
  | 'purchase'
  | 'sale'
  | 'return'
  | 'adjustment'
  | 'void';

export const STOCK_DELTA: Record<StockMovementType, 1 | -1> = {
  initial: 1,
  purchase: 1,
  sale: -1,
  return: 1,
  adjustment: 1,
  void: 1,
};

export function applyStock(
  current: number,
  type: StockMovementType,
  quantity: number,
  allowNegative = false,
): number {
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new Error('Cantidad de stock inválida');
  }
  const next = current + STOCK_DELTA[type] * quantity;
  if (!allowNegative && next < 0) {
    throw new Error('Stock insuficiente');
  }
  return next;
}

/** Ajuste manual con delta firmado (positivo suma, negativo resta). */
export function applyAdjustment(
  current: number,
  delta: number,
  allowNegative = false,
): number {
  if (!Number.isFinite(delta)) {
    throw new Error('Ajuste de stock inválido');
  }
  const next = current + delta;
  if (!allowNegative && next < 0) {
    throw new Error('Stock insuficiente');
  }
  return next;
}

export function canSell(stock: number, quantity: number, allowNegative = false): boolean {
  return allowNegative || stock >= quantity;
}

export function isLowStock(stock: number, minimum: number): boolean {
  return stock <= minimum;
}
