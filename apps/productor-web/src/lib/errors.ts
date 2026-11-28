/**
 * Lectura de errores del backend (contracts/errors.md):
 * excepción Postgres «CODIGO: mensaje» → code = error.hint ?? error.message.split(':')[0].
 */
export interface AppError {
  code: string;
  message: string;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError };

interface PostgrestLikeError {
  message?: string;
  hint?: string | null;
  code?: string;
  details?: string | null;
}

const CODE_RE = /^[A-Z][A-Z0-9_]+$/;
const NETWORK_RE = /Failed to fetch|fetch failed|NetworkError|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|getaddrinfo/i;

/** Mensajes en lenguaje claro para códigos sin texto útil del servidor. */
const FRIENDLY: Record<string, string> = {
  UNAUTHENTICATED: 'Tu sesión terminó. Vuelve a iniciar sesión.',
  FORBIDDEN: 'Tu rol no permite esta acción en esta organización.',
  NETWORK: 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.',
  PGRST301: 'Tu sesión no es válida. Vuelve a iniciar sesión.',
  '42501': 'No tienes permiso para ver o modificar este recurso.',
};

export function toAppError(error: unknown): AppError {
  if (!error) return { code: 'UNKNOWN', message: 'Error desconocido.' };
  const e = error as PostgrestLikeError;
  const raw = typeof e.message === 'string' ? e.message : String(error);
  if (NETWORK_RE.test(raw) || NETWORK_RE.test(String(e.details ?? ''))) {
    return { code: 'NETWORK', message: FRIENDLY.NETWORK! };
  }
  const fromMessage = raw.split(':')[0]?.trim() ?? '';
  const code =
    (e.hint && CODE_RE.test(e.hint) ? e.hint : '') || (CODE_RE.test(fromMessage) ? fromMessage : '') || e.code || 'UNKNOWN';
  let message = raw.replace(/^[A-Z][A-Z0-9_]+:\s*/, '').trim();
  if (!message || (message === raw && FRIENDLY[code])) message = FRIENDLY[code] ?? (message || 'Error desconocido.');
  return { code, message };
}

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function fail<T = never>(error: unknown): Result<T> {
  return { ok: false, error: toAppError(error) };
}
