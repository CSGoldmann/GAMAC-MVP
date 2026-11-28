// GENERADO — no editar; fuente: packages/domain
/**
 * Almacenamiento local agnóstico (D11). La app implementa `LocalStore` con expo-sqlite
 * (transacción nativa) o con `SnapshotStore` sobre localStorage (escritura atómica de un
 * snapshot JSON; prueba acotada en web/Snack). `MemoryStore` sirve a las pruebas.
 *
 * Contrato: todo lo hecho dentro de `transaction(fn)` se confirma completo o no se confirma.
 * Si la persistencia falla, `transaction` rechaza y el estado queda como antes (CA10).
 */

import { DEFAULT_META, type EntityName, type LocalRecord, type OutboxEntry, type SyncMeta } from './types';

export interface LocalTx {
  getRecord<T extends Record<string, unknown> = Record<string, unknown>>(entity: EntityName, id: string): Promise<LocalRecord<T> | null>;
  putRecord(record: LocalRecord): Promise<void>;
  deleteRecord(entity: EntityName, id: string): Promise<void>;
  listRecords<T extends Record<string, unknown> = Record<string, unknown>>(entity: EntityName): Promise<LocalRecord<T>[]>;
  listEntities(): Promise<EntityName[]>;

  getOutboxEntry(operationId: string): Promise<OutboxEntry | null>;
  putOutboxEntry(entry: OutboxEntry): Promise<void>;
  deleteOutboxEntry(operationId: string): Promise<void>;
  /** Todas las entradas, ordenadas por `seq` ascendente. */
  listOutbox(): Promise<OutboxEntry[]>;

  getMeta(): Promise<SyncMeta>;
  setMeta(patch: Partial<SyncMeta>): Promise<SyncMeta>;
}

export interface LocalStore {
  transaction<T>(fn: (tx: LocalTx) => Promise<T> | T): Promise<T>;
}

export class LocalStoreError extends Error {
  readonly code = 'LOCAL_STORE_FAILED';
  constructor(message: string, readonly originalError?: unknown) {
    super(message);
    this.name = 'LocalStoreError';
  }
}

export interface StoreState {
  records: Record<string, Record<string, LocalRecord>>;
  outbox: Record<string, OutboxEntry>;
  meta: SyncMeta;
}

export function emptyState(): StoreState {
  return { records: {}, outbox: {}, meta: { ...DEFAULT_META } };
}

/** Persistencia mínima de un snapshot (localStorage, archivo, memoria). */
export interface SnapshotPersistence {
  load(): string | null | Promise<string | null>;
  save(serialized: string): void | Promise<void>;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

class StateTx implements LocalTx {
  constructor(private readonly s: StoreState) {}

  async getRecord<T extends Record<string, unknown>>(entity: EntityName, id: string): Promise<LocalRecord<T> | null> {
    const r = this.s.records[entity]?.[id];
    return r ? (clone(r) as unknown as LocalRecord<T>) : null;
  }
  async putRecord(record: LocalRecord): Promise<void> {
    const bucket = (this.s.records[record.entity] ??= {});
    bucket[record.id] = clone(record);
  }
  async deleteRecord(entity: EntityName, id: string): Promise<void> {
    const bucket = this.s.records[entity];
    if (bucket) delete bucket[id];
  }
  async listRecords<T extends Record<string, unknown>>(entity: EntityName): Promise<LocalRecord<T>[]> {
    return Object.values(this.s.records[entity] ?? {}).map((r) => clone(r) as unknown as LocalRecord<T>);
  }
  async listEntities(): Promise<EntityName[]> {
    return Object.keys(this.s.records);
  }
  async getOutboxEntry(operationId: string): Promise<OutboxEntry | null> {
    const e = this.s.outbox[operationId];
    return e ? clone(e) : null;
  }
  async putOutboxEntry(entry: OutboxEntry): Promise<void> {
    this.s.outbox[entry.operation_id] = clone(entry);
  }
  async deleteOutboxEntry(operationId: string): Promise<void> {
    delete this.s.outbox[operationId];
  }
  async listOutbox(): Promise<OutboxEntry[]> {
    return Object.values(this.s.outbox)
      .map((e) => clone(e))
      .sort((a, b) => a.seq - b.seq);
  }
  async getMeta(): Promise<SyncMeta> {
    return clone(this.s.meta);
  }
  async setMeta(patch: Partial<SyncMeta>): Promise<SyncMeta> {
    this.s.meta = { ...this.s.meta, ...clone(patch) };
    return clone(this.s.meta);
  }
}

/**
 * Store basado en snapshot: cada transacción trabaja sobre una copia y, al terminar, serializa
 * y guarda el snapshot completo (escritura atómica de una clave). Si `save` falla, se descarta
 * la copia. Las transacciones se serializan (una a la vez).
 */
export class SnapshotStore implements LocalStore {
  private state: StoreState | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly persistence: SnapshotPersistence) {}

  private async ensureLoaded(): Promise<StoreState> {
    if (this.state) return this.state;
    const raw = await this.persistence.load();
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoreState>;
      this.state = {
        records: parsed.records ?? {},
        outbox: parsed.outbox ?? {},
        meta: { ...DEFAULT_META, ...(parsed.meta ?? {}) },
      };
    } else {
      this.state = emptyState();
    }
    return this.state;
  }

  transaction<T>(fn: (tx: LocalTx) => Promise<T> | T): Promise<T> {
    const run = async (): Promise<T> => {
      const current = await this.ensureLoaded();
      const draft = clone(current);
      const result = await fn(new StateTx(draft));
      const serialized = JSON.stringify(draft);
      try {
        await this.persistence.save(serialized);
      } catch (e) {
        throw new LocalStoreError('No se pudo guardar en este teléfono (falta espacio o falló el almacenamiento).', e);
      }
      this.state = draft;
      return result;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }
}

export interface MemoryStoreOptions {
  /** Snapshot serializado previo (simula reiniciar la app con los mismos datos). */
  initial?: string | null;
  /** Inyección de fallas: si devuelve true, el guardado de esa transacción falla (CA10). */
  failOnSave?: () => boolean;
}

/** Store en memoria con la misma semántica transaccional que SnapshotStore. */
export class MemoryStore extends SnapshotStore {
  private serialized: string | null;

  constructor(options: MemoryStoreOptions = {}) {
    const holder: { self?: MemoryStore } = {};
    super({
      load: () => holder.self!.serialized,
      save: (s) => {
        if (options.failOnSave?.()) throw new Error('Fallo simulado de almacenamiento');
        holder.self!.serialized = s;
      },
    });
    holder.self = this;
    this.serialized = options.initial ?? null;
  }

  /** Snapshot persistido actual (para simular reinicio: `new MemoryStore({ initial: s.dump() })`). */
  dump(): string | null {
    return this.serialized;
  }
}
