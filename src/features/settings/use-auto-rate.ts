import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useDatabase } from '@/data/provider';
import { saveBusiness } from '@/data/repositories/business';
import { fetchRate } from '@/services/exchange-rate';

import { useBusiness } from './use-business';

/** Refresca la tasa como máximo cada 12 h (best-effort, sin bloquear la app). */
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** Revisa si toca actualizar al volver a la app y una vez por hora. */
const CHECK_MS = 60 * 60 * 1000;

export function useAutoRate(): void {
  const { driver, bump } = useDatabase();
  const { business } = useBusiness();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setTick((value) => value + 1);
      }
    });
    const timer = setInterval(() => setTick((value) => value + 1), CHECK_MS);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!business) {
      return;
    }
    if (business.currencyMode !== 'MIXED') {
      return;
    }
    if (business.rateSource === 'manual') {
      return;
    }
    // La API devuelve Bs por USD/EUR; sirve para ambos sentidos del par USD/Bs.
    const pair =
      (business.baseCurrency === 'USD' && business.secondaryCurrency === 'VES') ||
      (business.baseCurrency === 'VES' && business.secondaryCurrency === 'USD');
    if (!pair) {
      return;
    }
    const last = business.rateUpdatedAt
      ? new Date(business.rateUpdatedAt).getTime()
      : 0;
    if (Date.now() - last < MAX_AGE_MS) {
      return;
    }

    let active = true;
    const source = business.rateSource === 'euro' ? 'euro' : 'bcv';
    fetchRate(source)
      .then((rate) => {
        if (!active) {
          return undefined;
        }
        return saveBusiness(driver, {
          exchangeRate:
            business.baseCurrency === 'USD' ? rate.value : 1 / rate.value,
          rateUpdatedAt: rate.updatedAt,
        }).then(() => bump());
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [business, driver, bump, tick]);
}
