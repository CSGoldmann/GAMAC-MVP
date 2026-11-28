import { cache } from 'react';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseEnv } from '../env';

/**
 * Cliente de Supabase para Server Components y Server Actions (una instancia por solicitud).
 * La sesión vive en cookies (@supabase/ssr). El refresco del token lo hace src/proxy.ts; aquí
 * escribir cookies solo es posible dentro de Server Actions, por eso se ignora el error en render.
 */
export const getSupabase = cache(async (): Promise<SupabaseClient> => {
  const { url, key } = supabaseEnv();
  const cookieStore = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Server Component: no puede escribir cookies; el proxy refresca la sesión.
        }
      },
    },
  });
});
