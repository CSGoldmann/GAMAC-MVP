// GENERADO — no editar; fuente: packages/domain
/**
 * Selectores para la UI móvil (spec 14.4): combinan la proyección confirmada con las
 * operaciones locales identificadas, sin doble conteo. Cada entidad existe UNA vez en el store
 * (mismo ID local y servidor); al confirmarse, la descarga reemplaza el mismo registro.
 *
 * Registros «Requiere revisión»: se usa su última proyección confirmada (`server_data`) si
 * existe; si nunca se confirmó, se excluye de las cifras y se informa aparte.
 */

import { computeSummary, documentBalance, type DocumentBalance, type FinanceDocument, type FinanceSettlement, type FinancialSummary, type Period } from '../finance';
import type { LocalStore, LocalTx } from './store';
import { LOCAL_STATUS_LABELS, type EntityName, type LocalRecord, type LocalRecordStatus } from './types';

export interface LocalCoverage {
  /** Registros incluidos que aún no tienen respaldo remoto. */
  unsynced_count: number;
  /** Registros excluidos o tomados desde su versión confirmada por estar en revisión. */
  in_review_count: number;
  note: string;
}

export interface LocalSummary extends FinancialSummary {
  coverage: LocalCoverage;
}

/** Datos efectivos de un registro para cálculos, o null si no debe contarse. */
export function effectiveData<T extends Record<string, unknown>>(r: LocalRecord<T>): T | null {
  if (r.server_deleted && r.pending_operation_ids.length === 0 && !r.review) return null;
  if (r.sync_status === 'needs_review' || r.review) return (r.server_data as T | null | undefined) ?? null;
  return r.data;
}

async function readFinance(tx: LocalTx): Promise<{ docs: FinanceDocument[]; settlements: FinanceSettlement[]; unsynced: number; inReview: number }> {
  const docRecs = await tx.listRecords('financial_documents');
  const setRecs = await tx.listRecords('settlements');
  let unsynced = 0;
  let inReview = 0;
  const docs: FinanceDocument[] = [];
  const settlements: FinanceSettlement[] = [];
  for (const r of docRecs) {
    if (r.review) inReview++;
    else if (r.sync_status !== 'backed_up') unsynced++;
    const d = effectiveData(r);
    if (d) docs.push(d as unknown as FinanceDocument);
  }
  for (const r of setRecs) {
    if (r.review) inReview++;
    else if (r.sync_status !== 'backed_up') unsynced++;
    const d = effectiveData(r);
    if (d) settlements.push(d as unknown as FinanceSettlement);
  }
  return { docs, settlements, unsynced, inReview };
}

/** Resumen local (mismas definiciones que report_summary del servidor). */
export function localSummary(store: LocalStore, period: Period): Promise<LocalSummary> {
  return store.transaction(async (tx) => {
    const { docs, settlements, unsynced, inReview } = await readFinance(tx);
    const summary = computeSummary(docs, settlements, period);
    const parts: string[] = [];
    if (unsynced > 0) parts.push(`Incluye ${unsynced} ${unsynced === 1 ? 'registro' : 'registros'} guardados solo en este teléfono.`);
    if (inReview > 0) parts.push(`${inReview} ${inReview === 1 ? 'registro requiere' : 'registros requieren'} revisión y no suman cambios sin confirmar.`);
    if (parts.length === 0) parts.push('Todos los registros están respaldados.');
    return { ...summary, coverage: { unsynced_count: unsynced, in_review_count: inReview, note: parts.join(' ') } };
  });
}

/** Saldo local de un documento. */
export function localDocumentBalance(store: LocalStore, documentId: string): Promise<DocumentBalance | null> {
  return store.transaction(async (tx) => {
    const rec = await tx.getRecord('financial_documents', documentId);
    if (!rec) return null;
    const { settlements } = await readFinance(tx);
    return documentBalance(rec.data as unknown as FinanceDocument, settlements);
  });
}

export interface RecordView<T extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  data: T;
  status: LocalRecordStatus;
  statusLabel: string;
  reviewMessage: string | null;
  serverDeleted: boolean;
}

/** Lista para pantallas: datos visibles + estado con su texto exacto. */
export function listRecordViews<T extends Record<string, unknown> = Record<string, unknown>>(store: LocalStore, entity: EntityName): Promise<RecordView<T>[]> {
  return store.transaction(async (tx) => {
    const recs = await tx.listRecords<T>(entity);
    return recs.map((r) => ({
      id: r.id,
      data: r.data,
      status: r.sync_status,
      statusLabel: LOCAL_STATUS_LABELS[r.sync_status],
      reviewMessage: r.review?.message ?? null,
      serverDeleted: Boolean(r.server_deleted),
    }));
  });
}

/** Elimina del outbox las entradas confirmadas más antiguas que `olderThanMs` (mantenimiento). */
export function pruneConfirmedOutbox(store: LocalStore, olderThanMs: number, nowMs: number = Date.now()): Promise<number> {
  return store.transaction(async (tx) => {
    let removed = 0;
    for (const e of await tx.listOutbox()) {
      if (e.status !== 'confirmed' || !e.confirmed_at) continue;
      if (nowMs - Date.parse(e.confirmed_at) >= olderThanMs) {
        await tx.deleteOutboxEntry(e.operation_id);
        removed++;
      }
    }
    return removed;
  });
}
