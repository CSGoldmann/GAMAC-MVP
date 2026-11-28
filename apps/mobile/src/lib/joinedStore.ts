/**
 * «Grupo atómico acotado» (spec 14.2/14.3) sin cambiar el dominio: expone una transacción ya
 * abierta como LocalStore, para que dos comandos del dominio (p. ej. venta + cobro completo)
 * escriban en la MISMA transacción local. Si el segundo falla, la transacción externa rechaza
 * y no queda nada a medias (ni registros ni operaciones en la cola).
 *
 * Uso: store.transaction(async (tx) => { const s = joinedStore(tx); await cmdA(s); await cmdB(s); })
 * No llamar a `store.transaction` del store externo dentro (se bloquearía la cola).
 */

import type { LocalStore, LocalTx } from '../domain';

export function joinedStore(tx: LocalTx): LocalStore {
  return {
    transaction: async <T>(fn: (inner: LocalTx) => Promise<T> | T): Promise<T> => fn(tx),
  };
}
