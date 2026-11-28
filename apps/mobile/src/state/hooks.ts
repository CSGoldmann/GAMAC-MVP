import { useCallback, useEffect, useRef, useState } from 'react';
import { loadSnapshot, type LocalSnapshot } from '../lib/localData';
import { useApp } from './AppContext';
import { KV } from './types';

/** Proyección local (se recarga tras cada escritura o sincronización). */
export function useSnapshot(): { snap: LocalSnapshot | null; error: string | null; reload: () => void } {
  const { storage, dataVersion } = useApp();
  const [snap, setSnap] = useState<LocalSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!storage) return;
    let alive = true;
    loadSnapshot(storage.store)
      .then((s) => alive && (setSnap(s), setError(null)))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [storage, dataVersion, tick]);
  return { snap, error, reload: useCallback(() => setTick((t) => t + 1), []) };
}

/**
 * Borrador de formulario autoguardado en el teléfono (7.1 «Autoguardar borradores»).
 * No es un registro: solo conserva lo escrito si se cierra la app antes de guardar.
 */
export function useFormDraft<T extends Record<string, unknown>>(name: string, initial: T, override?: Partial<T> | null) {
  const { storage } = useApp();
  const [value, setValue] = useState<T>(() => ({ ...initial, ...(override ?? {}) }));
  const [restored, setRestored] = useState(false);
  const loaded = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!storage || loaded.current) return;
    loaded.current = true;
    if (override) return; // abierto con datos precargados: no se mezcla con un borrador anterior
    storage.kv.get<T>(KV.formDraft(name)).then((d) => {
      if (d && typeof d === 'object') {
        setValue((v) => ({ ...v, ...d }));
        setRestored(true);
      }
    });
  }, [storage, name, override]);

  const update = useCallback(
    (patch: Partial<T>) => {
      setValue((v) => {
        const next = { ...v, ...patch };
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          storage?.kv.set(KV.formDraft(name), next).catch(() => undefined);
        }, 400);
        return next;
      });
    },
    [storage, name],
  );

  const clear = useCallback(
    (next?: Partial<T>) => {
      if (timer.current) clearTimeout(timer.current);
      setValue({ ...initial, ...(next ?? {}) });
      setRestored(false);
      storage?.kv.remove(KV.formDraft(name)).catch(() => undefined);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [storage, name],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return { value, update, clear, restored };
}
