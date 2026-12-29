import 'server-only';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BlobNotFoundError, get, head, put } from '@vercel/blob';
import type { Catalog, CatalogSnapshot } from './catalog-types';
import { fetchCatalog } from './moysklad';
import { defaultCatalog, validatePrices } from './pricing';

const sourcePath = 'catalog-v1.json';
const publishedPath = 'storefront-v1.json';
const localDirectory = join(process.cwd(), '.cache');
let pendingRefresh: Promise<CatalogSnapshot> | undefined;

function useBlob() {
  if (process.env.BLOB_READ_WRITE_TOKEN) return true;
  if (process.env.VERCEL) throw new Error('BLOB_READ_WRITE_TOKEN is missing');
  return false;
}

type Stored<T> = { etag: string; value: T };

async function readJson<T>(path: string, previous?: Stored<T>): Promise<Stored<T> | null> {
  if (useBlob()) {
    const blob = await get(path, {
      access: 'private', useCache: false, ifNoneMatch: previous?.etag,
      abortSignal: AbortSignal.timeout(8_000),
    });
    if (!blob) return null;
    if (blob.statusCode === 304 && previous) return previous;
    return { value: await new Response(blob.stream).json() as T, etag: blob.blob.etag };
  }
  try {
    return { value: JSON.parse(await readFile(join(localDirectory, path), 'utf8')) as T, etag: '' };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function version(path: string): Promise<string | undefined> {
  if (!useBlob()) return;
  try {
    // The metadata endpoint supplies a strong ETag for conditional writes.
    return (await head(path, { abortSignal: AbortSignal.timeout(8_000) })).etag;
  } catch (error) {
    if (error instanceof BlobNotFoundError) return undefined;
    throw error;
  }
}

async function writeJson(path: string, data: CatalogSnapshot | Catalog, previousVersion?: string) {
  const payload = JSON.stringify(data);
  if (useBlob()) {
    await put(path, payload, {
      access: 'private', contentType: 'application/json', addRandomSuffix: false,
      cacheControlMaxAge: 60, ifMatch: previousVersion, abortSignal: AbortSignal.timeout(8_000),
    });
  } else {
    await mkdir(localDirectory, { recursive: true });
    const target = join(localDirectory, path);
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, payload);
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  }
}

export function sameHour(updatedAt: string, now = Date.now()) {
  return Math.floor(Date.parse(updatedAt) / 3_600_000) === Math.floor(now / 3_600_000);
}

// The Apps Script timer retries every five minutes. Only the first successful
// check in each UTC hour downloads the catalog, including after a missed run.
export async function sourceCatalog(refresh = false): Promise<CatalogSnapshot> {
  const current = (await readJson<CatalogSnapshot>(sourcePath))?.value;
  if (current && (!refresh || sameHour(current.updatedAt))) return current;
  if (!pendingRefresh) {
    pendingRefresh = (async () => {
      const previousVersion = await version(sourcePath);
      if (previousVersion) {
        const latest = (await readJson<CatalogSnapshot>(sourcePath))?.value;
        if (latest && sameHour(latest.updatedAt)) return latest;
      }
      const snapshot = await fetchCatalog();
      try {
        await writeJson(sourcePath, snapshot, previousVersion);
      } catch (error) {
        if (useBlob() && await version(sourcePath) !== previousVersion) {
          const winner = await readJson<CatalogSnapshot>(sourcePath);
          if (winner) return winner.value;
        }
        throw error;
      }
      return snapshot;
    })().finally(() => { pendingRefresh = undefined; });
  }
  return pendingRefresh;
}

export async function publishPrices(input: { sourceUpdatedAt?: unknown; rules?: unknown; rows?: unknown }) {
  const previousVersion = await version(publishedPath);
  const source = await sourceCatalog();
  if (source.updatedAt !== input.sourceUpdatedAt) return null;
  const catalog = validatePrices(source, input);
  await writeJson(publishedPath, catalog, previousVersion);
  return { updatedAt: catalog.updatedAt, products: catalog.products.length };
}

// Once Sheets has published a catalog, later imports stay private until the
// sheet has recalculated and the backend has checked every resulting price.
let published: Stored<Catalog> | undefined;

export async function getCatalog(): Promise<Catalog> {
  const latest = await readJson<Catalog>(publishedPath, published);
  if (latest) {
    published = latest;
    return latest.value;
  }
  if (published) return published.value;
  return defaultCatalog(await sourceCatalog());
}

export async function getCatalogVersion() {
  return (await getCatalog()).updatedAt;
}
