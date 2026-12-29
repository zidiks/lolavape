import { getProductImageUrl } from '../../../lib/product-image';

const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);

export async function GET(request: Request) {
  const url = getProductImageUrl(new URL(request.url).searchParams.get('url'));
  if (!url) return new Response(null, { status: 400 });

  try {
    const upstream = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8_000) });
    const type = upstream.headers.get('Content-Type')?.split(';')[0] ?? '';
    if (!upstream.ok || !imageTypes.has(type)) {
      await upstream.body?.cancel();
      return new Response(null, { status: 404 });
    }
    return new Response(upstream.body, {
      headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400, s-maxage=604800', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
