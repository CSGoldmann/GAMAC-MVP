/**
 * Configuración pública de Supabase (D13). Solo URL y clave PUBLICABLE: nunca service_role.
 * Las variables NEXT_PUBLIC_* se incorporan al compilar.
 */
const PLACEHOLDER_HOSTS = ['example.supabase.co'];

export interface PublicEnv {
  url: string;
  publishableKey: string;
  /** true si son los valores de relleno de .env.example (no hay backend real). */
  isPlaceholder: boolean;
}

export function getPublicEnv(): PublicEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return null;
  let host = '';
  try {
    host = new URL(url).host;
  } catch {
    return null;
  }
  return {
    url,
    publishableKey,
    isPlaceholder: PLACEHOLDER_HOSTS.includes(host) || publishableKey.includes('placeholder'),
  };
}

export function requirePublicEnv(): PublicEnv {
  const env = getPublicEnv();
  if (!env) {
    throw new Error(
      'Falta configurar NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (ver .env.example).',
    );
  }
  return env;
}
