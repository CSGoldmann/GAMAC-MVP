import type { ReactNode } from 'react';
import { Brand } from '@/components/chrome';
import { NavLinks, type NavItem } from '@/components/nav';
import { SessionProvider } from '@/components/session-provider';
import { buttonClass } from '@/components/ui';
import { SelectInput } from '@/components/form';
import { getSession } from '@/lib/session';
import { countOpenConflicts } from '@/lib/data/conflicts';
import { ROLE_LABELS } from '@/lib/labels';
import { selectOrganization, signOut } from '../actions';

// D13: páginas privadas siempre dinámicas, sin caché compartida.
export const dynamic = 'force-dynamic';

function SignOutButton() {
  return (
    <form action={signOut}>
      <button type="submit" className={buttonClass('secondary')}>
        Cerrar sesión
      </button>
    </form>
  );
}

export default async function PrivateLayout({ children }: { children: ReactNode }) {
  const s = await getSession();

  if (s.kind !== 'ready') {
    return (
      <>
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
            <Brand />
            <SignOutButton />
          </div>
        </header>
        <main id="contenido" className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
          {children}
        </main>
      </>
    );
  }

  const { org, orgs, ctx } = s;
  const openConflicts = await countOpenConflicts(s.sb, org.organization_id);
  const items: NavItem[] = [
    { href: '/inicio', label: 'Inicio' },
    { href: '/registros', label: 'Ventas y gastos' },
    { href: '/cuentas', label: 'Cuentas pendientes' },
    { href: '/contactos', label: 'Contactos' },
    { href: '/revision', label: 'Requiere revisión', badge: openConflicts },
    { href: '/inventario', label: 'Cosechas e inventario' },
    { href: '/perfil', label: 'Perfil comercial' },
    { href: '/oportunidades', label: 'Oportunidades' },
    { href: '/pedidos', label: 'Pedidos' },
    { href: '/referencias', label: 'Referencias ODEPA' },
    { href: '/calculadora', label: 'Calculadora de precio' },
    ...(s.isOwner ? [{ href: '/exportar', label: 'Exportar' }] : []),
  ];

  return (
    <SessionProvider
      value={{
        userId: ctx.user.id,
        organizationId: org.organization_id,
        organizationName: org.name,
        role: org.role,
        canWrite: s.canWrite,
        isOwner: s.isOwner,
        inventoryEnabled: org.inventory_enabled,
      }}
    >
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between">
          <Brand />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <div className="text-sm">
              <p className="font-semibold text-ink">{org.name}</p>
              <p className="text-ink-muted">
                {ctx.user.email ?? 'Usuario'} · Rol: <strong className="text-ink">{ROLE_LABELS[org.role] ?? org.role}</strong>
              </p>
            </div>
            {orgs.length > 1 ? (
              <form action={selectOrganization} className="flex items-end gap-2">
                <input type="hidden" name="back" value="/inicio" />
                <div>
                  <label htmlFor="org-switch" className="sr-only">
                    Organización activa
                  </label>
                  <SelectInput id="org-switch" name="organization_id" defaultValue={org.organization_id}>
                    {orgs.map((o) => (
                      <option key={o.organization_id} value={o.organization_id}>
                        {o.name}
                      </option>
                    ))}
                  </SelectInput>
                </div>
                <button type="submit" className={buttonClass('secondary')}>
                  Cambiar
                </button>
              </form>
            ) : null}
            <SignOutButton />
          </div>
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 lg:flex-row">
        <nav aria-label="Secciones" className="lg:w-60 lg:shrink-0">
          <details className="rounded-xl border border-line bg-surface p-2 lg:hidden">
            <summary className="min-h-11 px-2 py-2 font-semibold">Menú de secciones</summary>
            <div className="pt-2">
              <NavLinks items={items} />
            </div>
          </details>
          <div className="hidden lg:block">
            <NavLinks items={items} />
          </div>
        </nav>
        <main id="contenido" className="min-w-0 flex-1">
          {!s.canWrite ? (
            <p className="mb-4 rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm">
              Tu rol es de <strong>solo lectura</strong>: puedes consultar, pero no registrar ni modificar.
            </p>
          ) : null}
          {children}
        </main>
      </div>
    </SessionProvider>
  );
}
