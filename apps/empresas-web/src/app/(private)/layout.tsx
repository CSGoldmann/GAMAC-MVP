import type { ReactNode } from 'react';
import { requireBuyer } from '@/lib/data/context';
import { ROLE_LABELS } from '@/lib/format';
import { Brand } from '@/components/brand';
import { NavLinks } from '@/components/nav-links';
import { setActiveOrgAction, signOutAction } from '../actions';

// Área privada: renderizado por solicitud, sin caché compartida (D13).
export const dynamic = 'force-dynamic';

export default async function PrivateLayout({ children }: { children: ReactNode }) {
  const ctx = await requireBuyer();
  const { org, buyerOrgs, user } = ctx;

  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between">
          <Brand />
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <div>
              <p className="font-semibold">{org.name}</p>
              <p className="text-ink-2">
                {user.email ?? 'Sesión iniciada'} · {ROLE_LABELS[org.role] ?? org.role}
              </p>
            </div>
            {buyerOrgs.length > 1 ? (
              <form action={setActiveOrgAction} className="flex items-end gap-2">
                <label className="sr-only" htmlFor="org-switch">
                  Organización compradora activa
                </label>
                <select id="org-switch" name="organization_id" defaultValue={org.organization_id} className="input w-auto">
                  {buyerOrgs.map((o) => (
                    <option key={o.organization_id} value={o.organization_id}>
                      {o.name}
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn btn-secondary">
                  Cambiar
                </button>
              </form>
            ) : null}
            <form action={signOutAction}>
              <button type="submit" className="btn btn-secondary">
                Cerrar sesión
              </button>
            </form>
          </div>
        </div>
        <nav aria-label="Secciones del portal" className="mx-auto max-w-6xl px-4 pb-2">
          <NavLinks />
        </nav>
      </header>
      <main id="contenido" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">
        {children}
      </main>
    </>
  );
}
