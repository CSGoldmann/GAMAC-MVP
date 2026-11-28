import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'HortiNexo · Empresas compradoras', template: '%s · HortiNexo Empresas' },
  description: 'Portal de empresas compradoras de HortiNexo (nombre provisional), de GAMAC. Entorno de demostración.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#2F6B3A',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-CL">
      <body className="min-h-screen antialiased">
        <a
          href="#contenido"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-3 focus:font-semibold focus:shadow"
        >
          Saltar al contenido
        </a>
        <div role="note" className="bg-tomato px-4 py-2 text-center text-sm font-semibold text-white">
          Entorno de demostración — datos ficticios
        </div>
        <div className="flex min-h-[calc(100vh-2.25rem)] flex-col">
          {children}
          <footer className="mt-auto border-t border-line bg-surface px-4 py-6 text-sm text-ink-2">
            <div className="mx-auto flex max-w-6xl flex-col gap-1 sm:flex-row sm:justify-between">
              <p>
                <span className="font-semibold text-ink">HortiNexo</span> (nombre provisional) · un proyecto de GAMAC
              </p>
              <p>Portal de empresas compradoras · MVP académico con datos ficticios</p>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
