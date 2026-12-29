import assert from 'node:assert/strict';
import test from 'node:test';
import { sameHour } from '../lib/catalog-store';
import { GET, POST } from '../app/api/pricing/route';

test('источник обновляется один раз за календарный час, в том числе в полночь', () => {
  const hour = Date.parse('2026-04-02T00:00:00Z');
  assert.equal(sameHour('2026-04-01T23:59:59Z', hour), false);
  assert.equal(sameHour('2026-04-02T00:00:03Z', hour + 3599999), true);
  assert.equal(sameHour('2026-04-02T00:00:03Z', hour + 3600000), false);
  assert.equal(sameHour('invalid', hour), false);
});

test('выгрузка и публикация доступны только с ключом привязанной таблицы', async () => {
  process.env.PRICING_SHEET_ID = 'test-sheet';
  process.env.PRICING_SYNC_SECRET = 'test-only';
  const url = 'http://localhost/api/pricing';
  for (const [sheet, key] of [['', ''], ['test-sheet', 'bad-token'], ['other-sheet', 'test-only']]) {
    const headers = { authorization: 'Bearer ' + key, 'X-Spreadsheet-Id': sheet };
    assert.equal((await GET(new Request(url, { headers }))).status, 401);
    assert.equal((await POST(new Request(url, { headers, method: 'POST' }))).status, 401);
  }
  const headers = { authorization: 'Bearer test-only', 'X-Spreadsheet-Id': 'test-sheet', 'Content-Type': 'application/json' };
  const invalid = await POST(new Request(url, { method: 'POST', headers, body: '{}' }));
  assert.equal(invalid.status, 400);
  assert.equal(invalid.headers.get('cache-control'), 'private, no-store');
});

test('маршрут импорта отклоняет запросы без авторизации', async () => {
  const cron = await import('../app/api/cron/catalog/route');
  process.env.CRON_SECRET = 'test-secret';
  for (const token of ['', 'Bearer not-allowed', 'Bearer eyJ.bad.token']) {
    const request = new Request('http://localhost/api/cron/catalog', { headers: { authorization: token } });
    assert.equal((await cron.GET(request)).status, 401);
  }
});
