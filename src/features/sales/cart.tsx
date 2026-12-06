import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';

import { useDatabase } from '@/data/provider';
import type { Product } from '@/data/repositories/products';
import { money, zero, type Currency } from '@/domain/money';
import {
  buildSaleLines,
  totalsOf,
  type SaleMode,
  type SaleTotals,
} from '@/domain/sale';

export interface CartLine {
  productId: string;
  name: string;
  unitPriceCents: number;
  currency: Currency;
  quantity: number;
  taxRate: number;
  pricesIncludeTax: boolean;
  stock: number;
  saleMode: SaleMode;
}

interface AddOptions {
  currency: Currency;
  taxRate: number;
  pricesIncludeTax: boolean;
}

interface CartContextValue {
  lines: CartLine[];
  customerId: string | null;
  customerName: string | null;
  count: number;
  currency: Currency;
  totals: SaleTotals;
  add: (product: Product, options: AddOptions, quantity?: number) => void;
  setQuantity: (productId: string, quantity: number) => void;
  increment: (productId: string) => void;
  decrement: (productId: string) => void;
  remove: (productId: string) => void;
  clear: () => void;
  setCustomer: (id: string | null, name: string | null) => void;
}

const CartContext = createContext<CartContextValue | null>(null);
const STORAGE_KEY = 'cart_draft';

function isLine(value: unknown): value is CartLine {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const line = value as Partial<CartLine>;
  return (
    typeof line.productId === 'string' &&
    typeof line.name === 'string' &&
    typeof line.unitPriceCents === 'number' &&
    typeof line.quantity === 'number' &&
    line.quantity > 0 &&
    (line.currency === 'USD' || line.currency === 'VES')
  );
}

export function CartProvider({ children }: PropsWithChildren) {
  const { driver } = useDatabase();
  const [lines, setLines] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  // Recupera el carrito si la app se cerró a mitad de una venta.
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const row = await driver.get<{ value: string }>(
          'SELECT value FROM settings WHERE key = ?',
          [STORAGE_KEY],
        );
        if (row?.value && mounted) {
          const data = JSON.parse(row.value) as {
            lines?: unknown;
            customerId?: string | null;
            customerName?: string | null;
          };
          if (Array.isArray(data.lines)) {
            setLines(
              data.lines.filter(isLine).map((line) => ({
                ...line,
                saleMode: line.saleMode === 'weight' ? 'weight' : 'unit',
              })),
            );
          }
          if (data.customerId === null || typeof data.customerId === 'string') {
            setCustomerId(data.customerId);
          }
          if (data.customerName === null || typeof data.customerName === 'string') {
            setCustomerName(data.customerName);
          }
        }
      } catch {
        // borrador corrupto: se ignora
      } finally {
        if (mounted) {
          setLoaded(true);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [driver]);

  useEffect(() => {
    if (!loaded) {
      return;
    }
    void driver.run(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      [STORAGE_KEY, JSON.stringify({ lines, customerId, customerName })],
    );
  }, [driver, loaded, lines, customerId, customerName]);

  const currency: Currency = lines[0]?.currency ?? 'USD';

  const totals = useMemo<SaleTotals>(() => {
    if (lines.length === 0) {
      return { subtotal: zero(currency), tax: zero(currency), total: zero(currency) };
    }
    const saleLines = buildSaleLines(
      lines.map((line) => ({
        productId: line.productId,
        name: line.name,
        unitPrice: money(line.unitPriceCents, line.currency),
        quantity: line.quantity,
        taxRate: line.taxRate,
        pricesIncludeTax: line.pricesIncludeTax,
        saleMode: line.saleMode,
      })),
      currency,
    );
    return totalsOf(saleLines, currency);
  }, [lines, currency]);

  const add = useCallback(
    (product: Product, options: AddOptions, quantity = 1) => {
      setLines((current) => {
        const existing = current.find((line) => line.productId === product.id);
        if (existing) {
          return current.map((line) =>
            line.productId === product.id
              ? { ...line, quantity: line.quantity + quantity }
              : line,
          );
        }
        return [
          ...current,
          {
            productId: product.id,
            name: product.name,
            unitPriceCents: product.priceCents,
            currency: options.currency,
            quantity,
            taxRate: options.taxRate,
            pricesIncludeTax: options.pricesIncludeTax,
            stock: product.stock,
            saleMode: product.saleMode,
          },
        ];
      });
    },
    [],
  );

  const setQuantity = useCallback((productId: string, quantity: number) => {
    setLines((current) =>
      quantity <= 0
        ? current.filter((line) => line.productId !== productId)
        : current.map((line) =>
            line.productId === productId ? { ...line, quantity } : line,
          ),
    );
  }, []);

  const increment = useCallback((productId: string) => {
    setLines((current) =>
      current.map((line) => {
        if (line.productId !== productId) {
          return line;
        }
        const step = line.saleMode === 'weight' ? 0.1 : 1;
        return {
          ...line,
          quantity: Math.round((line.quantity + step) * 1000) / 1000,
        };
      }),
    );
  }, []);

  const decrement = useCallback((productId: string) => {
    setLines((current) =>
      current
        .map((line) => {
          if (line.productId !== productId) {
            return line;
          }
          const step = line.saleMode === 'weight' ? 0.1 : 1;
          const next = Math.round((line.quantity - step) * 1000) / 1000;
          return next <= 0 ? null : { ...line, quantity: next };
        })
        .filter((line): line is CartLine => line !== null),
    );
  }, []);

  const remove = useCallback((productId: string) => {
    setLines((current) => current.filter((line) => line.productId !== productId));
  }, []);

  const clear = useCallback(() => {
    setLines([]);
    setCustomerId(null);
    setCustomerName(null);
  }, []);

  const setCustomer = useCallback((id: string | null, name: string | null) => {
    setCustomerId(id);
    setCustomerName(name);
  }, []);

  const value = useMemo<CartContextValue>(
    () => ({
      lines,
      customerId,
      customerName,
      count: lines.reduce((total, line) => total + line.quantity, 0),
      currency,
      totals,
      add,
      setQuantity,
      increment,
      decrement,
      remove,
      clear,
      setCustomer,
    }),
    [
      lines,
      customerId,
      customerName,
      currency,
      totals,
      add,
      setQuantity,
      increment,
      decrement,
      remove,
      clear,
      setCustomer,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart debe usarse dentro de CartProvider');
  }
  return context;
}
