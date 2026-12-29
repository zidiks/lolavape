'use client';

import {
  ArrowDown, ArrowDownUp, ArrowUpRight, Boxes, ChevronDown, Cigarette, Droplet,
  Grid2X2, Package, RefreshCw, Search, SearchX, Send, Smartphone, X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { sections, telegram, type Catalog as CatalogData, type Product, type Section } from '../lib/catalog-types';

const icons = { all: Grid2X2, liquids: Droplet, devices: Smartphone, disposables: Cigarette, accessories: Boxes, pouches: Package, other: Package };
const labels = new Map<string, string>([...sections.map(section => [section.id, section.label] as const), ['other', 'Другое']]);
const filters = [{ id: 'all', label: 'Все товары' }, ...sections, { id: 'other', label: 'Другое' }] as const;
const pageSize = 24;
const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
const digits = new Intl.NumberFormat('ru-BY');
const money = new Intl.NumberFormat('ru-BY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormatter = new Intl.DateTimeFormat('ru-BY', { timeZone: 'Europe/Minsk', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const plural = new Intl.PluralRules('ru');
const productNoun = { one: 'товар', few: 'товара', many: 'товаров', other: 'товаров' };
const stockLabels = { available: 'В наличии', low: 'Мало', unavailable: 'Нет в наличии', unknown: 'Наличие уточняется' };

type CategoryFilter = Section | 'all';
type Sort = 'default' | 'price-up' | 'price-down' | 'name';

function normalizeSearch(value: string) {
  return value.toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
}

function getPrice(product: Product) {
  if (product.price === null) return 'Цена по запросу';
  return money.format(product.price);
}

function ProductPhoto({ product, eager = false }: { product: Product; eager?: boolean }) {
  const [unavailable, setUnavailable] = useState(false);
  const Icon = icons[product.section];
  return product.image && !unavailable ? (
    <img src={`/api/product-image?${new URLSearchParams({ url: product.image })}`} alt=""
      loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setUnavailable(true)} />
  ) : <Icon className="photo-placeholder" size={37} strokeWidth={1.5} aria-hidden="true" />;
}

function Stock({ status }: { status: Product['stockStatus'] }) {
  return <span className={`stock stock-${status}`}><i aria-hidden="true" />{stockLabels[status]}</span>;
}

function Price({ product }: { product: Product }) {
  return <span className={`price${product.price === null ? ' price-missing' : ''}`}>
    {getPrice(product)}{product.price !== null && product.currency && <small>{product.currency}</small>}
  </span>;
}

function ProductCard({ product, onOpen, eager }: { product: Product; onOpen: () => void; eager: boolean }) {
  return (
    <article className="product-card">
      <button type="button" className="product-open" onClick={onOpen} aria-label={`Подробнее: ${product.name}`}>
        <span className="product-photo">
          <ProductPhoto product={product} eager={eager} />
          <span className="product-arrow"><ArrowUpRight size={16} aria-hidden="true" /></span>
        </span>
        <span className="product-copy">
          <span className="product-category">{labels.get(product.section)}{product.category.length > 1 ? ` · ${product.category[1]}` : ''}</span>
          <span className="product-name">{product.name}</span>
          <span className="product-meta"><Price product={product} /><Stock status={product.stockStatus} /></span>
        </span>
      </button>
    </article>
  );
}

function ProductDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} className="product-dialog" aria-labelledby="product-title" onClose={onClose}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="dialog-inner">
        <button className="icon-button dialog-close" type="button" aria-label="Закрыть карточку" onClick={() => dialog.current?.close()} autoFocus><X size={21} /></button>
        <div className="dialog-image"><ProductPhoto product={product} eager /></div>
        <div className="dialog-main">
          <p className="product-category">{[labels.get(product.section), ...product.category.slice(1)].join(' / ')}</p>
          <h2 id="product-title">{product.name}</h2>
          <div className="dialog-price"><Price product={product} /><Stock status={product.stockStatus} /></div>
          <a className="telegram-link dialog-contact" href={telegram} target="_blank" rel="noreferrer"><Send size={17} aria-hidden="true" /> Уточнить в Telegram</a>
        </div>
      </div>
    </dialog>
  );
}

export function ReloadCatalogButton() {
  return <button className="secondary-button" type="button" onClick={() => window.location.reload()}>Обновить страницу</button>;
}

function useCatalogUpdates(updatedAt: string) {
  const router = useRouter();
  useEffect(() => {
    let active: AbortController | undefined;
    async function checkVersion() {
      if (document.hidden) {
        active?.abort();
        return;
      }
      if (active && !active.signal.aborted) return;
      const request = new AbortController();
      active = request;
      const timeout = window.setTimeout(() => request.abort(), 9_000);
      try {
        const response = await fetch('/api/catalog-version', { signal: request.signal });
        if (!response.ok) return;
        const version = await response.json();
        // A CDN edge can still have a version older than the initial page.
        if (!request.signal.aborted && Date.parse(version.updatedAt) > Date.parse(updatedAt)) {
          router.refresh();
        }
      } catch {
        // Keep the current catalog until the next successful check.
      } finally {
        window.clearTimeout(timeout);
        if (active === request) active = undefined;
      }
    }

    const timer = window.setInterval(checkVersion, 10_000);
    document.addEventListener('visibilitychange', checkVersion);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', checkVersion);
      active?.abort();
    };
  }, [router, updatedAt]);
}

