import { timingSafeEqual } from 'node:crypto';
import { publishPrices, sourceCatalog } from '../../../lib/catalog-store';
import { PriceError, sheetCatalog } from '../../../lib/pricing';

export const runtime = 'nodejs';
export const maxDuration = 90;

function authorized(request: Request) {
  const secret = process.env.PRICING_SYNC_SECRET;
  const sheet = process.env.PRICING_SHEET_ID;
  if (!secret || !sheet || request.headers.get('x-spreadsheet-id') !== sheet) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(request.headers.get('authorization') ?? '');
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

const headers = { 'Cache-Control': 'private, no-store' };
function error(status: number, message: string) {
  return Response.json({ error: message }, { status, headers });
}

export async function GET(request: Request) {
  if (!authorized(request)) return error(401, 'Нет доступа к синхронизации.');
  try {
    const source = await sourceCatalog(request.headers.get('x-refresh-source') === '1');
    if (new URL(request.url).searchParams.get('since') === source.updatedAt) {
      return new Response(null, { status: 204, headers });
    }
    return Response.json(sheetCatalog(source), { headers });
  } catch {
    return error(502, 'Не удалось получить каталог. Повторим при следующей проверке.');
  }
}

export async function POST(request: Request) {
  if (!authorized(request)) return error(401, 'Нет доступа к синхронизации.');
  if (!request.headers.get('content-type')?.startsWith('application/json')) return error(415, 'Ожидался JSON.');
  const input = await request.json().catch(() => null);
  if (typeof input?.sourceUpdatedAt !== 'string') return error(400, 'Не указана версия каталога.');
  try {
    const result = await publishPrices(input);
    if (!result) return error(409, 'Источник обновился. Автоматический повтор в течение пяти минут.');
    return Response.json(result, { headers });
  } catch (err) {
    if (err instanceof PriceError) return error(422, err.message);
    return error(502, 'Не удалось сохранить каталог. Повторим при следующей проверке.');
  }
}
