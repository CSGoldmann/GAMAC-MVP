'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSupabase } from '@/lib/supabase/server';
import { ACTIVE_ORG_COOKIE, fetchMyContext } from '@/lib/data/context';

/** Cierra la sesión (scope local si el servidor no responde) y borra la organización activa. */
export async function signOutAction() {
  const supabase = await getSupabase();
  const { error } = await supabase.auth.signOut();
  if (error) await supabase.auth.signOut({ scope: 'local' });
  const store = await cookies();
  store.delete(ACTIVE_ORG_COOKIE);
  redirect('/login');
}

/** Cambia la organización compradora activa, solo si el usuario es miembro activo de ella. */
export async function setActiveOrgAction(formData: FormData) {
  const orgId = String(formData.get('organization_id') ?? '');
  const ctx = await fetchMyContext();
  const ok = ctx.organizations.some((o) => o.kind === 'buyer' && o.organization_id === orgId);
  if (ok) {
    const store = await cookies();
    store.set(ACTIVE_ORG_COOKIE, orgId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    });
  }
  redirect('/inicio');
}
