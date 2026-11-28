/**
 * Recuperación de la pausa por 401 (M2). El motor queda en 'auth_required' tras un 401 y solo
 * se reanuda con `resumeAfterAuth()`. Si hay una sesión guardada (p. ej., el token venció entre
 * getSession y la petición, o el reloj del teléfono está desfasado), se intenta renovarla una
 * vez; si funciona, se reanuda. Si no, hay que volver a iniciar sesión (la cola sigue intacta).
 * Sin dependencias de React Native: se prueba en Node.
 */

import { withTimeout } from './timeout';

interface AuthErrorLike {
  name?: string;
  status?: number;
  message?: string;
}

export interface AuthRecoveryClient {
  auth: {
    getSession(): Promise<{ data: { session: unknown | null }; error?: AuthErrorLike | null }>;
    refreshSession(): Promise<{ data: { session: unknown | null }; error: AuthErrorLike | null }>;
  };
}

export interface PausableEngine {
  getStatus(): Promise<{ authRequired: boolean }>;
  resumeAfterAuth(): Promise<void>;
}

export type AuthRecovery = 'not_paused' | 'resumed' | 'needs_login' | 'offline';

function isNetworkAuthError(e: AuthErrorLike | null | undefined): boolean {
  return Boolean(e && (e.name === 'AuthRetryableFetchError' || e.status === 0));
}

export async function recoverPausedAuth(client: AuthRecoveryClient, engine: PausableEngine, timeoutMs: number): Promise<AuthRecovery> {
  const status = await engine.getStatus();
  if (!status.authRequired) return 'not_paused';
  try {
    const { data } = await withTimeout(client.auth.getSession(), timeoutMs);
    if (!data.session) return 'needs_login';
    const { data: refreshed, error } = await withTimeout(client.auth.refreshSession(), timeoutMs);
    if (error) return isNetworkAuthError(error) ? 'offline' : 'needs_login';
    if (!refreshed.session) return 'needs_login';
  } catch {
    // tiempo límite o red: se reintentará en la próxima sincronización
    return 'offline';
  }
  await engine.resumeAfterAuth();
  return 'resumed';
}
