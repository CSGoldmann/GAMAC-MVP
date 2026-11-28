import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { DemoBanner, SiteFooter } from '@/components/chrome';

export const metadata: Metadata = {
  title: { default: 'HortiNexo · Productor', template: '%s · HortiNexo Productor' },
  description: 'Web del productor de HortiNexo (nombre provisional), GAMAC. Entorno de demostración con datos ficticios.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#2F6B3A',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-CL">
      <body className="flex min-h-screen flex-col">
        <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-4 focus:py-2">
          Saltar al contenido
        </a>
        <DemoBanner />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
