// GENERADO — no editar; fuente: packages/domain
/**
 * Resumen financiero del cuaderno (spec 9.1, 9.3; IMPLEMENTACION §3 y RPC report_summary).
 *
 * Reglas:
 * - Documentos que cuentan: `status = 'confirmed'` y `document_role` 'normal' o 'replacement'.
 *   Un original revertido queda `status = 'reversed'` y su documento `reversal` no se suma:
 *   el par revertido se excluye completo y no duplica efecto (CA09). Por robustez, un documento
 *   cuyo id aparezca como `reverses_id` de una reversa presente también se excluye.
 * - Abonos que cuentan: `status = 'applied'`, sin `reverses_id` (las filas de reversa no suman)
 *   y no revertidos por otra fila presente. Los abonos `in_review` NO cuentan en saldos (CA06).
 * - Período [from, to] inclusivo sobre la fecha comercial `occurred_on` (YYYY-MM-DD).
 * - Por cobrar / por pagar: todo lo exigible hasta `to` (documentos con occurred_on ≤ to menos
 *   abonos aplicados con occurred_on ≤ to), sin saldos negativos por documento.
 *
 * Importes como `number` enteros (pesos); la suma se hace con bigint para evitar desbordes.
 */

import { clpToNumber, toClpBigint } from './money';

export type DocumentKind = 'sale' | 'expense';
export type DocumentStatus = 'confirmed' | 'reversed';
export type DocumentRole = 'normal' | 'reversal' | 'replacement';
export type SettlementKind = 'receipt' | 'payment';
export type SettlementStatus = 'applied' | 'in_review' | 'reversed';

export interface FinanceDocument {
  id: string;
  kind: DocumentKind;
  occurred_on: string;
  due_on?: string | null;
  total_clp: number | bigint;
  status: DocumentStatus;
  document_role?: DocumentRole;
  reverses_id?: string | null;
  replaces_id?: string | null;
  category?: string | null;
}

export interface FinanceSettlement {
  id: string;
  document_id: string;
  kind: SettlementKind;
  occurred_on: string;
  amount_clp: number | bigint;
  status: SettlementStatus;
  reverses_id?: string | null;
}

export interface Period {
  from: string;
  to: string;
}

export interface FinancialSummary {
  period: Period;
  sales_clp: number;
  receipts_clp: number;
  expenses_clp: number;
  payments_clp: number;
  receivable_clp: number;
  payable_clp: number;
  net_cash_flow_clp: number;
  recorded_result_clp: number;
  documents_count: number;
  in_review_count: number;
  formula: SummaryFormula;
}

export interface SummaryFormula {
  sales: string;
  receipts: string;
  expenses: string;
  payments: string;
  receivable: string;
  payable: string;
  net_cash_flow: string;
  recorded_result: string;
  disclaimer: string;
}

export const SUMMARY_FORMULA: SummaryFormula = {
  sales: 'Ventas registradas: suma de ventas confirmadas del período (normales y sustitutas); los pares revertidos no cuentan.',
  receipts: 'Cobros registrados: dinero recibido y aplicado a ventas en el período; no se suma otra vez como venta. Los abonos en revisión no cuentan.',
  expenses: 'Gastos registrados: costos o compras anotadas en el período, aunque estén pendientes de pago.',
  payments: 'Pagos registrados: dinero entregado y aplicado a gastos en el período.',
  receivable: 'Por cobrar: ventas exigibles hasta la fecha final menos cobros netos aplicados hasta esa fecha.',
  payable: 'Por pagar: gastos exigibles hasta la fecha final menos pagos netos aplicados hasta esa fecha.',
  net_cash_flow: 'Flujo neto registrado: cobros menos pagos del período.',
  recorded_result: 'Resultado registrado: ventas menos gastos del período.',
  disclaimer:
    '«Resultado registrado» no equivale a utilidad contable, tributaria ni económica completa: puede faltar asignar costos entre períodos, depreciación o trabajo familiar.',
};

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1) return false;
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= dim;
}

function inPeriod(date: string, p: Period): boolean {
  return date >= p.from && date <= p.to;
}

/** Documentos que producen efecto en reportes (excluye pares revertidos y reversas). */
export function effectiveDocuments<T extends FinanceDocument>(documents: readonly T[]): T[] {
  const reversedByPresent = new Set<string>();
  for (const d of documents) {
    if (d.document_role === 'reversal' && d.reverses_id) reversedByPresent.add(d.reverses_id);
  }
  return documents.filter(
    (d) => d.status === 'confirmed' && (d.document_role ?? 'normal') !== 'reversal' && !reversedByPresent.has(d.id),
  );
}

