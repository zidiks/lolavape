import { ArrowUp, Grid2X2, Package, Send, Truck } from 'lucide-react';
import { connection } from 'next/server';
import { getCatalog } from '../lib/catalog-store';
import { telegram, type Catalog as CatalogData } from '../lib/catalog-types';
import { Catalog, ReloadCatalogButton } from './catalog';

export const runtime = 'nodejs';
export const maxDuration = 90;

function Brand() {
  return (
    <a className="brand" href="#top" aria-label="LoLaVape — наверх">
      <span className="brand-mark" aria-hidden="true" />
      <span className="brand-name">LoLa<span>Vape</span></span>
    </a>
  );
}

export default async function Home() {
  await connection();
  let catalog: CatalogData | null = null;
  try {
    catalog = await getCatalog();
  } catch (error) {
    console.error('Catalog unavailable:', error instanceof Error ? error.message : 'Unknown error');
  }

  return (
    <>
      <a className="skip-link" href="#catalog">Перейти к каталогу</a>
      <header className="site-header">
        <div className="shell header-inner">
          <Brand />
          <nav className="main-nav" aria-label="Основная навигация">
            <a className="nav-primary" href="#catalog">Каталог</a>
            <a href="#delivery">Доставка</a>
            <a href="#contacts">Контакты</a>
          </nav>
          <a className="telegram-link" href={telegram} target="_blank" rel="noreferrer">
            <Send size={17} aria-hidden="true" /> Telegram
          </a>
        </div>
      </header>
      <main className="shell">
        <section className="hero" aria-labelledby="page-title">
          <h1 id="page-title">Каталог <span>LoLaVape</span></h1>
        </section>
        {catalog ? <Catalog catalog={catalog} /> : (
          <section className="catalog" id="catalog" aria-labelledby="catalog-unavailable">
            <div className="empty-state">
              <Package size={28} aria-hidden="true" />
              <h2 id="catalog-unavailable">Каталог временно недоступен</h2>
              <p>Попробуйте обновить страницу чуть позже.</p>
              <ReloadCatalogButton />
            </div>
          </section>
        )}
        <section className="information" aria-label="Доставка и контакты">
          <div className="info-panel" id="delivery">
            <span className="info-icon"><Truck size={24} aria-hidden="true" /></span>
            <div>
              <h2>Доставка</h2>
              <dl className="delivery-rates">
                <div><dt>По Минску</dt><dd>5 BYN</dd></div>
                <div><dt>За пределами МКАД</dt><dd>от 15 BYN</dd></div>
              </dl>
            </div>
          </div>
          <div className="info-panel" id="contacts">
            <span className="info-icon"><Send size={23} aria-hidden="true" /></span>
            <div>
              <h2>Контакты</h2>
              <p>Вопросы по товарам и доставке</p>
              <a href={telegram} target="_blank" rel="noreferrer">@lolaweyprodaction</a>
            </div>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <div className="shell footer-inner"><Brand /><a className="back-top" href="#top">Наверх <ArrowUp size={15} aria-hidden="true" /></a></div>
        <nav className="footer-nav" aria-label="Нижняя навигация">
          <a className="nav-primary" href="#catalog"><Grid2X2 size={20} aria-hidden="true" />Каталог</a>
          <a href="#delivery"><Truck size={20} aria-hidden="true" />Доставка</a>
          <a href="#contacts"><Send size={20} aria-hidden="true" />Контакты</a>
          <a href="#top"><ArrowUp size={20} aria-hidden="true" />Наверх</a>
        </nav>
      </footer>
    </>
  );
}
