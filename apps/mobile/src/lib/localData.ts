/**
 * Lecturas de la proyección local para las pantallas (sin React Native).
 * Las cifras usan los selectores/funciones del dominio; no se duplican reglas financieras aquí.
 */

import {
  documentBalance,
  effectiveData,
  expenseCategoryLabel,
  formatQuantity,
  unitLabel,
  type DocumentBalance,
  type FinanceDocument,
  type FinanceSettlement,
  type LocalRecord,
  type LocalRecordStatus,
  type LocalStore,
  type OutboxEntry,
} from '../domain';
import { formatDate } from './dates';

export interface Product {
  id: string;
  name: string;
  synonyms?: string[] | null;
  category?: string | null;
}

export interface DocData extends Record<string, unknown> {
  id: string;
  kind: 'sale' | 'expense';
  occurred_on: string;
  due_on?: string | null;
  contact_id?: string | null;
  counterparty_name?: string | null;
  total_clp: number;
  status: 'confirmed' | 'reversed';
  document_role?: 'normal' | 'reversal' | 'replacement';
  reverses_id?: string | null;
  category?: string | null;
  notes?: string | null;
  source?: string | null;
  lines?: Array<{ product_id: string | null; concept: string | null; quantity: string; unit?: string; unit_code?: string; unit_price_clp: string; line_total_clp: number }>;
}

export interface SettlementData extends Record<string, unknown> {
  id: string;
  document_id: string;
  kind: 'receipt' | 'payment';
  occurred_on: string;
  amount_clp: number;
  method: string;
  status: 'applied' | 'in_review' | 'reversed';
  reverses_id?: string | null;
}

export interface LineData extends Record<string, unknown> {
  id: string;
  document_id: string;
  product_id: string | null;
  concept: string | null;
  quantity: string;
  unit_code: string;
  unit_price_clp: string;
  line_total_clp: number;
}

export interface ContactData extends Record<string, unknown> {
  id: string;
  name: string;
  phone?: string | null;
}

export interface LocalSnapshot {
  products: Product[];
  productName: (id: string | null | undefined) => string | null;
  contacts: LocalRecord<ContactData>[];
  documents: LocalRecord<DocData>[];
  settlements: LocalRecord<SettlementData>[];
  lines: LineData[];
  harvests: LocalRecord<Record<string, unknown>>[];
  movements: LocalRecord<Record<string, unknown>>[];
  outbox: OutboxEntry[];
}

export async function loadSnapshot(store: LocalStore): Promise<LocalSnapshot> {
  return store.transaction(async (tx) => {
    const productRecs = await tx.listRecords<Record<string, unknown>>('products');
    const products: Product[] = productRecs
      .map((r) => r.data as unknown as Product & { active?: boolean })
      .filter((p) => p && typeof p.name === 'string' && p.active !== false)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    const byId = new Map(products.map((p) => [p.id, p.name] as const));
    const lineRecs = await tx.listRecords<LineData>('document_lines');
    return {
      products,
      productName: (id) => (id ? byId.get(id) ?? null : null),
      contacts: (await tx.listRecords<ContactData>('contacts')).filter((c) => !c.server_deleted),
      documents: await tx.listRecords<DocData>('financial_documents'),
      settlements: await tx.listRecords<SettlementData>('settlements'),
      lines: lineRecs.map((r) => r.data),
      harvests: await tx.listRecords('harvest_lots'),
      movements: await tx.listRecords('stock_movements'),
      outbox: await tx.listOutbox(),
    };
  });
}

/** Líneas de un documento: embebidas (creado en el teléfono) o desde document_lines (servidor). */
export function linesOf(snap: LocalSnapshot, doc: DocData): Array<{ product_id: string | null; concept: string | null; quantity: string; unit: string; unit_price_clp: string; line_total_clp: number }> {
  if (Array.isArray(doc.lines) && doc.lines.length > 0) {
    return doc.lines.map((l) => ({ ...l, unit: l.unit ?? l.unit_code ?? '' }));
  }
  return snap.lines.filter((l) => l.document_id === doc.id).map((l) => ({ ...l, unit: l.unit_code }));
}

