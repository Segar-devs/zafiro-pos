import { useCallback, useEffect, useState } from 'react';

import { useDatabase } from '@/data/provider';
import { listCategories, type Category } from '@/data/repositories/categories';
import { listProducts, type Product } from '@/data/repositories/products';

export function useProducts(query = '') {
  const { driver, version } = useDatabase();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setProducts(await listProducts(driver, query));
    } finally {
      setLoading(false);
    }
  }, [driver, query]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde SQLite
    void reload();
  }, [reload, version]);

  return { products, loading, reload };
}

export function useCategories() {
  const { driver, version } = useDatabase();
  const [categories, setCategories] = useState<Category[]>([]);

  const reload = useCallback(async () => {
    setCategories(await listCategories(driver));
  }, [driver]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde SQLite
    void reload();
  }, [reload, version]);

  return { categories, reload };
}
