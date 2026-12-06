/**
 * Cuenta corriente del cliente (fiado).
 *
 * `charge` = deuda que genera una venta a crédito.
 * `payment` = abono del cliente.
 * Saldo = cargos - abonos.
 */

export type LedgerEntryType = 'charge' | 'payment';

export interface LedgerEntry {
  type: LedgerEntryType;
  /** Importe en centavos de la moneda base. */
  amount: number;
}

export function ledgerBalance(entries: LedgerEntry[]): number {
  return entries.reduce(
    (balance, entry) => balance + (entry.type === 'charge' ? entry.amount : -entry.amount),
    0,
  );
}

export function isDebtor(balance: number): boolean {
  return balance > 0;
}