export function describeDocument(snap: LocalSnapshot, doc: DocData): string {
  const lines = linesOf(snap, doc);
  const first = lines[0];
  let what = '';
  if (first) {
    const name = snap.productName(first.product_id) ?? first.concept ?? '';
    let qty = first.quantity;
    try {
      qty = formatQuantity(first.quantity);
    } catch {
      // se muestra tal cual
    }
    what = doc.kind === 'sale' || first.product_id ? `${name} · ${qty} ${unitLabel(first.unit, first.quantity)}` : name;
    if (lines.length > 1) what += ` y ${lines.length - 1} más`;
  }
  if (doc.kind === 'expense' && doc.category) what = `${expenseCategoryLabel(doc.category)}${what ? ' · ' + what : ''}`;
  return what;
}

export interface OpenBalance {
  record: LocalRecord<DocData>;
  doc: DocData;
  balance: DocumentBalance;
}

/** Documentos con saldo pendiente según los datos efectivos locales (por cobrar / por pagar). */
export function openBalances(snap: LocalSnapshot, kind: 'sale' | 'expense'): OpenBalance[] {
  const settlements = snap.settlements.map((r) => effectiveData(r)).filter((d): d is SettlementData => Boolean(d));
  const out: OpenBalance[] = [];
  for (const r of snap.documents) {
    const d = effectiveData(r);
    if (!d || d.kind !== kind || d.status !== 'confirmed' || d.document_role === 'reversal') continue;
    const reversedByPresent = snap.documents.some((o) => o.data.reverses_id === d.id && o.data.document_role === 'reversal');
    if (reversedByPresent) continue;
    const balance = documentBalance(d as unknown as FinanceDocument, settlements as unknown as FinanceSettlement[]);
    if (balance.balance_clp > 0) out.push({ record: r, doc: d, balance });
  }
  return out.sort((a, b) => (a.doc.due_on ?? a.doc.occurred_on).localeCompare(b.doc.due_on ?? b.doc.occurred_on));
}

/** Contrapartes usadas recientemente (contactos y nombres libres), más recientes primero. */
export function recentCounterparties(snap: LocalSnapshot, kind: 'sale' | 'expense', max = 6): Array<{ key: string; label: string; contactId: string | null }> {
  const contactName = new Map(snap.contacts.map((c) => [c.id, c.data.name] as const));
  const docs = [...snap.documents].filter((r) => r.data.kind === kind && r.data.document_role !== 'reversal').sort((a, b) => b.data.occurred_on.localeCompare(a.data.occurred_on) || b.updated_at_local.localeCompare(a.updated_at_local));
  const seen = new Set<string>();
  const out: Array<{ key: string; label: string; contactId: string | null }> = [];
  for (const r of docs) {
    const cid = r.data.contact_id ?? null;
    const label = (cid ? contactName.get(cid) : null) ?? r.data.counterparty_name ?? null;
    if (!label) continue;
    const key = cid ? `c:${cid}` : `n:${label.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, label, contactId: cid });
    if (out.length >= max) return out;
  }
  for (const c of snap.contacts) {
    const key = `c:${c.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, label: c.data.name, contactId: c.id });
    if (out.length >= max) break;
  }
  return out;
}

export function counterpartyLabel(snap: LocalSnapshot, doc: DocData): string | null {
  if (doc.contact_id) {
    const c = snap.contacts.find((x) => x.id === doc.contact_id);
    if (c) return c.data.name;
  }
  return doc.counterparty_name ?? null;
}

export function statusCounts(snap: LocalSnapshot): Record<LocalRecordStatus, number> {
  const counts: Record<LocalRecordStatus, number> = { saved_local: 0, pending: 0, backed_up: 0, needs_review: 0 };
  for (const list of [snap.documents, snap.settlements, snap.harvests, snap.contacts, snap.movements] as Array<LocalRecord[]>) {
    for (const r of list) counts[r.sync_status]++;
  }
  return counts;
}

export type HistoryKind = 'sale' | 'expense' | 'receipt' | 'payment' | 'harvest' | 'contact' | 'movement';

