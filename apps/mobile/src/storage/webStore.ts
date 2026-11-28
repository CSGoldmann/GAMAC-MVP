/**
 * Adaptador web (D11, 12.6): SnapshotStore del dominio sobre localStorage. Cada transacción
 * serializa el snapshot completo y lo escribe en UNA clave (escritura atómica de la clave);
 * si setItem falla (cuota), la transacción rechaza y el estado en memoria no cambia.
 *
 * Varias pestañas (M1): SnapshotStore guarda el estado en caché y reescribe el snapshot
 * completo, así que dos pestañas se pisarían. `WebLocalStore` lo evita:
 *  - antes de cada transacción compara localStorage con lo último que leyó o escribió y, si
 *    otra pestaña lo cambió, recarga;
 *  - al guardar hace compare-and-set: si cambió durante la transacción, rechaza con
 *    LocalStoreError (la UI no muestra «Guardado») y la próxima transacción recarga sola;
 *  - si el navegador ofrece Web Locks (navigator.locks), serializa las transacciones de todas
 *    las pestañas con un candado exclusivo.
 *
 * Es una PRUEBA ACOTADA en navegador: no equivale a la base nativa SQLite.
 * Sin dependencias de React Native: se prueba en Node con un localStorage simulado.
 */

import { LocalStoreError, SnapshotStore, type LocalStore, type LocalTx, type SnapshotPersistence } from '../domain';
import { STORAGE_LABELS, type KeyValueStore, type StorageBundle } from './types';

/** Subconjunto de la API Storage del navegador. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
}

/** Subconjunto de la Web Locks API (navigator.locks). */
export interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

export const WEB_STORE_KEY = 'hortinexo.localstore.v1';
export const WEB_KV_PREFIX = 'hortinexo.kv.';
const LOCK_NAME = 'hortinexo.localstore';

export const CONCURRENT_TAB_MESSAGE =
  'No se guardó: otra pestaña de esta app cambió los datos al mismo tiempo. Ya se recargaron; vuelve a intentarlo y deja abierta una sola pestaña.';

/** Otra pestaña escribió el snapshot entre la lectura y el guardado. */
export class ConcurrentTabWriteError extends Error {
  constructor() {
    super('El almacenamiento del navegador cambió en otra pestaña.');
    this.name = 'ConcurrentTabWriteError';
  }
}

/** Persistencia simple (sin control de concurrencia). Se conserva para usos de una sola instancia. */
export function localStoragePersistence(storage: StorageLike, key: string = WEB_STORE_KEY): SnapshotPersistence {
  return {
    load: () => storage.getItem(key),
    save: (serialized) => storage.setItem(key, serialized),
  };
}

function defaultLocks(): LockManagerLike | null {
  try {
    const locks = (globalThis as { navigator?: { locks?: LockManagerLike } }).navigator?.locks;
    return locks && typeof locks.request === 'function' ? locks : null;
  } catch {
    return null;
  }
}

export interface WebLocalStoreOptions {
  key?: string;
  /** Candado entre pestañas; por defecto navigator.locks si existe. `null` lo desactiva. */
  locks?: LockManagerLike | null;
}

/** LocalStore sobre localStorage seguro frente a varias pestañas (ver encabezado). */
export class WebLocalStore implements LocalStore {
  private readonly key: string;
  private readonly locks: LockManagerLike | null;
  private inner: SnapshotStore;
  /** Último snapshot leído o escrito por esta instancia; undefined = aún no cargado. */
  private lastSeen: string | null | undefined = undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: StorageLike,
    options: WebLocalStoreOptions = {},
  ) {
    this.key = options.key ?? WEB_STORE_KEY;
    this.locks = options.locks === undefined ? defaultLocks() : options.locks;
    this.inner = this.makeInner();
  }

  private makeInner(): SnapshotStore {
    this.lastSeen = undefined;
    return new SnapshotStore({
      load: () => {
        const raw = this.storage.getItem(this.key);
        this.lastSeen = raw;
        return raw;
      },
      save: (serialized) => {
        // compare-and-set: getItem + setItem en el mismo turno síncrono de la pestaña.
        if (this.storage.getItem(this.key) !== this.lastSeen) throw new ConcurrentTabWriteError();
        this.storage.setItem(this.key, serialized);
        this.lastSeen = serialized;
      },
    });
  }

  /** ¿Otra pestaña cambió el snapshot desde la última lectura/escritura de esta instancia? */
  private changedElsewhere(): boolean {
    return this.lastSeen !== undefined && this.storage.getItem(this.key) !== this.lastSeen;
  }

  transaction<T>(fn: (tx: LocalTx) => Promise<T> | T): Promise<T> {
    const attempt = async (): Promise<T> => {
      if (this.changedElsewhere()) this.inner = this.makeInner();
      try {
        return await this.inner.transaction(fn);
      } catch (e) {
        if (e instanceof LocalStoreError && e.originalError instanceof ConcurrentTabWriteError) {
          this.inner = this.makeInner();
          throw new LocalStoreError(CONCURRENT_TAB_MESSAGE, e);
        }
        throw e;
      }
    };
    const run = (): Promise<T> => (this.locks ? this.locks.request(LOCK_NAME, attempt) : attempt());
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }
}

export class StorageKeyValue implements KeyValueStore {
  constructor(
    private readonly storage: StorageLike,
    private readonly prefix: string = WEB_KV_PREFIX,
  ) {}

  async get<T>(key: string): Promise<T | null> {
    const raw = this.storage.getItem(this.prefix + key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.storage.setItem(this.prefix + key, JSON.stringify(value));
  }

  async remove(key: string): Promise<void> {
    this.storage.removeItem(this.prefix + key);
  }

  async clear(): Promise<void> {
    const keys: string[] = [];
    const n = this.storage.length ?? 0;
    for (let i = 0; i < n; i++) {
      const k = this.storage.key?.(i);
      if (k && k.startsWith(this.prefix)) keys.push(k);
    }
    for (const k of keys) this.storage.removeItem(k);
  }
}

/** Arma el adaptador web sobre un Storage dado (por defecto, window.localStorage). */
export function createWebStorageBundle(storage: StorageLike, options: WebLocalStoreOptions = {}): StorageBundle {
  return {
    kind: 'web-localstorage',
    ...STORAGE_LABELS['web-localstorage'],
    store: new WebLocalStore(storage, options),
    kv: new StorageKeyValue(storage),
  };
}

/** Storage en memoria (navegador sin localStorage, p. ej. modo privado estricto, o pruebas). */
export class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  /** Si devuelve true, setItem lanza un error de cuota (simulación CA10). */
  failOnSet: ((key: string) => boolean) | null = null;

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    if (this.failOnSet?.(key)) throw new Error('QuotaExceededError (simulado)');
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  get length(): number {
    return this.map.size;
  }
}

/** Devuelve localStorage si existe y acepta escrituras; si no, null. */
export function usableLocalStorage(): StorageLike | null {
  try {
    const ls = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (!ls) return null;
    const probe = '__hortinexo_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return null;
  }
}
