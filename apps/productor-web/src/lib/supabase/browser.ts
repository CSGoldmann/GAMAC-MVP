'use client';
import { createBrowserClient } from '@supabase/ssr';
import { requirePublicEnv } from '../env';
import type { DB } from './types';

let client: DB | null = null;

/** Cliente del navegador (solo clave publicable). La sesión se comparte con el servidor por cookies. */
export function getBrowserClient(): DB {
  if (!client) {
    const env = requirePublicEnv();
    client = createBrowserClient(env.url, env.publishableKey);
  }
  return client;
}
