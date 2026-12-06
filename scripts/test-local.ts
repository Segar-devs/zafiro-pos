/**
 * Pruebas locales de POS App (sin red y sin teléfono).
 *
 * Cubre el dominio (dinero, IVA, ventas, stock, caja, fiado) y la capa de datos
 * real sobre SQLite en memoria (migración, venta atómica, anulación, caja y
 * reportes).
 *
 * Uso: npm run test:local
 */
import { money, addMoney, toBase, toSecondary, formatMoney, formatOfficialRate } from '../src/domain/money';
import { usdCentsFrom, vesCentsFromUsd } from '../src/domain/exchange';
import { computeLineTax } from '../src/domain/tax';
import { applyPayments, buildSaleLines, totalsOf } from '../src/domain/sale';
import { applyAdjustment, applyStock } from '../src/domain/stock';
import { expectedCash, cashDifference, describeDifference } from '../src/domain/cash';
import { ledgerBalance } from '../src/domain/customer-ledger';

import { openNodeDriver } from './node-driver';
import { migrate } from '../src/data/migrate';
import { getBusiness, saveBusiness } from '../src/data/repositories/business';
import {
  adjustStock,
  convertProductPrices,
  createProduct,
  deleteProduct,
  getProduct,
  listStockMovements,
} from '../src/data/repositories/products';
import { createCustomer, customerBalance, payCredit } from '../src/data/repositories/customers';
import { createCategory, listCategories } from '../src/data/repositories/categories';
import { createSale, voidSale, getSale, listSales, listSalesByCustomer } from '../src/data/repositories/sales';
import { convertAllMoney } from '../src/data/repositories/currency';
import { createReturn, listReturns } from '../src/data/repositories/returns';
import { createExpense, expenseTotal, listExpenses } from '../src/data/repositories/expenses';
import { derivePinHash, timingSafeEqualHex } from '../src/features/auth/pin-hash';
import { parseBcvRate } from '../src/services/exchange-rate';
import { openCashSession, closeCashSession, cashSessionReport, listCashSessions } from '../src/data/repositories/cash';
import {
  dailyReport,
  rangeReport,
  topProducts,
  topProductsBetween,
  accountsReceivable,
} from '../src/data/repositories/reports';
import { registerSale } from '../src/application/sales';
import { buildTicketPdf } from '../src/lib/ticket-pdf';
import { buildReportPdf } from '../src/lib/report-pdf';
import { buildReportCsv } from '../src/lib/report-csv';
import type { Business } from '../src/data/repositories/business';
import type { SaleDetail } from '../src/data/repositories/sales';

let passed = 0;
const failures: string[] = [];

function eq<T>(actual: T, expected: T, label = ''): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`${label} esperado ${e}, recibido ${a}`);
  }
}

function ok(value: unknown, label: string): void {
  if (!value) {
    throw new Error(label);
  }
}

async function check(
  name: string,
  run: () => void | Promise<void>,
): Promise<void> {
  try {
    await run();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures.push(`${name} → ${(error as Error).message}`);
    console.log(`  FAIL ${name}`);
    console.log(`       ${(error as Error).message}`);
  }
}

