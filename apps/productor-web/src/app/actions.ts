'use server';
/**
 * Server Actions de sesión: iniciar/cerrar sesión (email + contraseña, sin registro público) y
 * elegir organización activa (cookie). Usan el cliente de servidor (@supabase/ssr con cookies).
 */
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getPublicEnv } from '@/lib/env';
import { ACTIVE_ORG_COOKIE, getMyContext, producerOrgs } from '@/lib/data/context';
import { toAppError } from '@/lib/errors';
import { safeInternalPath } from '@/lib/safe-redirect';

export interface LoginState {
  error: string | null;
  email: string;
}

function safeNext(value: FormDataEntryValue | null): string {
  // Solo rutas internas: evita redirecciones abiertas («//dominio», «https://…», «/\t/dominio»…).
  return safeInternalPath(value, '/inicio');
}

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  if (!email || !password) return { error: 'Ingresa tu correo y tu contraseña.', email };
  const env = getPublicEnv();
  if (!env || env.isPlaceholder) {
    return { error: 'El backend no está configurado (faltan NEXT_PUBLIC_SUPABASE_URL y la clave publicable reales).', email };
  }
  const sb = await createClient();
  try {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      const msg = /invalid login credentials/i.test(error.message)
        ? 'Correo o contraseña incorrectos.'
        : /email not confirmed/i.test(error.message)
          ? 'Tu correo aún no está confirmado.'
          : toAppError(error).code === 'NETWORK'
            ? 'No se pudo conectar con el servidor. Inténtalo de nuevo.'
            : 'No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo.';
      return { error: msg, email };
    }
  } catch {
    return { error: 'No se pudo conectar con el servidor. Inténtalo de nuevo.', email };
  }
  redirect(safeNext(formData.get('next')));
}

export async function signOut(): Promise<void> {
  const sb = await createClient();
  try {
    await sb.auth.signOut();
  } catch {
    /* aun sin red se limpian las cookies locales */
  }
  const store = await cookies();
  store.delete(ACTIVE_ORG_COOKIE);
  redirect('/login');
}

export async function selectOrganization(formData: FormData): Promise<void> {
  const orgId = String(formData.get('organization_id') ?? '');
  const back = safeNext(formData.get('back'));
  const sb = await createClient();
  const r = await getMyContext(sb);
  // Solo se acepta una organización productora donde la persona tiene membresía activa.
  if (r.ok && producerOrgs(r.data).some((o) => o.organization_id === orgId)) {
    const store = await cookies();
    store.set(ACTIVE_ORG_COOKIE, orgId, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 24 * 180 });
  }
  redirect(back);
}