export interface HistoryItem {
  key: string;
  entity: string;
  id: string;
  kind: HistoryKind;
  title: string;
  subtitle: string;
  amount: number | null;
  date: string;
  status: LocalRecordStatus;
  reviewMessage: string | null;
  record: LocalRecord;
}

export const KIND_LABELS: Readonly<Record<HistoryKind, string>> = {
  sale: 'Venta',
  expense: 'Gasto',
  receipt: 'Cobro',
  payment: 'Pago',
  harvest: 'Cosecha',
  contact: 'Contacto',
  movement: 'Movimiento de inventario',
};

export function historyItems(snap: LocalSnapshot): HistoryItem[] {
  const items: HistoryItem[] = [];
  const docById = new Map(snap.documents.map((d) => [d.id, d] as const));
  for (const r of snap.documents) {
    const d = r.data;
    const reversal = d.document_role === 'reversal';
    const cp = counterpartyLabel(snap, d);
    items.push({
      key: `d:${r.id}`,
      entity: 'financial_documents',
      id: r.id,
      kind: d.kind,
      title: `${reversal ? 'Reversa de ' + (d.kind === 'sale' ? 'venta' : 'gasto') : KIND_LABELS[d.kind]}${d.status === 'reversed' ? ' (revertida)' : ''}${cp ? ' · ' + cp : ''}`,
      subtitle: describeDocument(snap, d),
      amount: d.total_clp,
      date: d.occurred_on,
      status: r.sync_status,
      reviewMessage: r.review?.message ?? null,
      record: r as unknown as LocalRecord,
    });
  }
  for (const r of snap.settlements) {
    const s = r.data;
    const doc = docById.get(s.document_id);
    const cp = doc ? counterpartyLabel(snap, doc.data) : null;
    const kind: HistoryKind = s.kind === 'receipt' ? 'receipt' : 'payment';
    items.push({
      key: `s:${r.id}`,
      entity: 'settlements',
      id: r.id,
      kind,
      title: `${s.reverses_id ? 'Reversa de ' + KIND_LABELS[kind].toLowerCase() : KIND_LABELS[kind]}${s.status === 'in_review' ? ' (en revisión)' : s.status === 'reversed' ? ' (revertido)' : ''}${cp ? ' · ' + cp : ''}`,
      subtitle: doc ? `Sobre ${doc.data.kind === 'sale' ? 'venta' : 'gasto'} del ${formatDate(doc.data.occurred_on)}` : 'Documento no disponible en este teléfono',
      amount: s.amount_clp,
      date: s.occurred_on,
      status: r.sync_status,
      reviewMessage: r.review?.message ?? null,
      record: r as unknown as LocalRecord,
    });
  }
  for (const r of snap.harvests) {
    const h = r.data as { product_id?: string; quantity?: string; unit_code?: string; harvested_on?: string; quality?: string | null };
    let qty = h.quantity ?? '';
    try {
      if (qty) qty = formatQuantity(qty);
    } catch {
      // tal cual
    }
    items.push({
      key: `h:${r.id}`,
      entity: 'harvest_lots',
      id: r.id,
      kind: 'harvest',
      title: `Cosecha · ${snap.productName(h.product_id) ?? 'Producto'}`,
      subtitle: `${qty} ${h.unit_code ? unitLabel(h.unit_code, h.quantity) : ''}${h.quality ? ' · ' + h.quality : ''}`.trim(),
      amount: null,
      date: h.harvested_on ?? '',
      status: r.sync_status,
      reviewMessage: r.review?.message ?? null,
      record: r as unknown as LocalRecord,
    });
  }
  for (const r of snap.contacts) {
    if (r.sync_status === 'backed_up') continue; // los contactos respaldados no son «registros» del historial
    items.push({
      key: `c:${r.id}`,
      entity: 'contacts',
      id: r.id,
      kind: 'contact',
      title: `Contacto · ${r.data.name}`,
      subtitle: r.data.phone ?? '',
      amount: null,
      date: r.updated_at_local.slice(0, 10),
      status: r.sync_status,
      reviewMessage: r.review?.message ?? null,
      record: r as unknown as LocalRecord,
    });
  }
  return items.sort((a, b) => b.date.localeCompare(a.date) || b.record.updated_at_local.localeCompare(a.record.updated_at_local));
}
