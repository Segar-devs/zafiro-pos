/**
 * Tasa oficial de cambio (Bs por USD/EUR).
 *
 * Fuente principal: la página del **BCV** (bcv.org.ve), que publica la tasa
 * vigente con su «Fecha Valor». Respaldo: la API pública dolarapi.com, que a
 * veces va con días de retraso (el 14/11/2026 seguía en la tasa del 13/11).
 *
 * La app es offline-first: si las dos fuentes fallan, se conserva la última
 * tasa guardada.
 */
export type RateSource = 'bcv' | 'euro';

export interface FetchedRate {
  source: RateSource;
  /** Bolívares por 1 USD (BCV) o por 1 EUR (Euro). */
  value: number;
  updatedAt: string;
  /** De dónde salió: la página del BCV o la API de respaldo. */
  from: 'bcv' | 'api';
}

const BCV_PAGE = 'https://www.bcv.org.ve/';

const API_ENDPOINTS: Record<RateSource, string> = {
  bcv: 'https://ve.dolarapi.com/v1/dolares/oficial',
  euro: 'https://ve.dolarapi.com/v1/euros/oficial',
};

const BROWSER_HEADERS = {
  Accept: 'text/html,application/xhtml+xml',
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
};

/**
 * Extrae la tasa del HTML del BCV.
 *
 * El bloque tiene la forma:
 * `<div id="dolar" …> … <strong class="strong-tb">914,02180000</strong> …`
 * y la fecha va en `Fecha Valor: … content="2026-11-16T00:00:00-04:00"`.
 * Exportada para poder probarla sin red.
 */
export function parseBcvRate(html: string, source: RateSource): FetchedRate | null {
  const blockId = source === 'euro' ? 'euro' : 'dolar';
  const valueMatch = html.match(
    new RegExp(`id="${blockId}"[\\s\\S]{0,900}?<strong[^>]*>\\s*([\\d.,]+)\\s*</strong>`),
  );
  if (!valueMatch) {
    return null;
  }
  // Formato venezolano: punto de miles y coma decimal (1.234,5678).
  const value = Number(valueMatch[1].replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  const dateMatch = html.match(/Fecha Valor:[\s\S]{0,300}?content="([^"]+)"/);
  return {
    source,
    value,
    updatedAt: dateMatch?.[1] ?? new Date().toISOString(),
    from: 'bcv',
  };
}

async function fetchFromBcvSite(source: RateSource): Promise<FetchedRate> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(BCV_PAGE, {
      signal: controller.signal,
      headers: BROWSER_HEADERS,
    });
    if (!response.ok) {
      throw new Error(`El BCV respondió ${response.status}.`);
    }
    const parsed = parseBcvRate(await response.text(), source);
    if (!parsed) {
      throw new Error('No se encontró la tasa en la página del BCV.');
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromApi(source: RateSource): Promise<FetchedRate> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(API_ENDPOINTS[source], {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`No se pudo obtener la tasa (${response.status}).`);
    }
    const data = (await response.json()) as {
      promedio?: number;
      fechaActualizacion?: string;
    };
    const value = Number(data.promedio);
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error('La API no devolvió una tasa válida.');
    }
    return {
      source,
      value,
      updatedAt: data.fechaActualizacion ?? new Date().toISOString(),
      from: 'api',
    };
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      throw new Error('La API de la tasa tardó demasiado.');
    }
    if (error instanceof Error) {
      throw error;
    }
    throw new Error('No se pudo actualizar la tasa.');
  } finally {
    clearTimeout(timer);
  }
}

/** Tasa vigente: primero el BCV; si falla, la API pública. */
export async function fetchRate(source: RateSource): Promise<FetchedRate> {
  try {
    return await fetchFromBcvSite(source);
  } catch {
    // La página del BCV puede estar caída, lenta o cambiar de formato.
  }
  return fetchFromApi(source);
}
