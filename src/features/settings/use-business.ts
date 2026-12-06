import { useCallback, useEffect, useState } from 'react';

import { useDatabase } from '@/data/provider';
import { getBusiness, type Business } from '@/data/repositories/business';

export function useBusiness() {
  const { driver, version } = useDatabase();
  const [business, setBusiness] = useState<Business | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setBusiness(await getBusiness(driver));
      setError(null);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }, [driver]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde SQLite
    void reload();
  }, [reload, version]);

  return { business, error, reload };
}
