/**
 * Caja (opcional): apertura, ventas en efectivo, devoluciones y diferencia.
 * Todos los importes en centavos de la moneda base.
 */

export interface CashTotals {
  opening: number;
  cashSales: number;
  cashRefunds: number;
}

export function expectedCash(totals: CashTotals): number {
  return totals.opening + totals.cashSales - totals.cashRefunds;
}

export function cashDifference(counted: number, expected: number): number {
  return counted - expected;
}

export function describeDifference(difference: number): 'sobrante' | 'faltante' | 'cuadrada' {
  if (difference > 0) {
    return 'sobrante';
  }
  if (difference < 0) {
    return 'faltante';
  }
  return 'cuadrada';
}
