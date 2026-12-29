import 'server-only';
import { setTimeout as wait } from 'node:timers/promises';
import { sections, type CatalogSnapshot, type Section } from './catalog-types';
import { getProductImageUrl } from './product-image';

const limit = 100;
const batchSize = 5;
const sectionByName = new Map<string, Section>(sections.map(section => [section.source, section.id]));

type SourceProduct = {
  id?: unknown;
  name?: unknown;
  category?: unknown;
  price?: unknown;
  currency?: unknown;
  available?: unknown;
  stock?: unknown;
  imageURLMiniature?: unknown;
  imageURL?: unknown;
};

function sourceEndpoint() {
  const configuredUrl = process.env.MOYSKLAD_CATALOG_URL;
  if (!configuredUrl) throw new Error('MOYSKLAD_CATALOG_URL is missing');
  const url = URL.canParse(configuredUrl) ? new URL(configuredUrl) : null;
  const path = url?.pathname.match(/^\/(public\/)?([a-z0-9_-]+)(?:\/catalog)?\/?$/i);
  if (url?.origin !== 'https://b2b.moysklad.ru' || !path) {
    throw new Error('MOYSKLAD_CATALOG_URL must be a MoySklad B2B catalog URL');
  }
  return `${url.origin}/desktop-api/${path[1] ?? ''}${path[2]}/products.json`;
}

function asText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalize(row: SourceProduct): CatalogSnapshot['products'][number] {
  const id = asText(row?.id);
  const name = asText(row?.name);
  if (!id || !name) throw new Error('MoySklad returned a product without an ID or name');

  const category = asText(row.category)?.split('/').map(part => part.trim()).filter(Boolean) ?? [];
  const currency = asText(row.currency);
  const stock = typeof row.stock === 'number' && Number.isFinite(row.stock) ? row.stock : null;
  const price = typeof row.price === 'number' && Number.isFinite(row.price) && row.price >= 0 ? row.price : null;

  return {
    id,
    name,
    category,
    section: sectionByName.get(category[0]) ?? 'other',
    price,
    currency: currency?.toLowerCase() === 'б. руб' ? 'BYN' : currency,
    inStock: row.available === false ? false : stock === null ? null : stock > 0,
    lowStock: stock === 1,
    image: getProductImageUrl(row.imageURLMiniature) ?? getProductImageUrl(row.imageURL),
  };
}

class TemporarySourceError extends Error {}

async function requestPage(endpoint: string, offset: number, signal: AbortSignal) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({ limit: String(limit), offset: String(offset) }).toString();
  const response = await fetch(url, {
    cache: 'no-store',
    redirect: 'error',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(18_000)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    const message = `MoySklad returned HTTP ${response.status}`;
    if (response.status >= 500) throw new TemporarySourceError(message);
    throw new Error(message);
  }
  const payload = await response.json() as { size?: unknown; products?: unknown };
  if (typeof payload?.size !== 'number' || !Number.isSafeInteger(payload.size) || payload.size < 0 || !Array.isArray(payload.products)) {
    throw new Error('MoySklad returned an unexpected catalog format');
  }
  return { size: payload.size, products: payload.products as SourceProduct[] };
}

// Retry only a slow or unavailable page, keeping the overall sync deadline.
async function getPage(endpoint: string, offset: number, signal: AbortSignal) {
  try {
    return await requestPage(endpoint, offset, signal);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    if (signal.aborted || !(timedOut || error instanceof TemporarySourceError || error instanceof TypeError)) throw error;
    await wait(500, undefined, { signal });
    return requestPage(endpoint, offset, signal);
  }
}

export async function fetchCatalog(): Promise<CatalogSnapshot> {
  const endpoint = sourceEndpoint();
  const signal = AbortSignal.timeout(48_000);
  const first = await getPage(endpoint, 0, signal);
  const products = first.products.map(normalize);
  for (let offset = limit; offset < first.size; offset += limit * batchSize) {
    const offsets = Array.from({ length: Math.min(batchSize, Math.ceil((first.size - offset) / limit)) }, (_, index) => offset + index * limit);
    const pages = await Promise.all(offsets.map(pageOffset => getPage(endpoint, pageOffset, signal)));
    for (const page of pages) {
      if (page.size !== first.size) throw new Error('MoySklad catalog changed during sync');
      products.push(...page.products.map(normalize));
    }
  }
  if (!products.length) throw new Error('MoySklad returned an empty catalog');
  if (products.length !== first.size || new Set(products.map(product => product.id)).size !== first.size) {
    throw new Error('MoySklad catalog was incomplete or contained duplicate products');
  }
  return { updatedAt: new Date().toISOString(), products };
}
