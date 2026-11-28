import Link from 'next/link';
import { IconLeaf } from './icons';

export function Brand({ href = '/inicio' }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex min-h-[44px] items-center gap-2 text-ink no-underline">
      <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-leaf text-white">
        <IconLeaf size={22} />
      </span>
      <span className="leading-tight">
        <span className="block text-lg font-bold">HortiNexo</span>
        <span className="block text-xs font-semibold uppercase tracking-wide text-ink-2">Empresas compradoras</span>
      </span>
    </Link>
  );
}

/** Encabezado simple para páginas fuera del área privada. */
export function SimpleHeader() {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-6xl items-center px-4 py-3">
        <Brand href="/login" />
      </div>
    </header>
  );
}
