// GENERADO — no editar; fuente: packages/domain
/**
 * Transporte hacia el backend (RPC sync_push / sync_pull / sync_bootstrap).
 * La app lo implementa con supabase-js; las pruebas, con un servidor falso.
 *
 * Convención: errores de autenticación, permisos, límite o formato de lote se expresan como
 * HTTP (`TransportError` kind 'http'); sin respuesta (timeout, DNS, sin señal) → kind 'network'.
 * Los resultados de dominio van por operación en `PushResponse.results`.
 */

import type { BootstrapResponse, Operation, PullResponse, PushResponse } from './types';

export interface Transport {
  push(organizationId: string, deviceId: string, operations: Operation[]): Promise<PushResponse>;
  pull(organizationId: string, cursor: string | null, limit: number): Promise<PullResponse>;
  bootstrap(organizationId: string): Promise<BootstrapResponse>;
}

export type TransportErrorKind = 'network' | 'http';

export interface TransportErrorInit {
  kind: TransportErrorKind;
  status?: number;
  retryAfterMs?: number;
  code?: string;
  message?: string;
}

export class TransportError extends Error {
  readonly kind: TransportErrorKind;
  readonly status: number | undefined;
  readonly retryAfterMs: number | undefined;
  readonly code: string | undefined;

  constructor(init: TransportErrorInit) {
    super(init.message ?? (init.kind === 'network' ? 'Sin conexión con el servidor.' : `Error HTTP ${init.status ?? '?'}`));
    this.name = 'TransportError';
    this.kind = init.kind;
    this.status = init.status;
    this.retryAfterMs = init.retryAfterMs;
    this.code = init.code;
  }
}

export function isTransportError(e: unknown): e is TransportError {
  return e instanceof TransportError || (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'TransportError');
}

/**
 * Interpreta la cabecera Retry-After (segundos o fecha HTTP) a milisegundos.
 * Devuelve undefined si no es interpretable.
 */
export function parseRetryAfter(value: string | null | undefined, nowMs: number = Date.now()): number | undefined {
  if (!value) return undefined;
  const t = value.trim();
  if (/^\d+$/.test(t)) return Number(t) * 1000;
  const date = Date.parse(t);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - nowMs);
}
