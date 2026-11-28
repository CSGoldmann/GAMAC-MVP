/**
 * Tiempo límite para promesas de red que no traen el suyo (auth de supabase-js, my_context).
 * En React Native Android el fetch no tiene timeout por defecto: una conexión colgada dejaría
 * la sincronización bloqueada hasta reiniciar la app. Sin dependencias de React Native.
 */

export class TimeoutError extends Error {
  readonly code = 'TIMEOUT';
  constructor(message = 'El servidor no respondió a tiempo.') {
    super(message);
    this.name = 'TimeoutError';
  }
}

/** Resuelve como `p` o rechaza con TimeoutError tras `ms` (y llama a `onTimeout`, p. ej. abort). */
export function withTimeout<T>(p: PromiseLike<T>, ms: number, onTimeout?: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try {
        onTimeout?.();
      } catch {
        // abort opcional
      }
      reject(new TimeoutError());
    }, ms);
  });
  return Promise.race([Promise.resolve(p), timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

interface AbortableBuilder<T> extends PromiseLike<T> {
  abortSignal?(signal: AbortSignal): PromiseLike<T>;
}

/** Ejecuta un builder de supabase-js (rpc/select) con AbortSignal y tiempo límite. */
export function abortableWithTimeout<T>(builder: AbortableBuilder<T>, ms: number): Promise<T> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const pending = ctrl && typeof builder.abortSignal === 'function' ? builder.abortSignal(ctrl.signal) : builder;
  return withTimeout(pending, ms, () => ctrl?.abort());
}
