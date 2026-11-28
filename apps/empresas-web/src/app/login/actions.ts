'use server';

import { redirect } from 'next/navigation';
import { getSupabase } from '@/lib/supabase/server';
import type { ActionState } from '@/lib/errors';

/** Solo rutas internas relativas (evita redirecciones abiertas). */
function safeNext(value: FormDataEntryValue | null): string {
  const v = typeof value === 'string' ? value : '';
  if (!v.startsWith('/') || v.startsWith('//') || v.startsWith('/\\') || v.startsWith('/login')) return '/inicio';
  return v;
}

export async function signInAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const fieldErrors: Record<string, string> = {};
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) fieldErrors.email = 'Ingresa un correo válido.';
  if (!password) fieldErrors.password = 'Ingresa tu contraseña.';
  if (Object.keys(fieldErrors).length) {
    return { status: 'error', message: 'Revisa los datos ingresados.', fieldErrors };
  }

  let failed: ActionState | null = null;
  try {
    const supabase = await getSupabase();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      failed = {
        status: 'error',
        message:
          error.status === 400 || /invalid/i.test(error.message)
            ? 'Correo o contraseña incorrectos.'
            : 'No se pudo iniciar sesión. Inténtalo nuevamente en unos minutos.',
      };
    }
  } catch {
    failed = { status: 'error', message: 'No se pudo conectar con el servidor de autenticación.' };
  }
  if (failed) return failed;
  redirect(safeNext(formData.get('next')));
}
