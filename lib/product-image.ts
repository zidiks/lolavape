import 'server-only';

const paths = new Map([
  ['https://miniature-prod.moysklad.ru', /^\/miniature\/[a-f0-9-]{36}\/documentminiature\/[a-f0-9-]{36}$/i],
  ['https://tinyimage-prod.moysklad.ru', /^\/static\/tinyimage\/[a-f0-9-]{36}\/tinyimage\/[a-f0-9-]{36}\/t\.png$/i],
]);

export function getProductImageUrl(value: unknown) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash) return null;
  return paths.get(url.origin)?.test(url.pathname) ? url.href : null;
}
