import { timingSafeEqual } from 'node:crypto';
import { sourceCatalog } from '../../../../lib/catalog-store';

export const runtime = 'nodejs';
export const maxDuration = 90;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response('Cron secret is missing', { status: 503 });

  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(request.headers.get('authorization') ?? '');
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return new Response('Unauthorized', { status: 401 });
  }

  try {
    const catalog = await sourceCatalog(true);
    return Response.json({ updatedAt: catalog.updatedAt, products: catalog.products.length });
  } catch (error) {
    console.error('Catalog sync failed:', error instanceof Error ? error.message : 'Unknown error');
    return new Response('Catalog sync failed', { status: 502 });
  }
}
