import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { useDatabase } from '@/data/provider';
import {
  listSales,
  type SaleListFilter,
  type SaleSummary,
} from '@/data/repositories/sales';

/**
 * Carga el historial de ventas y lo refresca al volver a la pantalla.
 * `filter` debe venir memoizado para evitar consultas en cada render.
 */
export function useSales(filter: SaleListFilter) {
  const { driver } = useDatabase();
  const [sales, setSales] = useState<SaleSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      listSales(driver, filter)
        .then((rows) => {
          if (active) {
            setSales(rows);
            setError(null);
          }
        })
        .catch((cause) => {
          if (active) {
            setError((cause as Error).message);
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false);
          }
        });
      return () => {
        active = false;
      };
    }, [driver, filter]),
  );

  return { sales, loading, error };
}
