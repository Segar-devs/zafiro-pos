/**
 * Venta: líneas, totales, pagos, cambio y saldo a crédito.
 *
 * Todo se calcula en la moneda base y en centavos.
 */
import {
  addMoney,
  money,
  subMoney,
  sumMoney,
  zero,
  type Currency,
  type Money,
} from './money';
import { computeLineTax } from './tax';

export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'mobile' | 'credit';

/** `unit` = por pieza; `weight` = precio por kilo (proteínas, granel). */
export type SaleMode = 'unit' | 'weight';

export interface SaleLineInput {
  productId: string;
  name: string;
  unitPrice: Money;
  quantity: number;
  /** Tasa de IVA de la línea (snapshot). */
  taxRate: number;
  pricesIncludeTax: boolean;
  /** Por defecto, `unit`. */
  saleMode?: SaleMode;
}

export interface SaleLine extends SaleLineInput {
  subtotal: Money;
  tax: Money;
  total: Money;
}

export interface SaleTotals {
  subtotal: Money;
  tax: Money;
  total: Money;
}

export interface Payment {
  method: PaymentMethod;
  amount: Money;
}

export function buildSaleLines(inputs: SaleLineInput[], currency: Currency): SaleLine[] {
  return inputs.map((input) => {
    if (input.unitPrice.currency !== currency) {
      throw new Error('El precio de la línea no está en la moneda de la venta');
    }
    const tax = computeLineTax(input.unitPrice.amount, input.quantity, {
      rate: input.taxRate,
      pricesIncludeTax: input.pricesIncludeTax,
    });
    return {
      ...input,
      subtotal: money(tax.subtotal, currency),
      tax: money(tax.tax, currency),
      total: money(tax.total, currency),
    };
  });
}

export function totalsOf(lines: SaleLine[], currency: Currency): SaleTotals {
  return {
    subtotal: sumMoney(
      lines.map((line) => line.subtotal),
      currency,
    ),
    tax: sumMoney(
      lines.map((line) => line.tax),
      currency,
    ),
    total: sumMoney(
      lines.map((line) => line.total),
      currency,
    ),
  };
}

/** Suma de pagos reales (excluye el método «credit», que es deuda). */
export function paidTotal(payments: Payment[], currency: Currency): Money {
  return sumMoney(
    payments
      .filter((payment) => payment.method !== 'credit')
      .map((payment) => payment.amount),
    currency,
  );
}

/** Cambio a devolver: lo pagado por encima del total. */
export function changeFor(total: Money, paid: Money): Money {
  const diff = subMoney(paid, total);
  return diff.amount > 0 ? diff : zero(total.currency);
}

/** Saldo que queda a crédito: lo que falta por pagar. */
export function creditFor(total: Money, paid: Money): Money {
  const diff = subMoney(total, paid);
  return diff.amount > 0 ? diff : zero(total.currency);
}

/**
 * Aplica los pagos al total.
 *
 * Los pagos que recibe el dominio son los **entregados** por el cliente (puede
 * sobrar). Devuelve los importes **aplicados** a la venta, el cambio y el saldo
 * que queda a crédito. Un pago de método `credit` se ignora: el crédito es el
 * remanente.
 */
export interface AppliedPayments {
  applied: Payment[];
  paid: Money;
  change: Money;
  credit: Money;
}

export function applyPayments(total: Money, payments: Payment[]): AppliedPayments {
  if (payments.some((payment) => payment.amount.currency !== total.currency)) {
    throw new Error('Hay pagos en otra moneda; conviértelos a la base antes');
  }
  if (payments.some((payment) => payment.amount.amount < 0)) {
    throw new Error('Un pago no puede ser negativo');
  }

  let remaining = Math.max(0, total.amount);
  const applied: Payment[] = [];

  for (const payment of payments) {
    if (payment.method === 'credit') {
      continue;
    }
    const amount = Math.min(payment.amount.amount, remaining);
    if (amount > 0) {
      applied.push({
        method: payment.method,
        amount: { amount, currency: total.currency },
      });
      remaining -= amount;
    }
  }

  const tendered = payments
    .filter((payment) => payment.method !== 'credit')
    .reduce((sum, payment) => sum + payment.amount.amount, 0);
  const paidAmount = applied.reduce((sum, payment) => sum + payment.amount.amount, 0);

  return {
    applied,
    paid: { amount: paidAmount, currency: total.currency },
    change: { amount: Math.max(0, tendered - paidAmount), currency: total.currency },
    credit: { amount: Math.max(0, remaining), currency: total.currency },
  };
}

/** Suma de una línea con impuesto a partir de un precio unitario. */
export function lineTotal(unitPrice: Money, quantity: number, taxRate: number, include: boolean): Money {
  const tax = computeLineTax(unitPrice.amount, quantity, {
    rate: taxRate,
    pricesIncludeTax: include,
  });
  return { amount: tax.total, currency: unitPrice.currency };
}

export function addLine(a: SaleLine, b: SaleLine): SaleLine {
  if (a.unitPrice.currency !== b.unitPrice.currency) {
    throw new Error('No se pueden sumar líneas de monedas distintas');
  }
  return {
    ...a,
    quantity: a.quantity + b.quantity,
    subtotal: addMoney(a.subtotal, b.subtotal),
    tax: addMoney(a.tax, b.tax),
    total: addMoney(a.total, b.total),
  };
}
