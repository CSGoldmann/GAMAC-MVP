import { DEFAULT_META, LocalStoreError, type LocalStore, type LocalTx } from '../domain';

/**
 * Caché clave-valor local para lo que NO es parte de la proyección sincronizada: contexto de
 * sesión, oportunidades descargadas, pedidos descargados, borradores de ofertas y formularios.
 * (Se guarda fuera del LocalStore porque un bootstrap reemplaza la proyección completa.)
 */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
  /** Borra todas las claves (cambio de cuenta). */
  clear(): Promise<void>;
}

export type StorageKind = 'sqlite' | 'web-localstorage' | 'asyncstorage-fallback' | 'memory-fallback';

export interface StorageBundle {
  kind: StorageKind;
  /** Rótulo visible en la UI. */
  label: string;
  /** Advertencia permanente (p. ej., prueba acotada en navegador). */
  warning: string | null;
  store: LocalStore;
  kv: KeyValueStore;
}

export const STORAGE_LABELS: Readonly<Record<StorageKind, { label: string; warning: string | null }>> = {
  sqlite: { label: 'Base local SQLite (nativa) en este teléfono', warning: null },
  'web-localstorage': {
    label: 'Almacenamiento del navegador (localStorage)',
    warning: 'Prueba acotada en navegador: no equivale a la base nativa del teléfono (sin SQLite ni garantías de un dispositivo).',
  },
  'asyncstorage-fallback': {
    label: 'Almacenamiento alternativo (AsyncStorage)',
    warning: 'No se pudo abrir la base SQLite; se usa un almacenamiento alternativo más limitado. Sincroniza seguido.',
  },
  'memory-fallback': {
    label: 'Memoria temporal',
    warning: 'Este navegador no permite guardar datos: lo anotado se pierde al cerrar o recargar. No sirve para la prueba offline.',
  },
};

/**
 * Inyección de fallas para demostrar CA10: la siguiente transacción de escritura ejecuta su
 * trabajo y luego falla ANTES de confirmar, de modo que el store la revierte por completo.
 */
export class FaultInjectingStore implements LocalStore {
  private failNext = false;

  constructor(private readonly inner: LocalStore) {}

  /** Arma una falla para el próximo guardado. */
  armFailure(): void {
    this.failNext = true;
  }

  isArmed(): boolean {
    return this.failNext;
  }

  transaction<T>(fn: (tx: LocalTx) => Promise<T> | T): Promise<T> {
    return this.inner.transaction(async (tx) => {
      let wrote = false;
      const spy: LocalTx = {
        ...bindTx(tx),
        putRecord: async (r) => {
          wrote = true;
          return tx.putRecord(r);
        },
        putOutboxEntry: async (e) => {
          wrote = true;
          return tx.putOutboxEntry(e);
        },
      };
      const result = await fn(spy);
      if (wrote && this.failNext) {
        this.failNext = false;
        throw new LocalStoreError('No se pudo guardar en este teléfono (falla simulada de almacenamiento para la demostración CA10).');
      }
      return result;
    });
  }
}

function bindTx(tx: LocalTx): LocalTx {
  return {
    getRecord: tx.getRecord.bind(tx),
    putRecord: tx.putRecord.bind(tx),
    deleteRecord: tx.deleteRecord.bind(tx),
    listRecords: tx.listRecords.bind(tx),
    listEntities: tx.listEntities.bind(tx),
    getOutboxEntry: tx.getOutboxEntry.bind(tx),
    putOutboxEntry: tx.putOutboxEntry.bind(tx),
    deleteOutboxEntry: tx.deleteOutboxEntry.bind(tx),
    listOutbox: tx.listOutbox.bind(tx),
    getMeta: tx.getMeta.bind(tx),
    setMeta: tx.setMeta.bind(tx),
  };
}

/** Vacía la proyección, la cola y el contexto (cambio de cuenta sin pendientes). Transaccional. */
export function wipeLocalStore(store: LocalStore): Promise<void> {
  return store.transaction(async (tx) => {
    for (const entity of await tx.listEntities()) {
      for (const r of await tx.listRecords(entity)) await tx.deleteRecord(entity, r.id);
    }
    for (const e of await tx.listOutbox()) await tx.deleteOutboxEntry(e.operation_id);
    await tx.setMeta({ ...DEFAULT_META });
  });
}

/** Operaciones sin respaldo (pendientes o en revisión). */
export function countUnbacked(store: LocalStore): Promise<number> {
  return store.transaction(async (tx) => (await tx.listOutbox()).filter((e) => e.status === 'pending' || e.status === 'needs_review').length);
}
