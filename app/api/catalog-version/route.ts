import { getCatalogVersion } from '../../../lib/catalog-store';

export async function GET() {
  try {
    const updatedAt = await getCatalogVersion();
    return Response.json({ updatedAt }, {
      headers: {
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'Vercel-CDN-Cache-Control': 'public, s-maxage=5',
      },
    });
  } catch {
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
