import { usdPerVes } from '@/domain/exchange';
import type { Currency } from '@/domain/money';

import type { SqliteDriver } from '../driver';

/**
 * Revalúa todos los importes monetarios de la base a la nueva moneda.
 * Se usa solo cuando el usuario confirma cambiar la moneda base con historial.
 */
export async function convertAllMoney(
  driver: SqliteDriver,
  factor: number,
  newBase: Currency,
  newRate: number | null,
  wrapInTransaction = true,
): Promise<void> {
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new Error('El factor de conversión no es válido');
  }

  const amount = (column: string) => `CAST(ROUND(${column} * ?) AS INTEGER)`;

  const work = async () => {
    await driver.run(
      `UPDATE products
       SET price_cents = ${amount('price_cents')},
           cost_cents = ${amount('cost_cents')}`,
      [factor, factor],
    );

    await driver.run(
      `UPDATE sale_items
       SET unit_price_cents = ${amount('unit_price_cents')},
           subtotal_cents = ${amount('subtotal_cents')},
           tax_cents = ${amount('tax_cents')},
           total_cents = ${amount('total_cents')}`,
      [factor, factor, factor, factor],
    );
    await driver.run(
      'UPDATE sale_items SET total_cents = subtotal_cents + tax_cents',
    );

    await driver.run(
      `UPDATE sales
       SET subtotal_cents = ${amount('subtotal_cents')},
           tax_cents = ${amount('tax_cents')},
           total_cents = ${amount('total_cents')},
           currency = ?, exchange_rate = ?`,
      [factor, factor, factor, newBase, newRate],
    );
    await driver.run('UPDATE sales SET total_cents = subtotal_cents + tax_cents');

    await driver.run(
      `UPDATE payments
       SET amount_cents = ${amount('amount_cents')},
           currency = ?, exchange_rate = ?`,
      [factor, newBase, newRate],
    );

    await driver.run(
      `UPDATE customer_ledger
       SET amount_cents = ${amount('amount_cents')}, currency = ?`,
      [factor, newBase],
    );

    // El saldo del cliente vive en dólares: se recalcula con la tasa nueva.
    const usdFactor = newBase === 'VES' ? usdPerVes(newRate, newBase) : null;
    if (newBase === 'USD' || !usdFactor) {
      await driver.run('UPDATE customer_ledger SET amount_usd_cents = amount_cents');
    } else {
      await driver.run(
        `UPDATE customer_ledger
         SET amount_usd_cents = CAST(ROUND(amount_cents * ?) AS INTEGER), exchange_rate = ?`,
        [usdFactor, newRate],
      );
    }

    await driver.run(
      `UPDATE cash_sessions
       SET opening_cents = ${amount('opening_cents')},
           counted_cents = ${amount('counted_cents')},
           expected_cents = ${amount('expected_cents')},
           difference_cents = ${amount('difference_cents')}`,
      [factor, factor, factor, factor],
    );

    await driver.run(
      `UPDATE expenses
       SET amount_cents = ${amount('amount_cents')}, currency = ?`,
      [factor, newBase],
    );

    // El costo en dólares del gasto sigue la misma tasa que el resto.
    if (newBase === 'USD' || !usdFactor) {
      await driver.run('UPDATE expenses SET amount_usd_cents = amount_cents');
    } else {
      await driver.run(
        `UPDATE expenses
         SET amount_usd_cents = CAST(ROUND(amount_cents * ?) AS INTEGER), exchange_rate = ?`,
        [usdFactor, newRate],
      );
    }
    await driver.run('UPDATE expenses SET base_cents = amount_cents');

    await driver.run(
      `UPDATE sale_returns
       SET amount_cents = ${amount('amount_cents')}, currency = ?`,
      [factor, newBase],
    );
  };

  if (wrapInTransaction) {
    await driver.transaction(work);
  } else {
    await work();
  }
}
