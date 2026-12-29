import { sections, type Catalog, type CatalogSnapshot, type Section } from './catalog-types';

type GroupRule =
  | { method: 'Множитель'; factor: number }
  | { method: 'Фикс'; price: number }
  | { method: 'Ступени'; price: number; from2: number; price2: number; from3: number; price3: number };

const groups = [...sections, { id: 'other', label: 'Другое' }] as const;
const labels = new Map(groups.map(({ id, label }) => [id, label]));
const double: GroupRule = { method: 'Множитель', factor: 2 };
export const defaults: Record<Section, GroupRule> = {
  liquids: { method: 'Ступени', price: 18, from2: 8.5, price2: 20, from3: 10.5, price3: 25 },
  devices: double, disposables: double, accessories: double, other: double,
  pouches: { method: 'Фикс', price: 15 },
};

export class PriceError extends Error {}

function blank(value: unknown) {
  return value == null || value === '';
}

function amount(value: unknown, cell: string, limit = 9999.99): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.01 || value > limit ||
      Math.abs(Math.round(value * 100) - value * 100) > 1e-7) {
    throw new PriceError(`${cell} — введите число от 0,01 до ${limit} с точностью до сотых.`);
  }
  return value;
}

function readRules(input: unknown): Record<Section, GroupRule> {
  if (!Array.isArray(input) || input.length !== groups.length) throw new PriceError('Проверьте группы на листе «Правила».');
  const rules = { ...defaults };
  const seen = new Set<string>();
  input.forEach((row, i) => {
    const group = groups.find(item => item.label === row?.[0]);
    if (!Array.isArray(row) || row.length !== 8 || !group || seen.has(group.id)) {
      throw new PriceError(`Проверьте строку ${i + 2} на листе «Правила».`);
    }
    seen.add(group.id);
    const get = (column: number) => amount(row[column], `Правила!${'ABCDEFGH'[column]}${i + 2}`, column === 2 ? 10 : undefined);
    for (let col = 2; col < 8; col++) if (!blank(row[col])) get(col);
    const method = row[1];
    if (method === 'Множитель') rules[group.id] = { method, factor: get(2) };
    else if (method === 'Фикс') rules[group.id] = { method, price: get(3) };
    else if (method === 'Ступени') {
      if (get(4) >= get(6)) throw new PriceError(`Правила!E${i + 2} должно быть меньше G${i + 2}.`);
      rules[group.id] = { method, price: get(3), from2: get(4), price2: get(5), from3: get(6), price3: get(7) };
    } else throw new PriceError(`Выберите способ расчёта в Правила!B${i + 2}.`);
  });
  return rules;
}

export function calculatePrice(source: number | null, rule: GroupRule): number | null {
  if (rule.method === 'Фикс') return rule.price;
  if (source === null) return null;
  if (rule.method === 'Ступени') {
    return source < rule.from2 ? rule.price : source < rule.from3 ? rule.price2 : rule.price3;
  }
  // Factor and source are expressed in hundredths. Round once, to whole kopecks.
  return Math.round(Math.round(source * 100) * Math.round(rule.factor * 100) / 100) / 100;
}

export function sheetCatalog(source: CatalogSnapshot) {
  return {
    sourceUpdatedAt: source.updatedAt,
    products: source.products.map(p => [
      p.id, labels.get(p.section), p.name, p.price,
      p.inStock === true ? (p.lowStock ? 'Мало' : 'В наличии') : p.inStock === false ? 'Нет в наличии' : 'Уточняется',
    ]),
  };
}

function storefront(source: CatalogSnapshot, updatedAt: string, priceOf: (p: CatalogSnapshot['products'][number]) => number | null): Catalog {
  return {
    updatedAt,
    products: source.products.map(p => ({
      id: p.id, name: p.name, section: p.section, category: p.category, image: p.image,
      price: priceOf(p), currency: p.currency ?? 'BYN',
      stockStatus: p.inStock === true ? (p.lowStock ? 'low' : 'available') : p.inStock === false ? 'unavailable' : 'unknown',
    })),
  };
}

export function defaultCatalog(source: CatalogSnapshot) {
  return storefront(source, source.updatedAt, p => calculatePrice(p.price, defaults[p.section]));
}

// Validate the entire spreadsheet before publishing anything. Archived IDs are
// kept in Sheets only, so a returning product retains its operator override.
export function validatePrices(source: CatalogSnapshot, input: { rules?: unknown; rows?: unknown }): Catalog {
  const rules = readRules(input.rules);
  if (!Array.isArray(input.rows) || input.rows.length < source.products.length) {
    throw new PriceError('Неполный список товаров. Запустите синхронизацию из меню LoLaVape.');
  }
  const rows = new Map<string, { manual: number | null; final: unknown; index: number }>();
  input.rows.forEach((row, i) => {
    if (!Array.isArray(row) || row.length !== 3 || typeof row[0] !== 'string' || !row[0] || rows.has(row[0])) {
      throw new PriceError(`Проверьте идентификатор товара в строке ${i + 2}.`);
    }
    const manual = blank(row[1]) ? null : amount(row[1], `Товары!E${i + 2}`);
    rows.set(row[0], { manual, final: row[2], index: i + 2 });
  });
  return storefront(source, new Date().toISOString(), p => {
    const row = rows.get(p.id);
    if (!row) throw new PriceError('Список товаров изменился. Запустите синхронизацию из меню LoLaVape.');
    const expected = row.manual ?? calculatePrice(p.price, rules[p.section]);
    const cell = `Товары!F${row.index}`;
    const final = blank(row.final) ? null : amount(row.final, cell);
    if (expected !== final) throw new PriceError(`Проверьте формулу и цену в ${cell}. Итог не совпадает с правилом.`);
    return final;
  });
}
