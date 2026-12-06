import { useCallback, useEffect, useState } from 'react';

import { useDatabase } from '@/data/provider';
import {
  accountsReceivable,
  rangeReport,
  topProducts,
  topProductsBetween,
  type RangeReport,
  type Receivable,
  type TopProduct,
} from '@/data/repositories/reports';

export function useRangeReport(from: string, to: string) {
  const { driver, version } = useDatabase();
  const [report, setReport] = useState<RangeReport | null>(null);

  const reload = useCallback(async () => {
    setReport(await rangeReport(driver, from, to));
  }, [driver, from, to]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde SQLite
    void reload();
  }, [reload, version]);

  return { report, reload };
}

export function useTopProducts(limit = 5, from?: string, to?: string) {
  const { driver, version } = useDatabase();
  const [products, setProducts] = useState<TopProduct[]>([]);

  const reload = useCallback(async () => {
    setProducts(
      from && to
        ? await topProductsBetween(driver, from, to, limit)
        : await topProducts(driver, limit),
    );
  }, [driver, limit, from, to]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde SQLite
    void reload();
  }, [reload, version]);

  return { products, reload };
}

export function useReceivables() {
  const { driver, version } = useDatabase();
  const [items, setItems] = useState<Receivable[]>([]);

  const reload = useCallback(async () => {
    setItems(await accountsReceivable(driver));
  }, [driver]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde SQLite
    void reload();
  }, [reload, version]);

  return { items, reload };
}
