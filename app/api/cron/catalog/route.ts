import { timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { sourceCatalog } from '../../../../lib/catalog-store';

export const runtime = 'nodejs';
export const maxDuration = 90;

const issuer = 'https://token.actions.githubusercontent.com';
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'));

async function authorized(request: Request) {
  const header = request.headers.get('authorization') ?? '';
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const expected = Buffer.from(`Bearer ${secret}`);
    const provided = Buffer.from(header);
    if (expected.length === provided.length && timingSafeEqual(expected, provided)) return true;
  }
  // GitHub grants this workflow a short-lived identity. No deploy credentials
  // or reusable Vercel secrets are stored in the repository or Actions.
  if (!header.startsWith('Bearer eyJ')) return false;
  try {
    const { payload } = await jwtVerify(header.slice(7), keys, {
      issuer, audience: 'lolavape-catalog', algorithms: ['RS256'], maxTokenAge: '10m',
      requiredClaims: ['exp', 'iat'],
    });
    return payload.repository_id === '1517054160' &&
      payload.workflow_ref === 'zidiks/lolavape/.github/workflows/catalog.yml@refs/heads/main' &&
      ['schedule', 'workflow_dispatch', 'push'].includes(String(payload.event_name));
  } catch {
    return false;
  }
}

export async function GET(request: Request) {
  if (!await authorized(request)) return new Response('Unauthorized', { status: 401 });
  try {
    const catalog = await sourceCatalog(true);
    return Response.json({ updatedAt: catalog.updatedAt, products: catalog.products.length },
      { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Catalog sync failed:', error instanceof Error ? error.message : 'Unknown error');
    return new Response('Catalog sync failed', { status: 502 });
  }
}
