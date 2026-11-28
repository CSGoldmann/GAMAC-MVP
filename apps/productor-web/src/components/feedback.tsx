'use client';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { ResultView } from '@/lib/data/sync';
import type { AppError, Result } from '@/lib/errors';
import { Alert } from './ui';

/** Resultado de un envío (anunciado a lectores de pantalla). */
export function ResultMessage({ view, children }: { view: ResultView | null; children?: ReactNode }) {
  return (
    <div aria-live="polite" className="empty:hidden">
      {view ? (
        <Alert tone={view.tone} title={view.title} live>
          {view.detail ? <p>{view.detail}</p> : null}
          {children}
        </Alert>
      ) : null}
    </div>
  );
}

/**
 * Acción RPC simple (no sync_push) con estado de envío, bloqueo de doble clic y refresco de la página.
 */
export function useRpcAction<T>() {
  const router = useRouter();
  const inFlight = useRef(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [data, setData] = useState<T | null>(null);

  const run = useCallback(
    async (fn: () => Promise<Result<T>>, { refresh = true } = {}): Promise<Result<T> | null> => {
      if (inFlight.current) return null;
      inFlight.current = true;
      setSending(true);
      setError(null);
      try {
        const r = await fn();
        if (r.ok) {
          setData(r.data);
          if (refresh) router.refresh();
        } else {
          setError(r.error);
        }
        return r;
      } finally {
        inFlight.current = false;
        setSending(false);
      }
    },
    [router],
  );

  return { sending, error, data, run, setError, setData };
}

export function RpcError({ error, title = 'No se pudo completar la acción', explain }: { error: AppError | null; title?: string; explain?: Record<string, string> }) {
  return (
    <div aria-live="assertive" className="empty:hidden">
      {error ? (
        <Alert tone="error" title={title}>
          <p>{explain?.[error.code] ?? error.message}</p>
          <p className="text-ink-muted">Código: {error.code}</p>
        </Alert>
      ) : null}
    </div>
  );
}