/** Abonos aplicados que cuentan en saldos (excluye in_review, revertidos y filas de reversa). */
export function effectiveSettlements<T extends FinanceSettlement>(settlements: readonly T[]): T[] {
  const reversedByPresent = new Set<string>();
  for (const s of settlements) if (s.reverses_id) reversedByPresent.add(s.reverses_id);
  return settlements.filter((s) => s.status === 'applied' && !s.reverses_id && !reversedByPresent.has(s.id));
}

export type BalanceState = 'pending' | 'partial' | 'settled' | 'reversed';

export interface DocumentBalance {
  document_id: string;
  total_clp: number;
  applied_clp: number;
  in_review_clp: number;
  balance_clp: number;
  state: BalanceState;
}

/**
 * Saldo de un documento: total − abonos aplicados (receipt para ventas, payment para gastos).
 * Los abonos en revisión se informan aparte y no reducen el saldo.
 */
export function documentBalance(doc: FinanceDocument, settlements: readonly FinanceSettlement[], asOf?: string): DocumentBalance {
  const expectedKind: SettlementKind = doc.kind === 'sale' ? 'receipt' : 'payment';
  const own = settlements.filter(
    (s) => s.document_id === doc.id && s.kind === expectedKind && (asOf === undefined || s.occurred_on <= asOf),
  );
  const applied = effectiveSettlements(own).reduce((acc, s) => acc + toClpBigint(s.amount_clp), 0n);
  const inReview = own.filter((s) => s.status === 'in_review').reduce((acc, s) => acc + toClpBigint(s.amount_clp), 0n);
  const total = toClpBigint(doc.total_clp);
  const isReversed = doc.status === 'reversed' || doc.document_role === 'reversal';
  let balance = isReversed ? 0n : total - applied;
  if (balance < 0n) balance = 0n;
  let state: BalanceState;
  if (isReversed) state = 'reversed';
  else if (balance === 0n) state = 'settled';
  else if (applied > 0n) state = 'partial';
  else state = 'pending';
  return {
    document_id: doc.id,
    total_clp: clpToNumber(total),
    applied_clp: clpToNumber(applied),
    in_review_clp: clpToNumber(inReview),
    balance_clp: clpToNumber(balance),
    state,
  };
}

export function computeSummary(
  documents: readonly FinanceDocument[],
  settlements: readonly FinanceSettlement[],
  period: Period,
): FinancialSummary {
  if (!isIsoDate(period.from) || !isIsoDate(period.to)) throw new RangeError('Período inválido: usa fechas AAAA-MM-DD.');
  if (period.from > period.to) throw new RangeError('La fecha inicial no puede ser posterior a la final.');

  const docs = effectiveDocuments(documents);
  const docById = new Map(docs.map((d) => [d.id, d] as const));
  const applied = effectiveSettlements(settlements).filter((s) => {
    const d = docById.get(s.document_id);
    // Un abono solo cuenta si su documento cuenta y el tipo es coherente.
    return d !== undefined && (d.kind === 'sale' ? s.kind === 'receipt' : s.kind === 'payment');
  });

  let sales = 0n;
  let expenses = 0n;
  let receipts = 0n;
  let payments = 0n;
  let documentsCount = 0;
  for (const d of docs) {
    if (!inPeriod(d.occurred_on, period)) continue;
    documentsCount++;
    if (d.kind === 'sale') sales += toClpBigint(d.total_clp);
    else expenses += toClpBigint(d.total_clp);
  }
  for (const s of applied) {
    if (!inPeriod(s.occurred_on, period)) continue;
    if (s.kind === 'receipt') receipts += toClpBigint(s.amount_clp);
    else payments += toClpBigint(s.amount_clp);
  }

  // Exigible hasta `to`.
  const appliedByDoc = new Map<string, bigint>();
  for (const s of applied) {
    if (s.occurred_on > period.to) continue;
    appliedByDoc.set(s.document_id, (appliedByDoc.get(s.document_id) ?? 0n) + toClpBigint(s.amount_clp));
  }
  let receivable = 0n;
  let payable = 0n;
  for (const d of docs) {
    if (d.occurred_on > period.to) continue;
    let bal = toClpBigint(d.total_clp) - (appliedByDoc.get(d.id) ?? 0n);
    if (bal < 0n) bal = 0n;
    if (d.kind === 'sale') receivable += bal;
    else payable += bal;
  }

  const inReviewCount = settlements.filter((s) => s.status === 'in_review' && s.occurred_on <= period.to).length;

  return {
    period: { from: period.from, to: period.to },
    sales_clp: clpToNumber(sales),
    receipts_clp: clpToNumber(receipts),
    expenses_clp: clpToNumber(expenses),
    payments_clp: clpToNumber(payments),
    receivable_clp: clpToNumber(receivable),
    payable_clp: clpToNumber(payable),
    net_cash_flow_clp: clpToNumber(receipts - payments),
    recorded_result_clp: clpToNumber(sales - expenses),
    documents_count: documentsCount,
    in_review_count: inReviewCount,
    formula: SUMMARY_FORMULA,
  };
}
