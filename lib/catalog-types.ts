export const sections = [
  { id: 'liquids', label: 'Жидкости', source: 'Жидкость' },
  { id: 'devices', label: 'Устройства', source: 'Устройства' },
  { id: 'disposables', label: 'Одноразки', source: 'Одноразки' },
  { id: 'accessories', label: 'Расходники', source: 'Расходники' },
  { id: 'pouches', label: 'Снюс', source: 'Снюс' },
] as const;

export type Section = (typeof sections)[number]['id'] | 'other';

export type Product = {
  id: string;
  name: string;
  section: Section;
  category: string[];
  price: number | null;
  currency: string | null;
  stockStatus: 'available' | 'low' | 'unavailable' | 'unknown';
  image: string | null;
};

export type Catalog = {
  updatedAt: string;
  products: Product[];
};

export type CatalogSnapshot = {
  updatedAt: string;
  products: Array<Omit<Product, 'stockStatus'> & { inStock: boolean | null; lowStock?: boolean }>;
};

export const telegram = 'https://t.me/lolaweyprodaction';
