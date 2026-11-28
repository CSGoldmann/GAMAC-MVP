'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface NavItem {
  href: string;
  label: string;
  badge?: number;
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname() ?? '';
  return (
    <ul className="flex flex-col gap-1">
      {items.map((it) => {
        const active = isActive(pathname, it.href);
        return (
          <li key={it.href}>
            <Link
              href={it.href}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 py-2 font-semibold no-underline ${
                active ? 'bg-leaf text-white' : 'text-ink hover:bg-leaf-soft'
              }`}
            >
              <span>{it.label}</span>
              {it.badge ? (
                <span className={`rounded-full px-2 text-sm ${active ? 'bg-white text-leaf' : 'bg-warning-soft text-ink border border-warning'}`}>
                  {it.badge}
                  <span className="sr-only"> pendientes</span>
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
