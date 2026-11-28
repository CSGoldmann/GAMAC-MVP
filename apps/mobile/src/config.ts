/**
 * Configuración del backend (Supabase) para la app móvil.
 *
 * Orden de prioridad:
 *  1. Variables de entorno de Expo (archivo `.env` local, ver `.env.example`):
 *     EXPO_PUBLIC_SUPABASE_URL y EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
 *  2. Valores escritos a mano abajo (para Expo Snack, que no lee `.env`).
 *
 * SOLO la URL del proyecto y la clave PUBLICABLE (sb_publishable_… o la antigua «anon»).
 * NUNCA pongas aquí la clave service_role/secret ni contraseñas: el código de un Snack
 * puede ser visible para terceros. Los permisos los protege RLS en el servidor.
 */

import { isSecretKey } from './lib/keyCheck';

/** Para Snack: pega aquí la URL del proyecto, p. ej. 'https://abcd1234.supabase.co'. */
const MANUAL_SUPABASE_URL = '';
/** Para Snack: pega aquí la clave publicable (Project Settings → API Keys → Publishable key). */
const MANUAL_SUPABASE_PUBLISHABLE_KEY = '';

function readEnv(): { url?: string; key?: string } {
  try {
    // babel-preset-expo reemplaza estas expresiones en tiempo de compilación.
    return {
      url: process.env.EXPO_PUBLIC_SUPABASE_URL,
      key: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    };
  } catch {
    return {};
  }
}

const env = readEnv();

export const SUPABASE_URL: string = (env.url || MANUAL_SUPABASE_URL || '').trim().replace(/\/+$/, '');
export const SUPABASE_PUBLISHABLE_KEY: string = (env.key || MANUAL_SUPABASE_PUBLISHABLE_KEY || '').trim();

const PLACEHOLDER_URLS = ['https://example.supabase.co', 'https://your-project.supabase.co'];

/** ¿Hay un backend configurado (no de relleno)? */
export function isBackendConfigured(): boolean {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return false;
  if (PLACEHOLDER_URLS.includes(SUPABASE_URL)) return false;
  if (SUPABASE_PUBLISHABLE_KEY === 'sb_publishable_placeholder') return false;
  // Clave secreta nueva (sb_secret_) o service_role heredada (JWT con role=service_role).
  if (isSecretKey(SUPABASE_PUBLISHABLE_KEY)) return false;
  return /^https?:\/\//.test(SUPABASE_URL);
}

/** Explica por qué falta configuración (para Mi cuenta). */
export function backendConfigProblem(): string | null {
  if (isSecretKey(SUPABASE_PUBLISHABLE_KEY)) {
    return 'La clave configurada parece SECRETA. Usa solo la clave publicable; la secreta nunca va en una app.';
  }
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !isBackendConfigured()) {
    return 'Falta configurar el servidor: define EXPO_PUBLIC_SUPABASE_URL y EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY (o edita src/config.ts en Snack).';
  }
  return null;
}

/** Tiempo máximo de espera por llamada al servidor. */
export const REQUEST_TIMEOUT_MS = 15_000;
/** Tiempo máximo para comprobar que el servidor responde. */
export const REACHABILITY_TIMEOUT_MS = 6_000;
/** Política de sesión sin conexión (14.8): aviso tras 30 días sin validar en línea. */
export const OFFLINE_SESSION_DAYS = 30;
/** Reintento automático mientras la app está abierta y hay pendientes. */
export const FOREGROUND_RETRY_MS = 45_000;

export const APP_NAME = 'HortiNexo';
export const APP_NAME_NOTE = 'nombre provisional';
export const COMPANY = 'GAMAC';
