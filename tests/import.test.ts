import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchCatalog } from '../lib/moysklad';

process.env.MOYSKLAD_CATALOG_URL = 'https://b2b.moysklad.ru/test/catalog';

test('при временной ошибке повторно запрашивается только проблемная страница', async t => {
  const requests: number[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    const offset = Number(url.searchParams.get('offset'));
    requests.push(offset);
    if (offset > 0 && requests.length === 2) throw new DOMException('timeout', 'TimeoutError');
    const products = Array.from({ length: offset ? 1 : 100 }, (_, i) => ({
      id: String(i + offset), name: 'Товар', category: 'Жидкость', price: 8.5, stock: 1,
    }));
    return Response.json({ size: 101, products });
  });
  const result = await fetchCatalog();
  assert.equal(result.products.length, 101);
  assert.equal(result.products[100].lowStock, true);
  assert.deepEqual(requests, [0, 100, 100]);
});

test('пустой или неполный каталог не заменяет версию для покупателей', async t => {
  const responses = [{ size: 0, products: [] }, { size: 1, products: [] }];
  t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()));
  await assert.rejects(fetchCatalog(), /empty catalog/);
  await assert.rejects(fetchCatalog(), /empty catalog|incomplete/);
});
