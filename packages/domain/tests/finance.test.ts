import { describe, expect, it } from 'vitest';
import { computeSummary, documentBalance, type FinanceDocument, type FinanceSettlement } from '../src/index';

const P = { from: '2026-11-01', to: '2026-11-30' };
const doc = (id: string, kind: 'sale' | 'expense', total: number, extra: Partial<FinanceDocument> = {}): FinanceDocument => ({
  id,
  kind,
  occurred_on: '2026-11-10',
  total_clp: total,
  status: 'confirmed',
  document_role: 'normal',
  reverses_id: null,
  ...extra,
});
const st = (id: string, document_id: string, kind: 'receipt' | 'payment', amount: number, extra: Partial<FinanceSettlement> = {}): FinanceSettlement => ({
  id,
  document_id,
  kind,
  occurred_on: '2026-11-12',
  amount_clp: amount,
  status: 'applied',
  ...extra,
});

describe('CA05: venta 120.000 con cobros 50.000 + 20.000', () => {
  const docs = [doc('v1', 'sale', 120000)];
  const sets = [st('c1', 'v1', 'receipt', 50000), st('c2', 'v1', 'receipt', 20000)];
  it('por cobrar 50.000; ventas 120.000; cobros 70.000', () => {
    const s = computeSummary(docs, sets, P);
    expect(s.sales_clp).toBe(120000);
    expect(s.receipts_clp).toBe(70000);
    expect(s.receivable_clp).toBe(50000);
    expect(s.net_cash_flow_clp).toBe(70000);
    expect(s.recorded_result_clp).toBe(120000);
  });
  it('documentBalance parcial', () => {
    expect(documentBalance(docs[0]!, sets)).toMatchObject({ applied_clp: 70000, balance_clp: 50000, state: 'partial' });
  });
});

describe('CA07: gasto 35.000 con pago 10.000', () => {
  it('por pagar 25.000; gasto y pago separados', () => {
    const s = computeSummary([doc('g1', 'expense', 35000)], [st('p1', 'g1', 'payment', 10000)], P);
    expect(s.expenses_clp).toBe(35000);
    expect(s.payments_clp).toBe(10000);
    expect(s.payable_clp).toBe(25000);
    expect(s.net_cash_flow_clp).toBe(-10000);
    expect(s.recorded_result_clp).toBe(-35000);
  });
});

describe('CA09: corrección de venta confirmada por reversa + sustituto', () => {
  const original = doc('v1', 'sale', 120000, { status: 'reversed' });
  const reversal = doc('r1', 'sale', 120000, { document_role: 'reversal', reverses_id: 'v1' });
  const replacement = doc('v2', 'sale', 100000, { document_role: 'replacement', replaces_id: 'v1' });
  it('original y reversa trazables; reportes no duplican efecto', () => {
    const s = computeSummary([original, reversal, replacement], [], P);
    expect(s.sales_clp).toBe(100000);
    expect(s.receivable_clp).toBe(100000);
    expect(s.documents_count).toBe(1);
  });
  it('par revertido sin sustituto suma cero', () => {
    expect(computeSummary([original, reversal], [], P).sales_clp).toBe(0);
  });
  it('aunque el original aún figure confirmado, la reversa presente lo excluye', () => {
    expect(computeSummary([doc('v1', 'sale', 120000), reversal], [], P).sales_clp).toBe(0);
  });
});

describe('abonos en revisión y revertidos', () => {
  it('in_review no cuenta en saldos y se informa', () => {
    const s = computeSummary([doc('v1', 'sale', 120000)], [st('c1', 'v1', 'receipt', 100000), st('c2', 'v1', 'receipt', 50000, { status: 'in_review' })], P);
    expect(s.receipts_clp).toBe(100000);
    expect(s.receivable_clp).toBe(20000);
    expect(s.in_review_count).toBe(1);
  });
  it('abono revertido no cuenta', () => {
    const s = computeSummary(
      [doc('v1', 'sale', 120000)],
      [st('c1', 'v1', 'receipt', 50000, { status: 'reversed' }), st('c1r', 'v1', 'receipt', 50000, { reverses_id: 'c1' })],
      P,
    );
    expect(s.receipts_clp).toBe(0);
    expect(s.receivable_clp).toBe(120000);
  });
});

describe('período', () => {
  it('ventas fuera del período no suman, pero el exigible considera todo hasta la fecha final', () => {
    const docs = [doc('v0', 'sale', 40000, { occurred_on: '2026-10-05' }), doc('v1', 'sale', 120000)];
    const s = computeSummary(docs, [st('c0', 'v0', 'receipt', 10000, { occurred_on: '2026-11-02' })], P);
    expect(s.sales_clp).toBe(120000);
    expect(s.receipts_clp).toBe(10000);
    expect(s.receivable_clp).toBe(150000);
  });
  it('rechaza período inválido', () => {
    expect(() => computeSummary([], [], { from: '2026-12-01', to: '2026-11-01' })).toThrow();
    expect(() => computeSummary([], [], { from: '2026-02-30', to: '2026-03-01' })).toThrow();
  });
});
