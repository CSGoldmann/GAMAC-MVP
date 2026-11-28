/**
 * Transport del dominio sobre `supabase.rpc` (sync_push / sync_pull / sync_bootstrap).
 * Sin dependencias de React Native (se puede probar en Node con un cliente falso).
 */

import { TransportError, type BootstrapResponse, type Operation, type PullResponse, type PushResponse, type Transport } from '../domain';
import { businessCode, toTransportError, type PostgrestLikeError } from './rpcErrors';
import { withTimeout } from './timeout';

interface RpcResult {
  data: unknown;
  error: PostgrestLikeError | null;
  status: number;
}

interface RpcBuilder extends PromiseLike<RpcResult> {
  abortSignal?(signal: AbortSignal): PromiseLike<RpcResult>;
}

/** Subconjunto de SupabaseClient que usa el transporte. */
export interface RpcClientLike {
  rpc(fn: string, args?: Record<string, unknown>): RpcBuilder;
  auth: {
    getSession(): Promise<{ data: { session: unknown | null }; error: { name?: string; status?: number } | null }>;
  };
}

export interface SupabaseTransportOptions {
  getClient: () => RpcClientLike | null;
  /** Cabecera Retry-After cruda de la última respuesta a la RPC. */
  getRetryAfter?: (rpcName: string) => string | null;
  timeoutMs?: number;
  /** Datos de la organización entregados por sync_bootstrap (p. ej. inventory_enabled). */
  onBootstrap?: (info: { organization: Record<string, unknown> | null; serverTime: string | null }) => void | Promise<void>;
}

function isRetryableAuthFetchError(e: { name?: string; status?: number } | null | undefined): boolean {
  return Boolean(e && (e.name === 'AuthRetryableFetchError' || e.status === 0));
}

export class SupabaseTransport implements Transport {
  constructor(private readonly opts: SupabaseTransportOptions) {}

  private async call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const client = this.opts.getClient();
    if (!client) throw new TransportError({ kind: 'network', code: 'NOT_CONFIGURED', message: 'El servidor no está configurado en esta app.' });

    const timeoutMs = this.opts.timeoutMs ?? 15_000;
    // Sin sesión → 401 (pausa con «inicia sesión», sin perder la cola). Si la sesión no se pudo
    // renovar por falta de red, es un problema de red, no de credenciales. getSession puede
    // renovar el token por red: lleva tiempo límite para no colgar la sincronización (L1).
    let sessionData: { session: unknown | null };
    let sessionError: { name?: string; status?: number } | null;
    try {
      ({ data: sessionData, error: sessionError } = await withTimeout(client.auth.getSession(), timeoutMs));
    } catch {
      throw new TransportError({ kind: 'network', code: 'TIMEOUT', message: 'El servidor no respondió a tiempo.' });
    }
    if (!sessionData.session) {
      if (isRetryableAuthFetchError(sessionError)) throw new TransportError({ kind: 'network', code: 'NETWORK', message: 'Sin conexión con el servidor.' });
      throw new TransportError({ kind: 'http', status: 401, code: 'UNAUTHENTICATED', message: 'Debes iniciar sesión.' });
    }

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl?.abort();
    }, timeoutMs);
    try {
      const builder = client.rpc(fn, args);
      const pending = ctrl && typeof builder.abortSignal === 'function' ? builder.abortSignal(ctrl.signal) : builder;
      let res: RpcResult;
      try {
        res = await pending;
      } catch {
        throw new TransportError({ kind: 'network', code: timedOut ? 'TIMEOUT' : 'NETWORK', message: 'Sin conexión con el servidor.' });
      }
      if (res.error) {
        if (timedOut) throw new TransportError({ kind: 'network', code: 'TIMEOUT', message: 'El servidor no respondió a tiempo.' });
        throw toTransportError(res.error, res.status, this.opts.getRetryAfter?.(fn) ?? null);
      }
      return res.data as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async push(organizationId: string, deviceId: string, operations: Operation[]): Promise<PushResponse> {
    const data = await this.call<PushResponse>('sync_push', {
      p_organization_id: organizationId,
      p_device_id: deviceId,
      p_operations: operations,
    });
    return { results: Array.isArray(data?.results) ? data.results : [], ...(data?.server_time ? { server_time: data.server_time } : {}) };
  }

  async pull(organizationId: string, cursor: string | null, limit: number): Promise<PullResponse> {
    try {
      const data = await this.call<PullResponse>('sync_pull', { p_organization_id: organizationId, p_cursor: cursor, p_limit: limit });
      return data;
    } catch (e) {
      // Cursor ilegible o de otra organización (CA11): no es un error temporal → resincronizar.
      if (e instanceof TransportError && e.kind === 'http' && e.code === 'INVALID_CURSOR') return { resync_required: true };
      throw e;
    }
  }

  async bootstrap(organizationId: string): Promise<BootstrapResponse> {
    const data = await this.call<BootstrapResponse & { organization?: Record<string, unknown>; server_time?: string }>('sync_bootstrap', {
      p_organization_id: organizationId,
    });
    try {
      await this.opts.onBootstrap?.({ organization: data?.organization ?? null, serverTime: data?.server_time ?? null });
    } catch {
      // la información adicional es opcional
    }
    return { snapshot: data?.snapshot ?? {}, cursor: data?.cursor };
  }
}

export { businessCode };
