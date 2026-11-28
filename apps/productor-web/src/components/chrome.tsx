import Link from 'next/link';
import { IconAlert, IconLeaf } from './icons';

/** Banner permanente del entorno de demostración. */
export function DemoBanner() {
  return (
    <div role="note" className="flex items-center justify-center gap-2 border-b-2 border-tomato bg-[#fbeae5] px-4 py-2 text-center text-sm font-semibold text-ink">
      <IconAlert size={18} className="shrink-0 text-tomato" />
      <span>Entorno de demostración — datos ficticios</span>
    </div>
  );
}

export function Brand({ subtitle = 'Productor' }: { subtitle?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-ink">
      <span className="grid size-9 place-items-center rounded-lg bg-leaf text-white">
        <IconLeaf size={22} />
      </span>
      <span className="leading-tight">
        <span className="block text-lg font-bold">HortiNexo</span>
        <span className="block text-xs font-semibold uppercase tracking-wide text-ink-muted">{subtitle}</span>
      </span>
    </span>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-line bg-surface px-4 py-6 text-sm text-ink-muted">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p>
          <strong className="text-ink">HortiNexo</strong> (nombre provisional) · un proyecto de GAMAC · MVP académico
        </p>
        <p>
          <Link href="/acerca" className="underline">
            Acerca de y privacidad
          </Link>
        </p>
      </div>
    </footer>
  );
}
