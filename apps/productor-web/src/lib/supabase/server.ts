import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { requirePublicEnv } from '../env';
import type { DB } from './types';

/**
 * Cliente de Supabase para Server Components, Server Actions y Route Handlers.
 * Se crea uno por solicitud (nunca compartido). La sesión vive en cookies (@supabase/ssr).
 */
export async function createClient(): Promise<DB> {
  const env = requirePublicEnv();
  const cookieStore = await cookies();
  return createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Llamado desde un Server Component: no puede escribir cookies. El proxy refresca la sesión.
        }
      },
    },
  });
}
