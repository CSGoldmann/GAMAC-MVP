/**
 * Selección de almacenamiento — versión NATIVA (Android/iOS). Metro usa
 * `createStorage.web.ts` en web, así el paquete web nunca carga expo-sqlite.
 *
 * Fallback seguro: si SQLite no abre, se usa SnapshotStore sobre AsyncStorage (una clave,
 * escritura atómica) con advertencia visible; si tampoco, memoria (no persistente) con aviso.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { MemoryStore, SnapshotStore } from '../domain';
import { openSqliteStorage } from './sqliteStore';
import { STORAGE_LABELS, type KeyValueStore, type StorageBundle } from './types';
import { MemoryStorage, StorageKeyValue } from './webStore';

const ASYNC_STORE_KEY = 'hortinexo.localstore.v1';
const ASYNC_KV_PREFIX = 'hortinexo.kv.';

class AsyncStorageKeyValue implements KeyValueStore {
  async get<T>(key: string): Promise<T | null> {
    const raw = await AsyncStorage.getItem(ASYNC_KV_PREFIX + key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  async set<T>(key: string, value: T): Promise<void> {
    await AsyncStorage.setItem(ASYNC_KV_PREFIX + key, JSON.stringify(value));
  }
  async remove(key: string): Promise<void> {
    await AsyncStorage.removeItem(ASYNC_KV_PREFIX + key);
  }
  async clear(): Promise<void> {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(ASYNC_KV_PREFIX));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  }
}

export async function createStorage(): Promise<StorageBundle> {
  try {
    const { store, kv } = await openSqliteStorage();
    return { kind: 'sqlite', ...STORAGE_LABELS.sqlite, store, kv };
  } catch (sqliteError) {
    console.warn('[storage] SQLite no disponible, se usa AsyncStorage', sqliteError);
  }
  try {
    await AsyncStorage.setItem('__hortinexo_probe__', '1');
    await AsyncStorage.removeItem('__hortinexo_probe__');
    const store = new SnapshotStore({
      load: () => AsyncStorage.getItem(ASYNC_STORE_KEY),
      save: (s) => AsyncStorage.setItem(ASYNC_STORE_KEY, s),
    });
    return { kind: 'asyncstorage-fallback', ...STORAGE_LABELS['asyncstorage-fallback'], store, kv: new AsyncStorageKeyValue() };
  } catch (asyncError) {
    console.warn('[storage] AsyncStorage no disponible, se usa memoria', asyncError);
  }
  return { kind: 'memory-fallback', ...STORAGE_LABELS['memory-fallback'], store: new MemoryStore(), kv: new StorageKeyValue(new MemoryStorage()) };
}
