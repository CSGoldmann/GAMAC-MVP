/**
 * Traducción de errores de supabase-js/PostgREST (contracts/errors.md) a TransportError del
 * dominio y a mensajes legibles. Sin dependencias de React Native: se prueba en Node.
 *
 *  - status 0 (fetch falló, timeout/abort, DNS, sin señal) → kind 'network'.
 *  - Respuesta que NO es de PostgREST (portal cautivo, proxy: HTML, o cuerpo ilegible con
 *    2xx/3xx, o 404/407 sin código PostgREST) → kind 'network' con código UNEXPECTED_RESPONSE:
 *    se reintenta con backoff y no manda la cola a revisión. Nunca se muestra el cuerpo crudo.
 *  - 401/403/408/429/5xx y demás → kind 'http' con status y Retry-After si se conoce.
 *  - Código de negocio: error.hint ?? error.message.split(':')[0].
 */

import { TransportError, parseRetryAfter } from '../domain';

export interface PostgrestLikeError {
  message?: string;
  code?: string;
  hint?: string | null;
  details?: string | null;
}

const CODE_RE = /^[A-Z][A-Z0-9_]+$/;

/** Código de negocio ('INSUFFICIENT_STOCK', 'REQUEST_EXPIRED', …) o null. */
export function businessCode(error: PostgrestLikeError | null | undefined): string | null {
  if (!error) return null;
  const hint = (error.hint ?? '').trim();
  if (CODE_RE.test(hint)) return hint;
  const head = (error.message ?? '').split(':')[0]?.trim() ?? '';
  return CODE_RE.test(head) ? head : null;
}

/** ¿El texto parece HTML/XML (página de un portal Wi-Fi o de un proxy)? */
export function looksLikeMarkup(text: string | null | undefined): boolean {
  return /^\s*</.test(text ?? '');
}

/** Mensaje en español para la persona, sin el prefijo de código. Nunca devuelve HTML crudo. */
export function businessMessage(error: PostgrestLikeError | null | undefined, fallback = 'El servidor no aceptó la operación.'): string {
  const raw = error?.message ?? '';
  if (looksLikeMarkup(raw)) return fallback;
  const msg = raw.replace(/^[A-Z][A-Z0-9_]+:\s*/, '').trim();
  if (!msg || /^(TypeError|FetchError|AbortError)\b/.test(msg)) return fallback;
  return msg.length > 300 ? `${msg.slice(0, 300)}…` : msg;
}

export const UNEXPECTED_RESPONSE_MESSAGE =
  'La red respondió algo que no es el servidor (¿Wi-Fi con página de acceso?). Lo anotado sigue en el teléfono y se reintentará.';

/**
 * ¿La respuesta de error viene de algo que NO es PostgREST? (M3)
 *  - 2xx/3xx con error: postgrest-js no pudo leer el cuerpo como JSON (portal cautivo con 200).
 *  - Cuerpo HTML con status < 500 (proxy o portal).
 *  - 404/407 sin código ni hint de PostgREST (proxy; PostgREST siempre manda código PGRST…).
 */
export function isUnexpectedResponse(error: PostgrestLikeError | null | undefined, status: number | null | undefined): boolean {
  if (!error || isNetworkStatus(status)) return false;
  const s = status as number;
  if (s >= 200 && s < 400) return true;
  if (s >= 500) return false;
  if (looksLikeMarkup(error.message)) return true;
  if ((s === 404 || s === 407) && !error.code && !error.hint) return true;
  return false;
}

export function isNetworkStatus(status: number | null | undefined): boolean {
  return !status || status === 0;
}

/**
 * Convierte la respuesta de error de `supabase.rpc` en TransportError.
 * @param retryAfterHeader valor crudo de la cabecera Retry-After, si se capturó.
 */
export function toTransportError(
  error: PostgrestLikeError | null | undefined,
  status: number | null | undefined,
  retryAfterHeader?: string | null,
  nowMs: number = Date.now(),
): TransportError {
  if (isUnexpectedResponse(error, status)) {
    return new TransportError({ kind: 'network', code: 'UNEXPECTED_RESPONSE', message: UNEXPECTED_RESPONSE_MESSAGE });
  }
  const code = businessCode(error) ?? undefined;
  if (isNetworkStatus(status)) {
    return new TransportError({ kind: 'network', code: code ?? 'NETWORK', message: 'Sin conexión con el servidor.' });
  }
  const retryAfterMs = parseRetryAfter(retryAfterHeader ?? null, nowMs);
  let httpStatus = status as number;
  // PostgREST: 42501 sin sesión → 401; con sesión → 403. Si llega otro status con
  // UNAUTHENTICATED (p. ej., detrás de un proxy), se trata como 401.
  if (code === 'UNAUTHENTICATED' && httpStatus !== 401) httpStatus = 401;
  return new TransportError({
    kind: 'http',
    status: httpStatus,
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    ...(code ? { code } : {}),
    message: businessMessage(error, `El servidor respondió con un error (HTTP ${httpStatus}).`),
  });
}

/** Mensajes legibles para errores de RPC del marketplace (submit_offer, list_*). */
export const MARKET_MESSAGES: Readonly<Record<string, string>> = {
  REQUEST_EXPIRED: 'La solicitud venció antes de publicar la oferta. Tu borrador sigue guardado en este teléfono.',
  REQUEST_NOT_OPEN: 'La solicitud ya no recibe ofertas (cerrada o cancelada). Tu borrador sigue guardado en este teléfono.',
  NOT_FOUND: 'La solicitud ya no está disponible para tu organización.',
  UNIT_MISMATCH: 'La unidad de la oferta debe ser la misma de la solicitud (no se convierte automáticamente).',
  REQUEST_QUANTITY_EXCEEDED: 'La cantidad ofrecida supera lo que queda por cubrir de la solicitud.',
  OFFER_ALREADY_EXISTS: 'Ya tienes una oferta activa para esta solicitud.',
  FORBIDDEN: 'Tu rol no permite enviar ofertas en esta organización.',
  UNAUTHENTICATED: 'Tu sesión expiró. Inicia sesión de nuevo (con conexión).',
  VALIDATION_ERROR: 'Revisa los datos de la oferta.',
  INVALID_DECIMAL: 'Revisa cantidad y precio (números positivos, máximo 4 decimales).',
  INVALID_QUANTITY: 'La cantidad no es válida para esa unidad.',
};

export function marketMessage(error: PostgrestLikeError | null | undefined, status?: number | null): string {
  if (isNetworkStatus(status)) return 'Sin conexión con el servidor. No se envió nada.';
  if (isUnexpectedResponse(error, status)) return 'La red respondió algo que no es el servidor (¿Wi-Fi con página de acceso?). No se envió nada.';
  const code = businessCode(error);
  if (code && MARKET_MESSAGES[code]) {
    const detail = businessMessage(error, '');
    return code === 'VALIDATION_ERROR' && detail ? `${MARKET_MESSAGES[code]} ${detail}` : MARKET_MESSAGES[code]!;
  }
  if (status === 401) return MARKET_MESSAGES.UNAUTHENTICATED!;
  if (status === 403) return MARKET_MESSAGES.FORBIDDEN!;
  return businessMessage(error);
}

/**
 * ¿El cuerpo es JSON de un objeto? (health de Auth: {version,name,…}; gateway: {message}).
 * Un portal cautivo o un proxy devuelven HTML. Sin dependencias de React Native.
 */
export function isSupabaseJsonBody(body: string): boolean {
  try {
    const v = JSON.parse(body) as unknown;
    return typeof v === 'object' && v !== null && !Array.isArray(v);
  } catch {
    return false;
  }
}
