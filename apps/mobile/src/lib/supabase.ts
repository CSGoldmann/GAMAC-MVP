import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { isSupabaseJsonBody } from './rpcErrors';
import { REACHABILITY_TIMEOUT_MS, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, isBackendConfigured } from '../config';

/**
 * Cliente Supabase de la app: sesión Auth en AsyncStorage (en web, AsyncStorage usa
 * localStorage). La sesión y la cola de operaciones financieras son cosas distintas (12.6):
 * cerrar sesión nunca borra la cola.
 */

/** Última cabecera Retry-After vista por ruta (para respetarla en el backoff, 14.6). */
const retryAfterByPath = new Map<string, string>();

function pathOf(input: unknown): string {
  try {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as { url?: string })?.url ?? '';
    const noQuery = url.split('?')[0] ?? '';
    const idx = noQuery.indexOf('/rest/v1/');
    return idx >= 0 ? noQuery.slice(idx) : noQuery;
  } catch {
    return '';
  }
}

const capturingFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input as RequestInfo, init);
  try {
    const path = pathOf(input);
    const ra = res.headers?.get?.('retry-after');
    if (ra) retryAfterByPath.set(path, ra);
    else retryAfterByPath.delete(path);
  } catch {
    // cabeceras no legibles: se ignora
  }
  return res;
};

/** Retry-After de la última respuesta a una RPC (p. ej. 'sync_push'), si existió. */
export function lastRetryAfter(rpcName: string): string | null {
  return retryAfterByPath.get(`/rest/v1/rpc/${rpcName}`) ?? null;
}

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!isBackendConfigured()) return null;
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
      global: { fetch: capturingFetch },
    });
    if (Platform.OS !== 'web') {
      // Recomendado por Supabase en React Native: refrescar el token solo en primer plano.
      AppState.addEventListener('change', (state) => {
        if (!client) return;
        if (state === 'active') client.auth.startAutoRefresh();
        else client.auth.stopAutoRefresh();
      });
    }
  }
  return client;
}

export type Reachability = { reachable: true; checkedAt: string } | { reachable: false; checkedAt: string; reason: 'not_configured' | 'network' | 'server' };

/**
 * Comprueba que el backend responde de verdad (NetInfo no basta, 14.1): GET a
 * /auth/v1/health con la clave publicable y tiempo límite. Respuesta < 500 con cuerpo JSON
 * (Supabase Auth o su gateway) = alcanzable; 5xx = servidor con problemas; sin respuesta o
 * con un cuerpo que no es JSON (portal Wi-Fi, proxy) = sin conexión real (M3).
 */
export async function checkBackendReachable(timeoutMs: number = REACHABILITY_TIMEOUT_MS): Promise<Reachability> {
  const checkedAt = new Date().toISOString();
  if (!isBackendConfigured()) return { reachable: false, checkedAt, reason: 'not_configured' };
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl?.abort(), timeoutMs);
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/health`, {
      method: 'GET',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
    if (res.status >= 500) return { reachable: false, checkedAt, reason: 'server' };
    return isSupabaseJsonBody(await res.text()) ? { reachable: true, checkedAt } : { reachable: false, checkedAt, reason: 'network' };
  } catch {
    return { reachable: false, checkedAt, reason: 'network' };
  } finally {
    clearTimeout(timer);
  }
}
