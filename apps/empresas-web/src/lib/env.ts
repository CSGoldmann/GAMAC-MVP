/**
 * Variables públicas de Supabase. Solo la clave PUBLICABLE (nunca service_role) se usa en esta web.
 * Next inyecta las NEXT_PUBLIC_* en tiempo de compilación; se leen con nombre literal.
 */
export function supabaseEnv(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      'Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Copia .env.example a .env.local.',
    );
  }
  return { url, key };
}

/** true cuando la app corre con los valores de relleno de .env.example (sin backend real). */
export function isPlaceholderBackend(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  return url === '' || url.includes('example.supabase.co');
}
