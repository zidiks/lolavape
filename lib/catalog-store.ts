import 'server-only';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BlobNotFoundError, get, head, put } from '@vercel/blob';
import type { Catalog, CatalogSnapshot } from './catalog-types';
import { fetchCatalog } from './moysklad';

const blobPath = 'catalog-v1.json';
const localDirectory = join(process.cwd(), '.cache');
const localPath = join(localDirectory, blobPath);
const priceMultiplier = 2;
let pendingRefresh: Promise<CatalogSnapshot> | undefined;

function useBlob() {
  if (process.env.BLOB_READ_WRITE_TOKEN) return true;
  if (process.env.VERCEL) throw new Error('BLOB_READ_WRITE_TOKEN is missing');
  return false;
}

async function readSnapshot(fresh = false): Promise<CatalogSnapshot | null> {
  if (useBlob()) {
    const blob = await get(blobPath, { access: 'private', useCache: !fresh, abortSignal: AbortSignal.timeout(8_000) });
    if (!blob) return null;
    return await new Response(blob.stream).json() as CatalogSnapshot;
  }
  try {
    return JSON.parse(await readFile(localPath, 'utf8')) as CatalogSnapshot;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function readBlobVersion(): Promise<string | undefined> {
  try {
    // Blob downloads can return a weak ETag. Conditional writes need the metadata ETag.
    const metadata = await head(blobPath, { abortSignal: AbortSignal.timeout(8_000) });
    return metadata.etag;
  } catch (error) {
    if (error instanceof BlobNotFoundError) return undefined;
    throw error;
  }
}

async function writeSnapshot(catalog: CatalogSnapshot, previousVersion?: string): Promise<CatalogSnapshot> {
  const payload = JSON.stringify(catalog);
  if (useBlob()) {
    try {
      await put(blobPath, payload, {
        access: 'private',
        contentType: 'application/json',
        addRandomSuffix: false,
        cacheControlMaxAge: 60,
        ifMatch: previousVersion,
        abortSignal: AbortSignal.timeout(8_000),
      });
    } catch (error) {
      const currentVersion = await readBlobVersion();
      if (currentVersion && currentVersion !== previousVersion) {
        const current = await readSnapshot(true);
        if (current) return current;
      }
      throw error;
    }
  } else {
    await mkdir(localDirectory, { recursive: true });
    const temporaryPath = `${localPath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporaryPath, payload);
      await rename(temporaryPath, localPath);
    } finally {
      await rm(temporaryPath, { force: true });
    }
  }
  return catalog;
}

export function refreshCatalog(onlyIfMissing = false): Promise<CatalogSnapshot> {
  if (!pendingRefresh) {
    pendingRefresh = (async () => {
      const previousVersion = useBlob() ? await readBlobVersion() : undefined;
      if (onlyIfMissing) {
        const previous = await readSnapshot(true);
        if (previous) return previous;
      }
      return writeSnapshot(await fetchCatalog(), previousVersion);
    })().finally(() => { pendingRefresh = undefined; });
  }
  return pendingRefresh;
}

export async function getCatalog(): Promise<Catalog> {
  const snapshot = await readSnapshot() ?? await refreshCatalog(true);
  return {
    updatedAt: snapshot.updatedAt,
    products: snapshot.products.map(({ id, name, section, category, price, currency, inStock, lowStock, image }) => ({
      id,
      name,
      section,
      category,
      price: price === null ? null : price * priceMultiplier,
      currency,
      stockStatus: inStock === true ? (lowStock ? 'low' : 'available') : inStock === false ? 'unavailable' : 'unknown',
      image,
    })),
  };
}
