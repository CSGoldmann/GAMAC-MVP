/**
 * Cuaderno financiero (lectura). Las ESCRITURAS van por sync_push (ver ./sync.ts, D01).
 * Backend:
 *   rpc('report_summary', { p_organization_id, p_from, p_to })
 *   from('financial_documents').select(DOC_COLUMNS)          (RLS: miembros)
 *   from('document_lines').select(LINE_COLUMNS + products(name))
 *   from('settlements').select(SETTLEMENT_COLUMNS)
 *   from('document_balances').select(BALANCE_COLUMNS)        (vista security_invoker)
 *   from('order_document_links').select('order_id, origin')  (venta generada por un pedido)
 *   from('contacts').select('id, name')                      (nombre del contacto vinculado)
 */
import type { DB } from '../supabase/types';
import { fail, ok, type Result } from '../errors';

export const DOC_COLUMNS =
  'id, organization_id, kind, contact_id, counterparty_name, occurred_on, due_on, currency, total_clp, status, document_role, reverses_id, replaces_id, tax_treatment, category, crop_cycle_id, notes, source, device_id, client_recorded_at, version, created_at_server, updated_at_server';

export const LINE_COLUMNS =
  'id, document_id, line_no, product_id, concept, quantity, unit_code, unit_price_clp, line_total_clp, category';

export const SETTLEMENT_COLUMNS =
  'id, document_id, kind, settlement_role, occurred_on, amount_clp, method, status, reverses_id, review_reason, notes, client_recorded_at, version, created_at_server';

export const BALANCE_COLUMNS =
  'document_id, kind, status, document_role, occurred_on, due_on, total_clp, applied_clp, balance_clp, in_review_count';

export interface FinancialDocumentRow {
  id: string;
  organization_id: string;
  kind: 'sale' | 'expense';
  contact_id: string | null;
  counterparty_name: string | null;
  occurred_on: string;
  due_on: string | null;
  currency: 'CLP';
  total_clp: number;
  status: 'confirmed' | 'reversed';
  document_role: 'normal' | 'reversal' | 'replacement';
  reverses_id: string | null;
  replaces_id: string | null;
  tax_treatment: 'included' | 'excluded' | 'not_specified';
  category: string | null;
  crop_cycle_id: string | null;
  notes: string | null;
  source: 'manual' | 'mobile' | 'web' | 'order';
  device_id: string | null;
  client_recorded_at: string | null;
  version: number;
  created_at_server: string;
  updated_at_server: string | null;
}

export interface DocumentLineRow {
  id: string;
  document_id: string;
  line_no: number;
  product_id: string | null;
  concept: string | null;
  quantity: number | string;
  unit_code: string;
  unit_price_clp: number | string;
  line_total_clp: number;
  category: string | null;
  products?: { name: string } | null;
}

export interface SettlementRow {
  id: string;
  document_id: string;
  kind: 'receipt' | 'payment';
  settlement_role: 'normal' | 'reversal';
  occurred_on: string;
  amount_clp: number;
  method: 'cash' | 'transfer' | 'other';
  status: 'applied' | 'in_review' | 'reversed';
  reverses_id: string | null;
  review_reason: string | null;
  notes: string | null;
  client_recorded_at: string | null;
  version: number;
  created_at_server: string;
}

export interface BalanceRow {
  document_id: string;
  kind: 'sale' | 'expense';
  status: 'confirmed' | 'reversed';
  document_role: 'normal' | 'reversal' | 'replacement';
  occurred_on: string;
  due_on: string | null;
  total_clp: number;
  applied_clp: number;
  balance_clp: number;
  in_review_count: number;
}

export interface ReportSummary {
  organization_id: string;
  from: string;
  to: string;
  currency: 'CLP';
  sales_clp: number;
  receipts_clp: number;
  expenses_clp: number;
  payments_clp: number;
  receivable_clp: number;
  payable_clp: number;
  net_cash_flow_clp: number;
  recorded_result_clp: number;
  documents_count: number;
  reversed_documents_count: number;
  in_review_count: number;
  expenses_by_category: Record<string, number>;
  formula: Record<string, string>;
  notes: string[];
}

export async function getReportSummary(sb: DB, orgId: string, from: string, to: string): Promise<Result<ReportSummary>> {
  const { data, error } = await sb.rpc('report_summary', { p_organization_id: orgId, p_from: from, p_to: to });
  if (error) return fail(error);
  return ok(data as ReportSummary);
}

export interface DocumentFilters {
  kind?: 'sale' | 'expense';
  from?: string;
  to?: string;
  /** vigente = confirmed normal|replacement; revertido = reversed; reversa = document_role reversal */
  state?: 'vigente' | 'revertido' | 'reversa';
  limit?: number;
}

export async function listDocuments(sb: DB, orgId: string, f: DocumentFilters = {}): Promise<Result<FinancialDocumentRow[]>> {
  let q = sb.from('financial_documents').select(DOC_COLUMNS).eq('organization_id', orgId);
  if (f.kind) q = q.eq('kind', f.kind);
  if (f.from) q = q.gte('occurred_on', f.from);
  if (f.to) q = q.lte('occurred_on', f.to);
  if (f.state === 'vigente') q = q.eq('status', 'confirmed').in('document_role', ['normal', 'replacement']);
  if (f.state === 'revertido') q = q.eq('status', 'reversed');
  if (f.state === 'reversa') q = q.eq('document_role', 'reversal');
  const { data, error } = await q
    .order('occurred_on', { ascending: false })
    .order('created_at_server', { ascending: false })
    .limit(f.limit ?? 200);
  if (error) return fail(error);
  return ok((data ?? []) as unknown as FinancialDocumentRow[]);
}

