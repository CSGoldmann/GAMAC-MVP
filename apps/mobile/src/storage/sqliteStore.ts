/**
 * LocalStore nativo con expo-sqlite (D11, 14.2): cada `transaction(fn)` corre en
 * `withExclusiveTransactionAsync` (BEGIN … COMMIT en una conexión exclusiva; ROLLBACK si `fn`
 * o el COMMIT fallan). Las transacciones se encolan en JS para no competir por el bloqueo.
 *
 * Esquema versionado con PRAGMA user_version (migraciones locales en MIGRATIONS).
 * Solo para Android/iOS: en web se usa el adaptador de localStorage (createStorage.web.ts).
 */

import * as SQLite from 'expo-sqlite';
import { DEFAULT_META, LocalStoreError, type EntityName, type LocalRecord, type LocalStore, type LocalTx, type OutboxEntry, type SyncMeta } from '../domain';
import type { KeyValueStore } from './types';

type Db = SQLite.SQLiteDatabase;

export const DB_NAME = 'hortinexo.db';

/** Migraciones locales: índice = versión destino − 1. Nunca editar una ya publicada; agregar otra. */
export const MIGRATIONS: readonly string[] = [
  // v1
  `
  CREATE TABLE IF NOT EXISTS records (
    entity TEXT NOT NULL,
    id TEXT NOT NULL,
    sync_status TEXT NOT NULL,
    json TEXT NOT NULL,
    updated_at_local TEXT NOT NULL,
    PRIMARY KEY (entity, id)
  );
  CREATE TABLE IF NOT EXISTS outbox (
    operation_id TEXT PRIMARY KEY NOT NULL,
    seq INTEGER NOT NULL,
    status TEXT NOT NULL,
    json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS outbox_seq_idx ON outbox (seq);
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY NOT NULL,
    json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY NOT NULL,
    json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
];

/** Marca de error proveniente de SQLite (no de la lógica de `fn`). */
function wrapDbError(e: unknown, what: string): never {
  if (e instanceof LocalStoreError) throw e;
  throw new LocalStoreError(`No se pudo guardar en este teléfono (${what}). Puede faltar espacio o la base está ocupada.`, e);
}

async function migrate(db: Db): Promise<number> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  let version = row?.user_version ?? 0;
  for (let v = version; v < MIGRATIONS.length; v++) {
    const sql = MIGRATIONS[v]!;
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(sql);
      await txn.execAsync(`PRAGMA user_version = ${v + 1};`);
    });
    version = v + 1;
  }
  return version;
}

class SqliteTx implements LocalTx {
  constructor(private readonly db: Db) {}

  private async q<T>(what: string, f: () => Promise<T>): Promise<T> {
    try {
      return await f();
    } catch (e) {
      return wrapDbError(e, what);
    }
  }

  async getRecord<T extends Record<string, unknown> = Record<string, unknown>>(entity: EntityName, id: string): Promise<LocalRecord<T> | null> {
    const row = await this.q('lectura', () => this.db.getFirstAsync<{ json: string }>('SELECT json FROM records WHERE entity = ? AND id = ?', entity, id));
    return row ? (JSON.parse(row.json) as LocalRecord<T>) : null;
  }

  async putRecord(record: LocalRecord): Promise<void> {
    await this.q('escritura de registro', () =>
      this.db.runAsync(
        'INSERT OR REPLACE INTO records (entity, id, sync_status, json, updated_at_local) VALUES (?, ?, ?, ?, ?)',
        record.entity,
        record.id,
        record.sync_status,
        JSON.stringify(record),
        record.updated_at_local,
      ),
    );
  }

  async deleteRecord(entity: EntityName, id: string): Promise<void> {
    await this.q('borrado de registro', () => this.db.runAsync('DELETE FROM records WHERE entity = ? AND id = ?', entity, id));
  }

  async listRecords<T extends Record<string, unknown> = Record<string, unknown>>(entity: EntityName): Promise<LocalRecord<T>[]> {
    const rows = await this.q('lectura', () => this.db.getAllAsync<{ json: string }>('SELECT json FROM records WHERE entity = ?', entity));
    return rows.map((r) => JSON.parse(r.json) as LocalRecord<T>);
  }

  async listEntities(): Promise<EntityName[]> {
    const rows = await this.q('lectura', () => this.db.getAllAsync<{ entity: string }>('SELECT DISTINCT entity FROM records'));
    return rows.map((r) => r.entity);
  }

  async getOutboxEntry(operationId: string): Promise<OutboxEntry | null> {
    const row = await this.q('lectura de cola', () => this.db.getFirstAsync<{ json: string }>('SELECT json FROM outbox WHERE operation_id = ?', operationId));
    return row ? (JSON.parse(row.json) as OutboxEntry) : null;
  }

  async putOutboxEntry(entry: OutboxEntry): Promise<void> {
    await this.q('escritura de cola', () =>
      this.db.runAsync(
        'INSERT OR REPLACE INTO outbox (operation_id, seq, status, json) VALUES (?, ?, ?, ?)',
        entry.operation_id,
        entry.seq,
        entry.status,
        JSON.stringify(entry),
      ),
    );
  }

  async deleteOutboxEntry(operationId: string): Promise<void> {
    await this.q('borrado de cola', () => this.db.runAsync('DELETE FROM outbox WHERE operation_id = ?', operationId));
  }

  async listOutbox(): Promise<OutboxEntry[]> {
    const rows = await this.q('lectura de cola', () => this.db.getAllAsync<{ json: string }>('SELECT json FROM outbox ORDER BY seq ASC'));
    return rows.map((r) => JSON.parse(r.json) as OutboxEntry);
  }

  async getMeta(): Promise<SyncMeta> {
    const row = await this.q('lectura', () => this.db.getFirstAsync<{ json: string }>("SELECT json FROM meta WHERE key = 'sync'"));
    return { ...DEFAULT_META, ...(row ? (JSON.parse(row.json) as Partial<SyncMeta>) : {}) };
  }

  async setMeta(patch: Partial<SyncMeta>): Promise<SyncMeta> {
    const next = { ...(await this.getMeta()), ...JSON.parse(JSON.stringify(patch)) } as SyncMeta;
    await this.q('escritura de estado', () => this.db.runAsync("INSERT OR REPLACE INTO meta (key, json) VALUES ('sync', ?)", JSON.stringify(next)));
    return next;
  }
}

/** Cola JS: una transacción a la vez sobre la base. */
class Serial {
  private queue: Promise<unknown> = Promise.resolve();
  run<T>(task: () => Promise<T>): Promise<T> {
    const p = this.queue.then(task, task);
    this.queue = p.catch(() => undefined);
    return p;
  }
}

export class SqliteLocalStore implements LocalStore {
  constructor(
    private readonly db: Db,
    private readonly serial: Serial,
  ) {}

  transaction<T>(fn: (tx: LocalTx) => Promise<T> | T): Promise<T> {
    return this.serial.run(async () => {
      let result: T | undefined;
      let fnDone = false;
      try {
        await this.db.withExclusiveTransactionAsync(async (txn) => {
          result = await fn(new SqliteTx(txn));
          fnDone = true;
        });
      } catch (e) {
        // Si `fn` terminó y aun así falló, fue el COMMIT (disco lleno, base bloqueada…).
        if (fnDone) wrapDbError(e, 'confirmación');
        throw e;
      }
      return result as T;
    });
  }
}

export class SqliteKeyValue implements KeyValueStore {
  constructor(
    private readonly db: Db,
    private readonly serial: Serial,
  ) {}

  get<T>(key: string): Promise<T | null> {
    return this.serial.run(async () => {
      const row = await this.db.getFirstAsync<{ json: string }>('SELECT json FROM kv WHERE key = ?', key);
      if (!row) return null;
      try {
        return JSON.parse(row.json) as T;
      } catch {
        return null;
      }
    });
  }

  set<T>(key: string, value: T): Promise<void> {
    return this.serial.run(async () => {
      try {
        await this.db.runAsync('INSERT OR REPLACE INTO kv (key, json, updated_at) VALUES (?, ?, ?)', key, JSON.stringify(value), new Date().toISOString());
      } catch (e) {
        wrapDbError(e, 'caché');
      }
    });
  }

  remove(key: string): Promise<void> {
    return this.serial.run(async () => {
      await this.db.runAsync('DELETE FROM kv WHERE key = ?', key);
    });
  }

  clear(): Promise<void> {
    return this.serial.run(async () => {
      await this.db.runAsync('DELETE FROM kv');
    });
  }
}

export interface SqliteBundle {
  store: SqliteLocalStore;
  kv: SqliteKeyValue;
  schemaVersion: number;
}

export async function openSqliteStorage(name: string = DB_NAME): Promise<SqliteBundle> {
  const db = await SQLite.openDatabaseAsync(name);
  const schemaVersion = await migrate(db);
  const serial = new Serial();
  return { store: new SqliteLocalStore(db, serial), kv: new SqliteKeyValue(db, serial), schemaVersion };
}
