import assert from 'node:assert/strict';
import test from 'node:test';
import type { CatalogSnapshot, Section } from '../lib/catalog-types';
import { calculatePrice, defaultCatalog, defaults, PriceError, sheetCatalog, validatePrices } from '../lib/pricing';

function source(...items: [Section, number | null][]): CatalogSnapshot {
  return {
    updatedAt: '2026-04-01T03:00:00.000Z',
    products: items.map(([section, price]) => ({
      id: section, section, price, name: 'Товар', category: [], image: null, inStock: true, currency: 'BYN',
    })),
  };
}

const rules = [
  ['Жидкости', 'Ступени', '', 18, 8.5, 20, 10.5, 25],
  ['Устройства', 'Множитель', 2, '', '', '', '', ''],
  ['Одноразки', 'Множитель', 2, '', '', '', '', ''],
  ['Расходники', 'Множитель', 2, '', '', '', '', ''],
  ['Снюс', 'Фикс', '', 15, '', '', '', ''],
  ['Другое', 'Множитель', 2, '', '', '', '', ''],
];

test('границы ступеней для жидкостей входят в новую ступень', () => {
  const prices = [8.49, 8.5, 8.51, 10.49, 10.5, 10.51];
  assert.deepEqual(prices.map(price => calculatePrice(price, defaults.liquids)), [18, 20, 20, 20, 25, 25]);
});

test('в таблицу передаётся закупочная цена, витрина получает только розничную', () => {
  const data = source(['liquids', 9.5], ['devices', 14.99], ['disposables', 11.1],
    ['accessories', 3.35], ['pouches', 9], ['other', 2.01]);
  assert.deepEqual(sheetCatalog(data).products[0], ['liquids', 'Жидкости', 'Товар', 9.5, 'В наличии']);
  const expected = [20, 29.98, 22.2, 6.7, 15, 4.02];
  const rows = data.products.map(({ id }, i) => [id, '', expected[i]]);
  const initial = defaultCatalog(data);
  assert.deepEqual(initial.products.map(p => p.price), expected);
  assert.deepEqual(validatePrices(data, { rules, rows: rows.reverse() }).products, initial.products);
});

test('смена способа расчёта, порогов и множителя с округлением половины копейки вверх', () => {
  const data = source(['liquids', 8.5], ['devices', 2.01], ['pouches', 5]);
  const changed = structuredClone(rules);
  changed[0] = ['Жидкости', 'Ступени', '', 17, 9, 21, 12, 26];
  changed[1][2] = 0.5;
  changed[4] = ['Снюс', 'Множитель', 2.5, '', '', '', '', ''];
  const rows = [['liquids', '', 17], ['devices', '', 1.01], ['pouches', '', 12.5]];
  assert.deepEqual(validatePrices(data, { rules: changed.reverse(), rows }).products.map(p => p.price), [17, 1.01, 12.5]);
});

test('ручная цена привязана к ID, переживает архив и сбрасывается очисткой ячейки', () => {
  const rows = [['devices', 27.5, 27.5], ['liquids', '', 18]];
  const archived = validatePrices(source(['liquids', 8]), { rules, rows });
  assert.deepEqual(archived.products.map(p => p.id), ['liquids']);
  const returned = source(['liquids', 8], ['devices', 16]);
  assert.equal(validatePrices(returned, { rules, rows }).products[1].price, 27.5);
  rows[0] = ['devices', '', 32];
  assert.equal(validatePrices(returned, { rules, rows }).products[1].price, 32);
});

test('без закупочной цены работают только фикс и ручная цена', () => {
  const data = source(['liquids', null], ['devices', null], ['pouches', null], ['other', null]);
  const rows = [['liquids', '', ''], ['devices', null, null], ['pouches', '', 15], ['other', 6, 6]];
  assert.deepEqual(validatePrices(data, { rules, rows }).products.map(p => p.price), [null, null, 15, 6]);
});

test('неполные, повторяющиеся или ошибочные правила отклоняются целиком', () => {
  const data = source(['devices', 10]);
  const check = (rules: unknown) => validatePrices(data, { rules, rows: [['devices', '', 20]] });
  assert.throws(() => check(rules.slice(1)), PriceError);
  assert.throws(() => check([...rules.slice(0, -1), rules[0]]), PriceError);
  for (const [row, col, value] of [[0, 4, 10.5], [0, 6, 8], [1, 2, 11], [4, 3, ''], [5, 1, 'Ошибка']] as const) {
    const invalid = structuredClone(rules);
    invalid[row][col] = value;
    assert.throws(() => check(invalid), PriceError);
  }
});

test('нельзя опубликовать неверные ID, ручные цены и итоги, расходящиеся с правилом', () => {
  const data = source(['devices', 10]);
  const reject = (rows: unknown[]) => assert.throws(() => validatePrices(data, { rules, rows }), PriceError);
  reject([]);
  reject([['unknown', '', 20]]);
  reject([['devices', '', 20], ['devices', '', 20]]);
  reject([['devices', '', 19]]);
  reject([['devices', 17, 20]]);
  for (const value of [0, -1, 0.001, 10_000, NaN, Infinity, '20', '#REF!']) {
    reject([['devices', value, value]]);
    reject([['devices', '', value]]);
  }
});
