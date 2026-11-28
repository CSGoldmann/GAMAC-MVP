'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/inicio', label: 'Inicio' },
  { href: '/proveedores', label: 'Buscar proveedores' },
  { href: '/favoritos', label: 'Favoritos' },
  { href: '/solicitudes', label: 'Solicitudes' },
  { href: '/pedidos', label: 'Pedidos' },
  { href: '/cuenta', label: 'Cuenta empresarial' },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <ul className="flex gap-1 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
      {LINKS.map((l) => {
        const active = pathname === l.href || pathname.startsWith(`${l.href}/`);
        return (
          <li key={l.href} className="shrink-0">
            <Link
              href={l.href}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex min-h-[44px] items-center rounded-md px-3 font-semibold no-underline ${
                active ? 'bg-leaf text-white' : 'text-ink hover:bg-leaf-soft'
              }`}
            >
              {l.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
