/**
 * Selección de almacenamiento — versión WEB (Snack web / navegador). No importa expo-sqlite.
 * localStorage → adaptador SnapshotStore rotulado «prueba acotada en navegador»; si el
 * navegador bloquea localStorage → memoria con aviso de que no persiste.
 */

import { MemoryStore } from '../domain';
import { STORAGE_LABELS, type StorageBundle } from './types';
import { MemoryStorage, StorageKeyValue, createWebStorageBundle, usableLocalStorage } from './webStore';

export async function createStorage(): Promise<StorageBundle> {
  const ls = usableLocalStorage();
  if (ls) return createWebStorageBundle(ls);
  return { kind: 'memory-fallback', ...STORAGE_LABELS['memory-fallback'], store: new MemoryStore(), kv: new StorageKeyValue(new MemoryStorage()) };
}
