'use client';
/**
 * Envío idempotente de UNA operación del cuaderno por sync_push (D01, D04).
 * - operation_id y entity_id se generan en el navegador al primer intento.
 * - Mientras el contenido no cambie y el resultado no sea definitivo (red caída, dependency_pending),
 *   los reintentos reutilizan el MISMO operation_id → el servidor responde `duplicate` y no duplica.
 * - Tras un resultado definitivo (accepted/duplicate/conflict/rejected) se generan IDs nuevos.
 */
import { useCallback, useRef, useState } from 'react';
import type { PushResult } from '@hortinexo/domain';
import { getBrowserClient } from '@/lib/supabase/browser';
import { buildOperation, describeBatchError, describePushResult, getWebDeviceId, pushOperations, resetWebDeviceId, type ResultView, type WebCommand, type WebOperation } from '@/lib/data/sync';
import { useClientSession } from './session-provider';

export interface PushState {
  sending: boolean;
  view: ResultView | null;
  result: PushResult | null;
}

export interface SendOptions {
  entityId?: string;
  baseVersion?: number;
}

export function useSyncPush() {
  const session = useClientSession();
  const pending = useRef<{ key: string; op: WebOperation } | null>(null);
  const inFlight = useRef(false);
  const [state, setState] = useState<PushState>({ sending: false, view: null, result: null });

  const send = useCallback(
    async (command: WebCommand, payload: Record<string, unknown>, opts: SendOptions = {}): Promise<PushResult | null> => {
      if (inFlight.current) return null; // doble clic: se ignora el segundo envío
      inFlight.current = true;
      setState({ sending: true, view: null, result: null });
      const key = JSON.stringify([session.organizationId, command, opts.entityId ?? null, opts.baseVersion ?? 0, payload]);
      if (!pending.current || pending.current.key !== key) {
        const fullPayload = { ...payload, client_recorded_at: new Date().toISOString() };
        pending.current = { key, op: buildOperation(command, fullPayload, opts) };
      }
      const op = pending.current.op;
      try {
        const sb = getBrowserClient();
        let deviceId = getWebDeviceId(session.userId);
        let out = await pushOperations(sb, session.organizationId, deviceId, [op]);
        if (!out.ok && out.error.code === 'DEVICE_MISMATCH') {
          resetWebDeviceId(session.userId);
          deviceId = getWebDeviceId(session.userId);
          out = await pushOperations(sb, session.organizationId, deviceId, [op]);
        }
        if (!out.ok) {
          const view = describeBatchError(out.error);
          if (view.final) pending.current = null;
          setState({ sending: false, view, result: null });
          return null;
        }
        const result = out.results.find((r) => r.operation_id === op.operation_id) ?? out.results[0] ?? null;
        if (!result) {
          setState({ sending: false, view: { tone: 'error', title: 'El servidor no devolvió resultado.', final: false }, result: null });
          return null;
        }
        const view = describePushResult(result);
        if (view.final) pending.current = null;
        setState({ sending: false, view, result });
        return result;
      } finally {
        inFlight.current = false;
      }
    },
    [session.organizationId, session.userId],
  );

  const reset = useCallback(() => setState({ sending: false, view: null, result: null }), []);

  return { ...state, send, reset };
}