export function Catalog({ catalog }: { catalog: CatalogData }) {
  useCatalogUpdates(catalog.updatedAt);
  const [section, setSection] = useState<CategoryFilter>('all');
  const [group, setGroup] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('default');
  const [shown, setShown] = useState(pageSize);
  const [openedId, setOpenedId] = useState<string | null>(null);
  const opened = openedId && catalog.products.find(product => product.id === openedId);
  const search = useRef<HTMLInputElement>(null);

  const groups = useMemo(() => {
    const grouped = new Map<Section, Product[]>();
    for (const product of catalog.products) {
      const existing = grouped.get(product.section);
      if (existing) existing.push(product);
      else grouped.set(product.section, [product]);
    }
    return grouped;
  }, [catalog.products]);

  const allProducts = useMemo(() => {
    const columns = filters.slice(1).map(filter => groups.get(filter.id as Section) ?? []);
    const count = Math.max(...columns.map(column => column.length));
    return Array.from({ length: count }, (_, index) => columns.flatMap(column => column[index] ? [column[index]] : [])).flat();
  }, [groups]);

  const sectionProducts = section === 'all' ? allProducts : groups.get(section) ?? [];
  const subgroups = useMemo(() => {
    if (section === 'all') return [];
    return [...new Set(sectionProducts.map(product => product.category[1]).filter(Boolean))].sort(collator.compare);
  }, [section, sectionProducts]);

  const results = useMemo(() => {
    const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
    const matches = sectionProducts.filter(product => {
      if (group && product.category[1] !== group) return false;
      if (!terms.length) return true;
      const searchable = normalizeSearch([product.name, labels.get(product.section), ...product.category].join(' '));
      return terms.every(term => searchable.includes(term));
    });
    if (sort === 'name') matches.sort((a, b) => collator.compare(a.name, b.name));
    if (sort === 'price-up') matches.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
    if (sort === 'price-down') matches.sort((a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity));
    return matches;
  }, [sectionProducts, query, sort, group]);

  function resetFilters() {
    setQuery('');
    setGroup('');
    setSection('all');
    setSort('default');
    setShown(pageSize);
  }

  return (
    <section className="catalog" id="catalog" aria-labelledby="page-title">
      <div className="catalog-status">
        <div className="last-updated" title="Время последнего успешного обновления по Минску">
          <RefreshCw size={14} aria-hidden="true" />
          <span>Обновлено <time dateTime={catalog.updatedAt}>{dateFormatter.format(new Date(catalog.updatedAt))}</time></span>
        </div>
      </div>
      <div className="category-strip" aria-label="Разделы каталога">
        {filters.map(filter => {
          const count = filter.id === 'all' ? catalog.products.length : groups.get(filter.id)?.length ?? 0;
          if (filter.id === 'other' && !count) return null;
          const Icon = icons[filter.id];
          return (
            <button type="button" className="category-button" aria-pressed={section === filter.id} key={filter.id}
              onClick={() => { setSection(filter.id); setGroup(''); setShown(pageSize); }}>
              <span className="category-icon"><Icon size={20} strokeWidth={1.85} aria-hidden="true" /></span>
              <span className="category-text"><strong>{filter.label}</strong><span>{digits.format(count)}</span></span>
            </button>
          );
        })}
      </div>
      <div className="toolbar">
        <div className="search-field">
          <Search size={20} aria-hidden="true" />
          <input ref={search} type="search" value={query} aria-label="Поиск по каталогу" placeholder="Поиск по названию, бренду или вкусу"
            onChange={event => { setQuery(event.target.value); setShown(pageSize); }} />
          {query && <button className="icon-button clear-search" type="button" aria-label="Очистить поиск" onClick={() => { setQuery(''); setShown(pageSize); search.current?.focus(); }}><X size={17} /></button>}
        </div>
        {subgroups.length > 1 && <label className="select-control brand-control">
          <select aria-label={section === 'liquids' ? 'Бренд' : 'Подраздел'} value={group} onChange={event => { setGroup(event.target.value); setShown(pageSize); }}>
            <option value="">{section === 'liquids' ? 'Все бренды' : 'Все подразделы'}</option>
            {subgroups.map(name => <option value={name} key={name}>{name}</option>)}
          </select><ChevronDown size={16} aria-hidden="true" />
        </label>}
      </div>
      <div className="results-heading">
        <p aria-live="polite" aria-atomic="true"><strong>{digits.format(results.length)}</strong> {productNoun[plural.select(results.length) as keyof typeof productNoun]}</p>
        <label className="select-control sort-control">
          <ArrowDownUp size={16} aria-hidden="true" />
          <select aria-label="Сортировка товаров" value={sort} onChange={event => { setSort(event.target.value as Sort); setShown(pageSize); }}>
            <option value="default">По умолчанию</option>
            <option value="price-up">Сначала дешевле</option>
            <option value="price-down">Сначала дороже</option>
            <option value="name">По названию</option>
          </select>
          <ChevronDown size={15} aria-hidden="true" />
        </label>
      </div>
      {results.length ? (
        <>
          <div className="product-grid">
            {results.slice(0, shown).map((product, index) => <ProductCard key={product.id} product={product} eager={index < 4} onOpen={() => setOpenedId(product.id)} />)}
          </div>
          {shown < results.length && <div className="more-results"><button className="secondary-button" type="button" onClick={() => setShown(count => count + pageSize)}>Показать ещё <ArrowDown size={17} aria-hidden="true" /></button></div>}
        </>
      ) : <div className="empty-state">
        <SearchX size={28} aria-hidden="true" /><h3>Товары не найдены</h3><p>Попробуйте изменить запрос или фильтры.</p>
        <button className="secondary-button" type="button" onClick={resetFilters}>Сбросить фильтры</button>
      </div>}
      {opened && <ProductDialog key={opened.id} product={opened} onClose={() => setOpenedId(null)} />}
    </section>
  );
}