async function main(): Promise<void> {
  console.log('\nDinero');
  await check('suma en la misma moneda', () => {
    eq(addMoney(money(1000, 'USD'), money(250, 'USD')), {
      amount: 1250,
      currency: 'USD',
    });
  });

  await check('convierte entre base y secundaria', () => {
    const mixed = {
      mode: 'MIXED' as const,
      base: 'USD' as const,
      secondary: 'VES' as const,
      rate: 40,
    };
    eq(toSecondary(money(1000, 'USD'), mixed), { amount: 40000, currency: 'VES' });
    eq(toBase(money(40000, 'VES'), mixed), { amount: 1000, currency: 'USD' });
  });

  await check('formatea importes', () => {
    const text = formatMoney(money(1234, 'USD'), 'en-US');
    ok(text.includes('12.34'), `formato inesperado: ${text}`);
    const bs = formatMoney(money(109400, 'VES'));
    ok(bs.startsWith('Bs '), `símbolo inesperado: ${bs}`);
    ok(bs.includes('1.094,00'), `importe inesperado: ${bs}`);

    const official = formatOfficialRate(1 / 911.6243, 'VES', 'bcv');
    ok(official.includes('1 USD'), `dirección inesperada: ${official}`);
    ok(official.includes('911,62'), `valor inesperado: ${official}`);
  });

  console.log('\nIVA y ventas');
  await check('IVA sumado al precio', () => {
    eq(computeLineTax(1000, 2, { rate: 0.16, pricesIncludeTax: false }), {
      subtotal: 2000,
      tax: 320,
      total: 2320,
    });
  });

  await check('IVA incluido en el precio', () => {
    eq(computeLineTax(1160, 1, { rate: 0.16, pricesIncludeTax: true }), {
      subtotal: 1000,
      tax: 160,
      total: 1160,
    });
  });

  await check('totales de una venta con dos líneas', () => {
    const lines = buildSaleLines(
      [
        {
          productId: 'a',
          name: 'A',
          unitPrice: money(1000, 'USD'),
          quantity: 2,
          taxRate: 0.16,
          pricesIncludeTax: false,
        },
        {
          productId: 'b',
          name: 'B',
          unitPrice: money(500, 'USD'),
          quantity: 1,
          taxRate: 0.16,
          pricesIncludeTax: false,
        },
      ],
      'USD',
    );
    eq(totalsOf(lines, 'USD'), {
      subtotal: { amount: 2500, currency: 'USD' },
      tax: { amount: 400, currency: 'USD' },
      total: { amount: 2900, currency: 'USD' },
    });
  });

  await check('cambio cuando el cliente entrega de más', () => {
    const applied = applyPayments(money(2320, 'USD'), [
      { method: 'cash', amount: money(5000, 'USD') },
    ]);
    eq(applied.paid, { amount: 2320, currency: 'USD' });
    eq(applied.change, { amount: 2680, currency: 'USD' });
    eq(applied.credit, { amount: 0, currency: 'USD' });
  });

  await check('saldo a crédito cuando falta pago', () => {
    const applied = applyPayments(money(2320, 'USD'), [
      { method: 'cash', amount: money(1000, 'USD') },
    ]);
    eq(applied.paid, { amount: 1000, currency: 'USD' });
    eq(applied.change, { amount: 0, currency: 'USD' });
    eq(applied.credit, { amount: 1320, currency: 'USD' });
  });

  console.log('\nStock y caja');
  await check('la venta resta stock', () => {
    eq(applyStock(10, 'sale', 3), 7);
  });

  await check('no permite stock negativo', () => {
    let threw = false;
    try {
      applyStock(2, 'sale', 3);
    } catch {
      threw = true;
    }
    ok(threw, 'debería lanzar Stock insuficiente');
  });

  await check('permite stock negativo si se configura', () => {
    eq(applyStock(2, 'sale', 3, true), -1);
  });

  await check('ajuste de stock con signo', () => {
    eq(applyAdjustment(10, -3), 7);
    let threw = false;
    try {
      applyAdjustment(2, -3);
    } catch {
      threw = true;
    }
    ok(threw, 'debería rechazar un ajuste que deje stock negativo');
  });

  await check('caja esperada y diferencia', () => {
    eq(expectedCash({ opening: 10000, cashSales: 2320, cashRefunds: 0 }), 12320);
    eq(cashDifference(12320, 12320), 0);
    eq(describeDifference(0), 'cuadrada');
    eq(describeDifference(-500), 'faltante');
  });

  await check('saldo del cliente', () => {
    eq(
      ledgerBalance([
        { type: 'charge', amount: 1000 },
        { type: 'charge', amount: 500 },
        { type: 'payment', amount: 300 },
      ]),
      1200,
    );
  });

  console.log('\nBase de datos e integración');
  const driver = openNodeDriver();
  await migrate(driver);

  await check('el negocio nace con IVA 16% y precio sin IVA', async () => {
    const business = await getBusiness(driver);
    eq(business.currencyMode, 'USD');
    eq(business.taxRate, 0.16);
    eq(business.pricesIncludeTax, false);
  });

  await check('guarda negocio multimoneda', async () => {
    const business = await saveBusiness(driver, {
      name: 'Bodega',
      currencyMode: 'MIXED',
      baseCurrency: 'USD',
      secondaryCurrency: 'VES',
      exchangeRate: 40,
      taxRate: 0.16,
      pricesIncludeTax: false,
    });
    eq(business.currencyMode, 'MIXED');
    eq(business.exchangeRate, 40);
  });

  const product = await createProduct(driver, {
    name: 'Café 1 kg',
    priceCents: 1000,
    stock: 10,
  });
  const customer = await createCustomer(driver, { name: 'Ana' });

  // La caja se abre antes de vender: solo cuenta lo vendido después de abrir.
  await openCashSession(driver, 10000);

  await check('crea producto con stock inicial', async () => {
    eq(product.stock, 10);
    const movements = await listStockMovements(driver, product.id);
    eq(movements.length, 1);
    eq(movements[0].type, 'initial');
  });

  const sale1 = await createSale(driver, {
    lines: [
      {
        productId: product.id,
        name: product.name,
        unitPrice: money(1000, 'USD'),
        quantity: 2,
        taxRate: 0.16,
        pricesIncludeTax: false,
      },
    ],
    payments: [{ method: 'cash', amount: money(5000, 'USD') }],
    currency: 'USD',
    taxRate: 0.16,
    pricesIncludeTax: false,
  });

  await check('venta completa: total, cambio y stock', async () => {
    eq(sale1.number, 1);
    eq(sale1.totalCents, 2320);
    eq(sale1.paidCents, 2320);
    eq(sale1.changeCents, 2680);
    eq(sale1.creditCents, 0);
    eq(sale1.status, 'paid');
    eq((await getProduct(driver, product.id))?.stock, 8);
  });

  await check('la venta guarda ítems y pagos', async () => {
    const detail = await getSale(driver, sale1.id);
    eq(detail?.items.length, 1);
    eq(detail?.payments.length, 1);
    eq(detail?.payments[0].method, 'cash');
    eq(detail?.payments[0].amountCents, 2320);
  });

  const sale2 = await createSale(driver, {
    lines: [
      {
        productId: product.id,
        name: product.name,
        unitPrice: money(1000, 'USD'),
        quantity: 1,
        taxRate: 0.16,
        pricesIncludeTax: false,
      },
    ],
    payments: [{ method: 'cash', amount: money(500, 'USD') }],
    currency: 'USD',
    customerId: customer.id,
    taxRate: 0.16,
    pricesIncludeTax: false,
  });

  await check('venta fiada: parcial y saldo del cliente', async () => {
    eq(sale2.totalCents, 1160);
    eq(sale2.paidCents, 500);
    eq(sale2.creditCents, 660);
    eq(sale2.status, 'partial');
    eq(await customerBalance(driver, customer.id), 660);
  });

  await check('no permite fiado sin cliente', async () => {
    let threw = false;
    try {
      await createSale(driver, {
        lines: [
          {
            productId: product.id,
            name: product.name,
            unitPrice: money(1000, 'USD'),
            quantity: 1,
            taxRate: 0.16,
            pricesIncludeTax: false,
          },
        ],
        payments: [],
        currency: 'USD',
        taxRate: 0.16,
        pricesIncludeTax: false,
      });
    } catch {
      threw = true;
    }
    ok(threw, 'debería rechazar el fiado sin cliente');
  });

  await check('no vende más stock del disponible', async () => {
    let threw = false;
    try {
      await createSale(driver, {
        lines: [
          {
            productId: product.id,
            name: product.name,
            unitPrice: money(1000, 'USD'),
            quantity: 999,
            taxRate: 0.16,
            pricesIncludeTax: false,
          },
        ],
        payments: [{ method: 'cash', amount: money(999999, 'USD') }],
        currency: 'USD',
        taxRate: 0.16,
        pricesIncludeTax: false,
      });
    } catch {
      threw = true;
    }
    ok(threw, 'debería rechazar por stock insuficiente');
  });

  await check('anular repone stock y revierte el fiado', async () => {
    await voidSale(driver, sale2.id);
    eq((await getProduct(driver, product.id))?.stock, 8);
    eq(await customerBalance(driver, customer.id), 0);
    eq((await getSale(driver, sale2.id))?.status, 'voided');
  });

  await check('la venta anulada no cuenta en reportes', async () => {
    eq((await listSales(driver)).length, 2);
    eq((await listSales(driver, { status: 'voided' })).length, 1);
    eq((await listSales(driver, { status: 'paid' })).length, 1);
    eq((await listSales(driver, { query: String(sale1.number) })).length, 1);
    const today = new Date().toISOString().slice(0, 10);
    const report = await dailyReport(driver, today);
    eq(report.salesCount, 1);
    eq(report.totalCents, 2320);
    eq(report.taxCents, 320);
    eq(report.creditCents, 0);
    eq(report.byMethod, [{ method: 'cash', totalCents: 2320 }]);

    const top = await topProducts(driver);
    eq(top[0]?.quantity, 2);
    eq(await accountsReceivable(driver), []);
  });

  await check('cierre de caja con diferencia cero', async () => {
    const closed = await closeCashSession(driver, 12320);
    eq(closed.expectedCents, 12320);
    eq(closed.differenceCents, 0);

    const shift = await cashSessionReport(driver, closed);
    eq(shift.salesCount, 1);
    eq(shift.totalCents, 2320);
    eq(shift.taxCents, 320);
    eq(shift.cashCents, 2320);
    eq(shift.byMethod, [{ method: 'cash', totalCents: 2320 }]);
    eq(shift.expectedCents, 12320);

    const history = await listCashSessions(driver);
    eq(history.length, 1);
    eq(history[0].status, 'closed');
    eq(history[0].differenceCents, 0);
  });

  await check('reporte por rango incluye solo ventas vigentes', async () => {
    const from = new Date(Date.now() - 60_000).toISOString();
    const to = new Date(Date.now() + 60_000).toISOString();
    const report = await rangeReport(driver, from, to);
    eq(report.salesCount, 1);
    eq(report.totalCents, 2320);
    eq(report.taxCents, 320);
    eq(report.cashCents, 2320);
    eq(report.byMethod, [{ method: 'cash', totalCents: 2320 }]);

    const top = await topProductsBetween(driver, from, to);
    eq(top[0]?.quantity, 2);
    eq(top[0]?.totalCents, 2320);
  });

  await check('crea y lista categorías', async () => {
    const category = await createCategory(driver, { name: 'Bebidas' });
    const list = await listCategories(driver);
    eq(list.length, 1);
    eq(list[0].id, category.id);
  });

  await check('abono reduce el saldo del cliente', async () => {
    const sale3 = await createSale(driver, {
      lines: [
        {
          productId: product.id,
          name: product.name,
          unitPrice: money(1000, 'USD'),
          quantity: 1,
          taxRate: 0.16,
          pricesIncludeTax: false,
        },
      ],
      payments: [],
      currency: 'USD',
      customerId: customer.id,
      taxRate: 0.16,
      pricesIncludeTax: false,
    });
    eq(sale3.status, 'credit');
    eq(sale3.creditCents, 1160);
    eq(await customerBalance(driver, customer.id), 1160);

    const balance = await payCredit(driver, customer.id, 160, 'USD');
    eq(balance, 1000);
  });

  await check('cobra en Bs y contabiliza en USD', async () => {
    const product2 = await createProduct(driver, {
      name: 'Agua',
      priceCents: 1000,
      stock: 5,
    });
    const sale = await registerSale(driver, {
      lines: [
        {
          productId: product2.id,
          name: product2.name,
          unitPrice: money(1000, 'USD'),
          quantity: 1,
          taxRate: 0.16,
          pricesIncludeTax: false,
        },
      ],
      payments: [{ method: 'cash', amount: money(46400, 'VES') }],
    });
    eq(sale.totalCents, 1160);
    eq(sale.paidCents, 1160);
    eq(sale.creditCents, 0);
    eq((await getProduct(driver, product2.id))?.stock, 4);
  });

  console.log('\nTicket PDF (80 mm)');
  const ticketBusiness: Business = {
    id: 1,
    name: 'Bodega La Esquina',
    currencyMode: 'USD',
    baseCurrency: 'USD',
    secondaryCurrency: null,
    exchangeRate: null,
    rateSource: 'manual',
    rateUpdatedAt: null,
    taxRate: 0.16,
    pricesIncludeTax: false,
    allowNegativeStock: false,
    cashEnabled: false,
    ticketHeader: 'Calle 1, Caracas',
    ticketFooter: '¡Gracias por su compra!',
  };
  const ticketSale: SaleDetail = {
    id: 'sale-ticket',
    number: 7,
    customerId: 'cust-1',
    customerName: 'Ana Pérez',
    status: 'partial',
    subtotalCents: 2000,
    taxCents: 320,
    totalCents: 2320,
    currency: 'USD',
    createdAt: '2026-11-12T10:30:00.000Z',
    voidedAt: null,
    items: [
      {
        id: 'item-1',
        productId: 'p1',
        name: 'Café 1 kg',
        quantity: 2,
        unitPriceCents: 1000,
        saleMode: 'unit',
        taxRate: 0.16,
        subtotalCents: 2000,
        taxCents: 320,
        totalCents: 2320,
        returnedQuantity: 0,
      },
    ],
    payments: [
      {
        method: 'cash',
        currency: 'USD',
        amountCents: 1660,
        exchangeRate: null,
        reference: null,
      },
    ],
    exchangeRate: null,
    taxRate: 0.16,
    pricesIncludeTax: false,
    creditCents: 660,
    returns: [],
  };

  await check('el ticket PDF es válido y conserva acentos', () => {
    const bytes = buildTicketPdf(ticketSale, ticketBusiness, 'Ana Pérez');
    const text = Buffer.from(bytes).toString('latin1');
    ok(text.startsWith('%PDF-1.4'), 'falta la firma PDF');
    ok(text.trimEnd().endsWith('%%EOF'), 'falta %%EOF');
    const match = /startxref\s+(\d+)/.exec(text);
    ok(match && text.slice(Number(match[1]), Number(match[1]) + 4) === 'xref', 'xref mal');
    ok(text.includes('Bodega La Esquina'), 'falta el negocio');
    ok(text.includes('Ticket #7'), 'falta el número');
    ok(text.includes('Café 1 kg'), 'falta el producto');
    ok(text.includes('A crédito'), 'falta el crédito');
    ok(text.includes('¡Gracias por su compra!'), 'falta el pie con acentos');
  });

  await check('el reporte PDF y CSV incluyen el periodo y los totales', () => {
    const range = {
      from: '2026-11-13T00:00:00.000Z',
      to: '2026-11-14T00:00:00.000Z',
      salesCount: 1,
      totalCents: 1660,
      taxCents: 160,
      creditCents: 660,
      cashCents: 1000,
      expensesCents: 0,
      returnsCents: 0,
      netCents: 1660,
      byMethod: [{ method: 'cash', totalCents: 1000 }],
    };
    const products = [
      {
        productId: 'p1',
        name: 'Café 1 kg',
        quantity: 2,
        totalCents: 2320,
        saleMode: 'unit' as const,
      },
    ];
    const pdf = buildReportPdf(range, [ticketSale], products, ticketBusiness, 'Hoy');
    const pdfText = Buffer.from(pdf).toString('latin1');
    ok(pdfText.startsWith('%PDF-1.4'), 'falta la firma del reporte PDF');
    ok(pdfText.includes('Reporte de ventas'), 'falta el título del reporte');
    ok(pdfText.includes('Café 1 kg'), 'falta el producto en el reporte');

    const csv = buildReportCsv(range, [ticketSale], products, ticketBusiness, 'Hoy');
    ok(csv.startsWith('\uFEFF'), 'falta el BOM del CSV');
    ok(csv.includes('Total vendido;16,60'), 'falta el total en el CSV');
    ok(csv.includes('Café 1 kg'), 'falta el producto en el CSV');
  });

  await check('entradas y salidas de stock quedan auditadas', async () => {
    const product3 = await createProduct(driver, {
      name: 'Arroz',
      priceCents: 500,
      stock: 5,
    });
    await adjustStock(driver, product3.id, 'purchase', 2, 'compra');
    await adjustStock(driver, product3.id, 'adjustment', -1, 'merma');
    eq((await getProduct(driver, product3.id))?.stock, 6);

    const moves = await listStockMovements(driver, product3.id);
    eq(moves.length, 3);
    ok(
      moves.some((move) => move.type === 'initial' && move.quantity === 5),
      'falta el movimiento inicial',
    );
    ok(
      moves.some((move) => move.type === 'purchase' && move.quantity === 2),
      'falta la entrada',
    );
    ok(
      moves.some((move) => move.type === 'adjustment' && move.quantity === -1),
      'falta la salida',
    );
  });

  await check('el estado de cuenta lista las compras del cliente', async () => {
    const customerSales = await listSalesByCustomer(driver, customer.id);
    eq(customerSales.length, 2);
    ok(
      customerSales.some((sale) => sale.status === 'credit'),
      'falta la venta fiada',
    );
    ok(
      customerSales.some((sale) => sale.status === 'voided'),
      'falta la venta anulada',
    );
  });

  await check('vende proteínas por kilo y calcula el total', async () => {
    const chicken = await createProduct(driver, {
      name: 'Pollo entero',
      priceCents: 1000,
      stock: 20,
      saleMode: 'weight',
    });
    eq(chicken.saleMode, 'weight');

    const sale = await createSale(driver, {
      lines: [
        {
          productId: chicken.id,
          name: chicken.name,
          unitPrice: money(1000, 'USD'),
          quantity: 0.75,
          taxRate: 0.16,
          pricesIncludeTax: false,
          saleMode: 'weight',
        },
      ],
      payments: [{ method: 'cash', amount: money(1000, 'USD') }],
      currency: 'USD',
      taxRate: 0.16,
      pricesIncludeTax: false,
    });

    eq(sale.totalCents, 870);
    eq(sale.changeCents, 130);
    eq((await getProduct(driver, chicken.id))?.stock, 19.25);

    const detail = await getSale(driver, sale.id);
    eq(detail?.items[0].saleMode, 'weight');
    eq(detail?.items[0].quantity, 0.75);
  });

  await check('devuelve parte de una venta y repone stock', async () => {
    const cheese = await createProduct(driver, {
      name: 'Queso',
      priceCents: 1000,
      stock: 10,
    });
    const sale = await createSale(driver, {
      lines: [
        {
          productId: cheese.id,
          name: cheese.name,
          unitPrice: money(1000, 'USD'),
          quantity: 2,
          taxRate: 0.16,
          pricesIncludeTax: false,
        },
      ],
      payments: [{ method: 'cash', amount: money(5000, 'USD') }],
      currency: 'USD',
      taxRate: 0.16,
      pricesIncludeTax: false,
    });
    eq((await getProduct(driver, cheese.id))?.stock, 8);

    const detail = await getSale(driver, sale.id);
    const item = detail!.items[0];
    const returned = await createReturn(driver, {
      saleId: sale.id,
      saleItemId: item.id,
      quantity: 1,
      refundMethod: 'cash',
      reason: 'prueba',
    });
    eq(returned.amountCents, 1160);
    eq((await getProduct(driver, cheese.id))?.stock, 9);
    eq((await listReturns(driver, sale.id)).length, 1);
    const after = await getSale(driver, sale.id);
    eq(after?.items[0].returnedQuantity, 1);
  });

  await check('registra gastos y los suma en reportes', async () => {
    const expense = await createExpense(driver, {
      category: 'Proveedor',
      supplier: 'Distribuidora',
      description: 'Compra de mercancía',
      amountCents: 5000,
      currency: 'USD',
      paymentMethod: 'cash',
    });
    eq(expense.amountCents, 5000);
    const list = await listExpenses(driver);
    eq(list.length, 1);
    eq(list[0].description, 'Compra de mercancía');

    const from = new Date(Date.now() - 60_000).toISOString();
    const to = new Date(Date.now() + 60_000).toISOString();
    eq(await expenseTotal(driver, from, to), 5000);
    const report = await rangeReport(driver, from, to);
    eq(report.expensesCents, 5000);
    eq(report.netCents, report.totalCents - report.returnsCents - 5000);
  });

  await check('elimina productos sin historial y desactiva los usados', async () => {
    const fresh = await createProduct(driver, {
      name: 'Borrar',
      priceCents: 100,
      stock: 1,
    });
    eq(await deleteProduct(driver, fresh.id), 'deleted');
    eq(await getProduct(driver, fresh.id), null);

    const used = await createProduct(driver, {
      name: 'Con venta',
      priceCents: 100,
      stock: 5,
    });
    await createSale(driver, {
      lines: [
        {
          productId: used.id,
          name: used.name,
          unitPrice: money(100, 'USD'),
          quantity: 1,
          taxRate: 0.16,
          pricesIncludeTax: false,
        },
      ],
      payments: [{ method: 'cash', amount: money(116, 'USD') }],
      currency: 'USD',
      taxRate: 0.16,
      pricesIncludeTax: false,
    });
    eq(await deleteProduct(driver, used.id), 'archived');
    eq((await getProduct(driver, used.id))?.active, false);
  });

  await check('convierte todo el historial monetario a la nueva moneda', async () => {
    const product = await createProduct(driver, {
      name: 'Harina',
      priceCents: 1000,
      stock: 5,
    });
    const sale = await createSale(driver, {
      lines: [
        {
          productId: product.id,
          name: product.name,
          unitPrice: money(1000, 'USD'),
          quantity: 2,
          taxRate: 0.16,
          pricesIncludeTax: false,
        },
      ],
      payments: [{ method: 'cash', amount: money(2320, 'USD') }],
      currency: 'USD',
      taxRate: 0.16,
      pricesIncludeTax: false,
    });
    await openCashSession(driver, 10000);
    await createExpense(driver, {
      category: 'Proveedor',
      description: 'Prueba de conversión',
      amountCents: 5000,
      currency: 'USD',
      paymentMethod: 'cash',
    });

    await convertAllMoney(driver, 2, 'VES', 2);

    eq((await getProduct(driver, product.id))?.priceCents, 2000);
    const converted = await getSale(driver, sale.id);
    eq(converted?.totalCents, 4640);
    eq(converted?.currency, 'VES');
    eq(converted?.payments[0].amountCents, 4640);
    eq(converted?.payments[0].currency, 'VES');
    const sessions = await listCashSessions(driver);
    eq(sessions[0].openingCents, 20000);
    const expenses = await listExpenses(driver);
    eq(expenses[0].amountCents, 10000);
    eq(expenses[0].currency, 'VES');
  });

  await check('convierte precios del catálogo y conserva la tasa', async () => {
    const item = await createProduct(driver, {
      name: 'Pepsi 1LT',
      priceCents: 120,
      costCents: 50,
      stock: 10,
    });
    const converted = await convertProductPrices(driver, 911.6243);
    ok(converted >= 1, 'no convirtió productos');
    const after = await getProduct(driver, item.id);
    eq(after?.priceCents, 109395);
    eq(after?.costCents, 45581);

    const business = await saveBusiness(driver, {
      currencyMode: 'VES',
      exchangeRate: 911.6243,
      rateSource: 'bcv',
    });
    eq(business.currencyMode, 'VES');
    eq(business.exchangeRate, 911.6243);
    eq(business.secondaryCurrency, null);
  });

  await check('el PIN usa Argon2id y comparación segura', async () => {
    const hash = await derivePinHash(
      '143125',
      '00112233445566778899aabbccddeeff',
    );
    eq(
      hash,
      '2f53ac575315d820f072eb6e26c32067ea292bb2517c2d81d8417003ebba4494',
    );
    ok(timingSafeEqualHex(hash, hash), 'debería coincidir');
    ok(!timingSafeEqualHex(hash, `${hash.slice(0, -1)}0`), 'debería fallar');
  });

  await check('convierte bolívares y dólares con la tasa configurada', () => {
    // Base Bs: la tasa guardada son dólares por bolívar.
    const usdPerVes = 1 / 911.62;
    eq(usdCentsFrom(91162, 'VES', usdPerVes, 'VES'), 100);
    eq(vesCentsFromUsd(100, usdPerVes, 'VES'), 91162);
    // Base USD: la tasa guardada son bolívares por dólar.
    eq(usdCentsFrom(91162, 'VES', 911.62, 'USD'), 100);
    // Dólares y dólares no se tocan.
    eq(usdCentsFrom(500, 'USD', usdPerVes, 'VES'), 500);
    // Sin tasa no se inventa una conversión.
    eq(usdCentsFrom(1000, 'VES', null, 'VES'), null);
  });

  await check('el fiado se mantiene en dólares y se abona a la tasa del día', async () => {
    const fresh = await openNodeDriver();
    await migrate(fresh);
    await saveBusiness(fresh, {
      name: 'Bodega',
      currencyMode: 'MIXED',
      baseCurrency: 'VES',
      secondaryCurrency: 'USD',
      exchangeRate: 1 / 40,
      taxRate: 0,
      pricesIncludeTax: false,
    });

    const product = await createProduct(fresh, {
      name: 'Harina',
      priceCents: 40000,
      stock: 10,
    });
    const cliente = await createCustomer(fresh, { name: 'Ana' });

    await createSale(fresh, {
      lines: [
        {
          productId: product.id,
          name: product.name,
          unitPrice: money(40000, 'VES'),
          quantity: 1,
          taxRate: 0,
          pricesIncludeTax: false,
        },
      ],
      payments: [],
      currency: 'VES',
      customerId: cliente.id,
      exchangeRate: 1 / 40,
      taxRate: 0,
      pricesIncludeTax: false,
    });

    // Bs 400,00 a 40 Bs/$ = $10,00 de deuda.
    eq(await customerBalance(fresh, cliente.id), 1000);

    // El dólar sube a 60 Bs/$: el cliente abona Bs 300,00 = $5,00.
    await saveBusiness(fresh, { exchangeRate: 1 / 60 });
    const saldo = await payCredit(fresh, cliente.id, 30000, 'VES', {
      exchangeRate: 1 / 60,
      baseCurrency: 'VES',
    });
    eq(saldo, 500);

    // Los $5,00 que debe hoy son Bs 300,00 a la tasa nueva.
    eq(vesCentsFromUsd(saldo, 1 / 60, 'VES'), 30000);

    await fresh.close();
  });

  await check('el gasto conserva la tasa del día de la compra', async () => {
    const fresh = await openNodeDriver();
    await migrate(fresh);
    await saveBusiness(fresh, {
      name: 'Bodega',
      currencyMode: 'MIXED',
      baseCurrency: 'VES',
      secondaryCurrency: 'USD',
      exchangeRate: 1 / 40,
      taxRate: 0,
      pricesIncludeTax: false,
    });

    const gasto = await createExpense(fresh, {
      category: 'Proveedor',
      description: 'Compra de mercancía',
      amountCents: 60000,
      currency: 'VES',
      exchangeRate: 1 / 40,
      baseCurrency: 'VES',
      paymentMethod: 'cash',
    });
    // Bs 600,00 a 40 Bs/$ = $15,00 de costo.
    eq(gasto.amountUsdCents, 1500);
    eq(gasto.exchangeRate, 1 / 40);

    // Aunque el dólar suba, el costo no se mueve.
    await saveBusiness(fresh, { exchangeRate: 1 / 60 });
    const [guardado] = await listExpenses(fresh);
    eq(guardado.amountUsdCents, 1500);
    eq(guardado.amountCents, 60000);

    await fresh.close();
  });

  await check('migra una base v3 existente y calcula el saldo en dólares', async () => {
    const legacy = await openNodeDriver();
    await migrate(legacy);
    const cliente = await createCustomer(legacy, { name: 'Luis' });
    // Vuelve la base al estado anterior (sin las columnas nuevas).
    await legacy.exec(`
      ALTER TABLE customer_ledger DROP COLUMN exchange_rate;
      ALTER TABLE customer_ledger DROP COLUMN amount_usd_cents;
      ALTER TABLE expenses DROP COLUMN exchange_rate;
      ALTER TABLE expenses DROP COLUMN amount_usd_cents;
      ALTER TABLE expenses DROP COLUMN base_cents;
      PRAGMA user_version = 3;
    `);
    await legacy.run(
      `UPDATE business
       SET currency_mode = 'MIXED', base_currency = 'VES', secondary_currency = 'USD',
           exchange_rate = ?, tax_rate = 0
       WHERE id = 1`,
      [1 / 40],
    );
    await legacy.run(
      `INSERT INTO customer_ledger
        (id, customer_id, type, amount_cents, currency, sale_id, note, created_at)
       VALUES ('led-viejo', ?, 'charge', 40000, 'VES', NULL, 'venta vieja', ?)`,
      [cliente.id, new Date().toISOString()],
    );

    await migrate(legacy);

    // Bs 400,00 a 40 Bs/$ = $10,00, sin tocar el importe original.
    eq(await customerBalance(legacy, cliente.id), 1000);
    const fila = await legacy.get<{ amount_cents: number; amount_usd_cents: number }>(
      `SELECT amount_cents, amount_usd_cents FROM customer_ledger WHERE id = 'led-viejo'`,
    );
    eq(fila?.amount_cents, 40000);
    eq(fila?.amount_usd_cents, 1000);

    await legacy.close();
  });

  await check('lee la tasa del HTML del BCV', () => {
    const html = `
      <div id="euro" class="col-sm-12"><strong class="strong-tb">1.234,5678</strong></div>
      <div id="dolar" class="col-sm-12 col-xs-12 "> <div class="field-content" >
        <strong class="strong-tb">914,02180000</strong> </div> </div>
      <div class="pull-right dinpro center"> Fecha Valor:
        <span property="dc:date" datatype="xsd:dateTime"
          content="2026-11-16T00:00:00-04:00">Lunes, 16 Noviembre 2026</span>
      </div>`;
    const usd = parseBcvRate(html, 'bcv');
    eq(usd?.value, 914.0218);
    eq(usd?.updatedAt, '2026-11-16T00:00:00-04:00');
    const euro = parseBcvRate(html, 'euro');
    eq(euro?.value, 1234.5678);
    eq(parseBcvRate('<html>sin tasa</html>', 'bcv'), null);
  });

  await driver.close();

  console.log(`\n${passed} pruebas correctas, ${failures.length} fallos`);
  if (failures.length > 0) {
    for (const failure of failures) {
      console.log(`  - ${failure}`);
    }
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
