import type { Metadata } from 'next';
import '@fontsource-variable/manrope';
import './globals.css';

export const metadata: Metadata = {
  title: 'LoLaVape — каталог',
  description: 'Каталог LoLaVape. Цены в BYN и наличие товаров.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body id="top">{children}</body>
    </html>
  );
}