export async function recentDocuments(sb: DB, orgId: string, limit = 8): Promise<Result<FinancialDocumentRow[]>> {
  const { data, error } = await sb
    .from('financial_documents')
    .select(DOC_COLUMNS)
    .eq('organization_id', orgId)
    .order('created_at_server', { ascending: false })
    .limit(limit);
  if (error) return fail(error);
  return ok((data ?? []) as unknown as FinancialDocumentRow[]);
}

export async function getDocument(sb: DB, orgId: string, id: string): Promise<Result<FinancialDocumentRow | null>> {
  const { data, error } = await sb.from('financial_documents').select(DOC_COLUMNS).eq('organization_id', orgId).eq('id', id).maybeSingle();
  if (error) return fail(error);
  return ok((data ?? null) as unknown as FinancialDocumentRow | null);
}

/** Reversa que anula a un documento (si existe). */
export async function findReversalOf(sb: DB, orgId: string, id: string): Promise<Result<FinancialDocumentRow | null>> {
  const { data, error } = await sb.from('financial_documents').select(DOC_COLUMNS).eq('organization_id', orgId).eq('reverses_id', id).maybeSingle();
  if (error) return fail(error);
  return ok((data ?? null) as unknown as FinancialDocumentRow | null);
}

/** Sustituto de un documento revertido (si existe). */
export async function findReplacementOf(sb: DB, orgId: string, id: string): Promise<Result<FinancialDocumentRow | null>> {
  const { data, error } = await sb.from('financial_documents').select(DOC_COLUMNS).eq('organization_id', orgId).eq('replaces_id', id).maybeSingle();
  if (error) return fail(error);
  return ok((data ?? null) as unknown as FinancialDocumentRow | null);
}

export async function getDocumentLines(sb: DB, orgId: string, documentId: string): Promise<Result<DocumentLineRow[]>> {
  const { data, error } = await sb
    .from('document_lines')
    .select(`${LINE_COLUMNS}, products(name)`)
    .eq('organization_id', orgId)
    .eq('document_id', documentId)
    .order('line_no');
  if (error) return fail(error);
  return ok((data ?? []) as unknown as DocumentLineRow[]);
}

export async function getSettlements(sb: DB, orgId: string, documentId: string): Promise<Result<SettlementRow[]>> {
  const { data, error } = await sb
    .from('settlements')
    .select(SETTLEMENT_COLUMNS)
    .eq('organization_id', orgId)
    .eq('document_id', documentId)
    .order('occurred_on')
    .order('created_at_server');
  if (error) return fail(error);
  return ok((data ?? []) as unknown as SettlementRow[]);
}

export async function getBalances(sb: DB, orgId: string, documentIds: string[]): Promise<Result<Map<string, BalanceRow>>> {
  if (documentIds.length === 0) return ok(new Map());
  const { data, error } = await sb.from('document_balances').select(BALANCE_COLUMNS).eq('organization_id', orgId).in('document_id', documentIds);
  if (error) return fail(error);
  const rows = (data ?? []) as unknown as BalanceRow[];
  return ok(new Map(rows.map((r) => [r.document_id, r])));
}

export interface PendingItem {
  balance: BalanceRow;
  document: FinancialDocumentRow | undefined;
}

/** Cuentas pendientes: documentos vigentes con saldo > 0 (por cobrar = ventas, por pagar = gastos). */
export async function listPending(sb: DB, orgId: string): Promise<Result<PendingItem[]>> {
  const { data, error } = await sb
    .from('document_balances')
    .select(BALANCE_COLUMNS)
    .eq('organization_id', orgId)
    .eq('status', 'confirmed')
    .in('document_role', ['normal', 'replacement'])
    .gt('balance_clp', 0)
    .order('due_on', { ascending: true, nullsFirst: false })
    .order('occurred_on', { ascending: true })
    .limit(500);
  if (error) return fail(error);
  const balances = (data ?? []) as unknown as BalanceRow[];
  if (balances.length === 0) return ok([]);
  const docs = await sb.from('financial_documents').select(DOC_COLUMNS).eq('organization_id', orgId).in('id', balances.map((b) => b.document_id));
  if (docs.error) return fail(docs.error);
  const byId = new Map(((docs.data ?? []) as unknown as FinancialDocumentRow[]).map((d) => [d.id, d]));
  return ok(balances.map((b) => ({ balance: b, document: byId.get(b.document_id) })));
}

/** Si el documento fue generado al completar un pedido (CA15), devuelve el pedido. */
export async function getOrderLinkForDocument(sb: DB, orgId: string, documentId: string): Promise<Result<{ order_id: string } | null>> {
  const { data, error } = await sb
    .from('order_document_links')
    .select('order_id, origin')
    .eq('organization_id', orgId)
    .eq('document_id', documentId)
    .maybeSingle();
  if (error) return fail(error);
  return ok((data ?? null) as { order_id: string } | null);
}

export async function getContactName(sb: DB, orgId: string, contactId: string): Promise<string | null> {
  const { data } = await sb.from('contacts').select('id, name').eq('organization_id', orgId).eq('id', contactId).maybeSingle();
  return (data as { name?: string } | null)?.name ?? null;
}

/** Abonos por id (para «Requiere revisión»). */
export async function getSettlementsByIds(sb: DB, orgId: string, ids: string[]): Promise<Result<Map<string, SettlementRow>>> {
  if (ids.length === 0) return ok(new Map());
  const { data, error } = await sb.from('settlements').select(SETTLEMENT_COLUMNS).eq('organization_id', orgId).in('id', ids);
  if (error) return fail(error);
  return ok(new Map(((data ?? []) as unknown as SettlementRow[]).map((r) => [r.id, r])));
}
