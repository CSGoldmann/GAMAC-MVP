/**
 * Convención de errores del backend (contracts/errors.md): excepción Postgres con
 * message = 'CODIGO: mensaje en español' y hint = 'CODIGO'.
 */
export interface BackendErrorLike {
  message?: string;
  hint?: string | null;
  code?: string | null;
  details?: string | null;
}

export class RpcError extends Error {
  readonly code: string;
  readonly sqlstate: string | null;
  constructor(code: string, message: string, sqlstate: string | null) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
    this.sqlstate = sqlstate;
  }
  /** Sesión ausente o vencida: hay que volver a iniciar sesión. */
  get isAuth(): boolean {
    return this.code === 'UNAUTHENTICATED';
  }
}

const CODE_RE = /^([A-Z][A-Z0-9_]+):\s*/;

/** Mensajes de respaldo para errores sin texto útil (red, PostgREST, etc.). */
const FALLBACK: Record<string, string> = {
  NETWORK_ERROR: 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.',
  UNAUTHENTICATED: 'Tu sesión terminó. Inicia sesión nuevamente.',
  FORBIDDEN: 'No tienes permiso para esta acción.',
  NOT_FOUND: 'No encontrado o no disponible para tu organización.',
  UNKNOWN: 'Ocurrió un error inesperado. Inténtalo de nuevo.',
};

const fallback = (code: string): string => FALLBACK[code] ?? 'Ocurrió un error inesperado. Inténtalo de nuevo.';

export function toRpcError(error: BackendErrorLike | null | undefined): RpcError {
  const raw = error?.message ?? '';
  const m = CODE_RE.exec(raw);
  const hint = error?.hint && /^[A-Z][A-Z0-9_]+$/.test(error.hint) ? error.hint : null;
  let code = hint ?? m?.[1] ?? null;
  let message = m ? raw.replace(CODE_RE, '') : '';
  if (!code) {
    if (/fetch failed|network|ENOTFOUND|ECONNREFUSED|Failed to fetch/i.test(raw)) code = 'NETWORK_ERROR';
    else if (error?.code === 'PGRST301' || error?.code === 'PGRST303' || /JWT/i.test(raw)) code = 'UNAUTHENTICATED';
    else if (error?.code === '42501') code = 'FORBIDDEN';
    else code = 'UNKNOWN';
  }
  if (!message) message = fallback(code);
  return new RpcError(code, message, error?.code ?? null);
}

/** Resultado de una Server Action para useActionState. */
export type ActionState =
  | { status: 'idle' }
  | { status: 'ok'; message: string }
  | { status: 'error'; message: string; code?: string; fieldErrors?: Record<string, string> };

export const IDLE: ActionState = { status: 'idle' };

export function errorState(e: unknown): ActionState {
  if (e instanceof RpcError) return { status: 'error', message: e.message, code: e.code };
  return { status: 'error', message: fallback('UNKNOWN') };
}
