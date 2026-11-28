/**
 * Revisión adversarial — EXACTITUD DE NEGOCIO frente a la especificación (8, 8.1, 8.2, 9.1–9.5,
 * 13.5, 14.3, 14.5, 15.3–15.4, CA03–CA09, CA13–CA16).
 *
 * Compara el SQL real (PGlite) con el dominio TS (`packages/domain`), que según D01/15.1 debe
 * aplicar las MISMAS reglas en todos los canales. Datos ficticios (DEMO).
 *
 * Ejecutar: cd supabase/tests && npx vitest run --config <config que incluya review/**>
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, IDS, TestDb, expenseOp, op, saleOp, settlementOp, uuid, type Operation } from '../src/harness';
import {
  MemoryStore,
  UNITS,
  canTransition,
  computeSummary,
  configureSyncContext,
  createSaleCommand,
  isExpenseCategory,
  EXPENSE_CATEGORIES,
  TEXT_LIMITS,
  lineTotalClp,
  type FinanceDocument,
  type FinanceSettlement,
} from '../../../packages/domain/src/index';

let t: TestDb;
let today: string;
const DEVICE_P1 = uuid();
const DEVICE_P2 = uuid();

beforeAll(async () => {
  t = await TestDb.create();
  today = (await t.admin<{ d: string }>(`select private.today_cl()::text as d`))[0].d;
});
afterAll(async () => t?.close());

const p1 = () => t.asUser(EMAILS.p1);
const p2 = () => t.asUser(EMAILS.p2);
const b1 = () => t.asUser(EMAILS.b1);
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

async function push(ops: Operation[], who: 'p1' | 'p2' = 'p2') {
  const s = who === 'p1' ? p1() : p2();
  const org = who === 'p1' ? IDS.orgP1 : IDS.orgP2;
  const dev = who === 'p1' ? DEVICE_P1 : DEVICE_P2;
  const r = await s.rpc('sync_push', { p_organization_id: org, p_device_id: dev, p_operations: ops });
  return r.results as any[];
}

// ---------------------------------------------------------------------------------------------
// 1. report_summary (SQL) ≡ computeSummary (TS) con los mismos datos
// ---------------------------------------------------------------------------------------------
describe('report_summary vs computeSummary — mismas cifras con los mismos datos', () => {
  it('varios escenarios: reversas, sustitutas, abonos en revisión, reversas de abonos, vencimientos y períodos', async () => {
    const s1 = saleOp({ quantity: '200', price: '600' }, {}, { occurred_on: '2026-03-05', due_on: '2026-04-05' }); // 120.000
    const r1a = settlementOp(s1.entity_id, 'receipt', 50000, { depends_on: [s1.operation_id] }, '2026-03-10');
    const r1b = settlementOp(s1.entity_id, 'receipt', 20000, { depends_on: [s1.operation_id] }, '2026-04-02');
    const r1c = settlementOp(s1.entity_id, 'receipt', 60000, { depends_on: [s1.operation_id] }, '2026-04-03'); // excede → in_review
    const e1 = expenseOp('35000', {}, { occurred_on: '2026-03-07', due_on: '2026-05-01' });
    const p1a = settlementOp(e1.entity_id, 'payment', 10000, { depends_on: [e1.operation_id] }, '2026-03-20');
    const s2 = saleOp({ quantity: '10', price: '4000' }, {}, { occurred_on: '2026-03-15' }); // 40.000 → se revierte
    const rev2 = op('reverse_document', { document_id: s2.entity_id, reason: 'DEMO precio mal anotado', occurred_on: '2026-04-01' },
      { depends_on: [s2.operation_id] });
    const repl2 = saleOp({ quantity: '10', price: '3600' }, {}, { occurred_on: '2026-03-15', replaces_id: s2.entity_id }); // 36.000
    const s3 = saleOp({ quantity: '2.5', price: '333.3333' }, {}, { occurred_on: '2026-04-20' }); // 833
    const r3 = settlementOp(s3.entity_id, 'receipt', 833, { depends_on: [s3.operation_id] }, '2026-04-21');
    const rr3 = op('reverse_settlement', { settlement_id: r3.entity_id, reason: 'DEMO cobro duplicado', occurred_on: '2026-05-02' },
      { depends_on: [r3.operation_id] });
    const e2 = expenseOp('12345', {}, { occurred_on: '2026-02-27' });
    const p2a = settlementOp(e2.entity_id, 'payment', 12345, { depends_on: [e2.operation_id] }, '2026-03-01');
    const res = await push([s1, r1a, r1b, r1c, e1, p1a, s2, rev2, repl2, s3, r3, rr3, e2, p2a]);
    expect(res.map((r) => r.status)).toEqual([
      'accepted', 'accepted', 'accepted', 'conflict', 'accepted', 'accepted', 'accepted', 'accepted', 'accepted',
      'accepted', 'accepted', 'accepted', 'accepted', 'accepted',
    ]);

    const docs = await t.admin<any>(
      `select id::text, kind, occurred_on::text, due_on::text, total_clp::int as total_clp, status, document_role,
              reverses_id::text, replaces_id::text, category
         from public.financial_documents where organization_id = $1`, [IDS.orgP2]);
    const sets = await t.admin<any>(
      `select id::text, document_id::text, kind, occurred_on::text, amount_clp::int as amount_clp, status, reverses_id::text
         from public.settlements where organization_id = $1`, [IDS.orgP2]);
    const tsDocs = docs as FinanceDocument[];
    const tsSets = sets as FinanceSettlement[];

    const periods: Array<[string, string]> = [
      ['2026-03-01', '2026-03-31'], ['2026-04-01', '2026-04-30'], ['2026-02-01', '2026-02-28'],
      ['2026-03-10', '2026-03-10'], ['2026-01-01', '2026-12-31'], ['2026-04-02', '2026-04-03'],
      ['2026-05-01', '2026-05-31'],
    ];
    const keys = ['sales_clp', 'receipts_clp', 'expenses_clp', 'payments_clp', 'receivable_clp', 'payable_clp',
      'net_cash_flow_clp', 'recorded_result_clp', 'documents_count', 'in_review_count'] as const;
    for (const [from, to] of periods) {
      const sql = await p2().rpc('report_summary', { p_organization_id: IDS.orgP2, p_from: from, p_to: to });
      const ts = computeSummary(tsDocs, tsSets, { from, to });
      const pick = (o: any) => Object.fromEntries(keys.map((k) => [k, Number(o[k])]));
      expect({ period: `${from}..${to}`, ...pick(sql) }).toEqual({ period: `${from}..${to}`, ...pick(ts) });
    }
    // Anclas de la especificación (CA05/CA07/CA09) sobre marzo.
    const march = computeSummary(tsDocs, tsSets, { from: '2026-03-01', to: '2026-03-31' });
    expect(march.sales_clp).toBe(120000 + 36000);
    expect(march.expenses_clp).toBe(35000);
    expect(march.payable_clp).toBe(25000);
  });
});

// ---------------------------------------------------------------------------------------------
// 2. Redondeo idéntico TS ↔ SQL (D03)
// ---------------------------------------------------------------------------------------------
describe('redondeo del total de línea: lineTotalClp (TS) ≡ round(numeric) (SQL)', () => {
  const cases: Array<[string, string, string]> = [
    ['0.5', 'kg', '1'], ['1', 'unidad', '0.5'], ['2.5', 'kg', '1'], ['1', 'unidad', '1.4999'], ['3', 'unidad', '0.1667'],
    ['0.333', 'kg', '1.5'], ['1.5', 'kg', '0.3333'], ['0.001', 'kg', '500'], ['1.005', 'kg', '100.5'], ['7', 'unidad', '0.0714'],
    ['7', 'unidad', '0.0715'], ['12345.678', 'kg', '9999.9999'], ['2.5', 'kg', '333.3333'], ['3', 'kg', '0.5'],
    ['0.125', 'kg', '4'], ['999.999', 'kg', '0.0005'], ['200', 'kg', '600'],
  ];
  it('cada línea guardada por sync_push coincide con lineTotalClp', async () => {
    const o = op('create_sale', {
      occurred_on: '2026-08-01', tax_treatment: 'not_specified', source: 'mobile',
      lines: cases.map(([q, u, p]) => ({ concept: `DEMO ${q}×${p}`, quantity: q, unit: u, unit_price_clp: p })),
    });
    const [r] = await push([o]);
    expect(r.status).toBe('accepted');
    const lines = await t.admin<any>(
      `select line_no, line_total_clp::text as lt from public.document_lines where document_id = $1 order by line_no`, [o.entity_id]);
    const sqlTotals = lines.map((l) => l.lt);
    const tsTotals = cases.map(([q, , p]) => lineTotalClp(q, p).toString());
    expect(sqlTotals).toEqual(tsTotals);
    expect(String(r.total_clp)).toBe(tsTotals.reduce((a, b) => a + BigInt(b), 0n).toString());
  });
});

// ---------------------------------------------------------------------------------------------
// 3. Importes y cantidades no positivos; misma regla en todos los canales (D01, 8.2)
// ---------------------------------------------------------------------------------------------
describe('importes ≤ 0 y validaciones del dominio replicadas en el servidor', () => {
  it('sync_push rechaza un documento normal con total $0 (el dominio TS lo rechaza con TOTAL_NOT_POSITIVE)', async () => {
    const zeroSale = saleOp({ quantity: '10', price: '0' }, {}, { occurred_on: '2026-08-02' });
    const zeroExpense = expenseOp('0', {}, { occurred_on: '2026-08-02' });
    const tinySale = saleOp({ quantity: '1', price: '0.0001' }, {}, { occurred_on: '2026-08-02' }); // 0,0001 → $0
    const res = await push([zeroSale, zeroExpense, tinySale]);
    expect(res.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
  });

  it('cantidades ≤ 0, negativos, abonos $0, cobro sobre gasto y pago sobre venta se rechazan', async () => {
    const sale = saleOp({ quantity: '1', price: '1000' }, {}, { occurred_on: '2026-08-03' });
    const exp = expenseOp('1000', {}, { occurred_on: '2026-08-03' });
    const res = await push([
      sale, exp,
      saleOp({ quantity: '0', price: '1000' }),
      saleOp({ quantity: '-1', price: '1000' }),
      saleOp({ quantity: '1', price: '-1000' }),
      settlementOp(sale.entity_id, 'receipt', 0),
      settlementOp(exp.entity_id, 'receipt', 100),
      settlementOp(sale.entity_id, 'payment', 100),
      op('record_harvest', { product_id: IDS.tomate, quantity: '0', unit: 'kg', occurred_on: '2026-08-03' }),
      saleOp({ quantity: '1.5', price: '1000', unit: 'cajon' }),
    ]);
    expect(res.slice(0, 2).map((r) => r.status)).toEqual(['accepted', 'accepted']);
    expect(res.slice(2).map((r) => [r.status, r.code])).toEqual([
      ['rejected', 'INVALID_QUANTITY'], ['rejected', 'INVALID_DECIMAL'], ['rejected', 'INVALID_DECIMAL'],
      ['rejected', 'VALIDATION_ERROR'], ['rejected', 'SETTLEMENT_KIND_MISMATCH'], ['rejected', 'SETTLEMENT_KIND_MISMATCH'],
      ['rejected', 'INVALID_QUANTITY'], ['rejected', 'INVALID_QUANTITY'],
    ]);
  });

  it('límite de contraparte igual en dominio y servidor (160): lo que el dominio guarda, el servidor lo acepta; 161 se rechaza en ambos', async () => {
    // Regresión BIZ-06: antes el dominio aceptaba hasta 200 y el SQL 160 → «Requiere revisión» tras sincronizar.
    expect(TEXT_LIMITS.counterparty_name).toBe(160);
    const store = new MemoryStore();
    await configureSyncContext(store, { organizationId: IDS.orgP2, deviceId: DEVICE_P2 });
    const local = await createSaleCommand(store, {
      occurred_on: '2026-08-04',
      counterparty_name: 'Feria DEMO '.padEnd(160, 'x'),
      lines: [{ product_id: IDS.tomate, quantity: '10', unit: 'kg', unit_price_clp: '700' }],
    });
    expect(local.message).toBe('Guardado en este teléfono');
    const e = local.operation;
    const [r] = await push([{ operation_id: e.operation_id, schema_version: e.schema_version, command: e.command,
      entity_id: e.entity_id, base_version: e.base_version, depends_on: e.depends_on, payload: e.payload }]);
    expect({ status: r.status, code: r.code }).toEqual({ status: 'accepted', code: undefined });

    const tooLong = 'Feria DEMO '.padEnd(161, 'x');
    await expect(createSaleCommand(store, {
      occurred_on: '2026-08-04', counterparty_name: tooLong,
      lines: [{ product_id: IDS.tomate, quantity: '1', unit: 'kg', unit_price_clp: '700' }],
    })).rejects.toMatchObject({ code: 'TOO_LONG', field: 'counterparty_name' });
    const [r2] = await push([saleOp({ quantity: '1', price: '700' }, {}, { counterparty_name: tooLong })]);
    expect(r2.status).toBe('rejected');
  });
});

// ---------------------------------------------------------------------------------------------
// 4. Idempotencia de TODOS los comandos de sync_push (13.5.2, CA03)
// ---------------------------------------------------------------------------------------------
describe('idempotencia: cada comando reintentado produce un único efecto', () => {
  it('los 9 comandos: primer envío accepted, reintentos duplicate, sin efectos extra', async () => {
    const count = async (sql: string, params: unknown[] = []) => Number((await t.admin<{ n: string }>(sql, params))[0].n);
    const contact = op('upsert_contact', { name: 'Cliente DEMO Idem' });
    const sale = saleOp({ quantity: '5', price: '1000' }, { depends_on: [] }, { occurred_on: '2026-09-01' });
    const expense = expenseOp('3000', {}, { occurred_on: '2026-09-01' });
    const settle = settlementOp(expense.entity_id, 'payment', 1000, { depends_on: [expense.operation_id] }, '2026-09-02');
    const revSettle = op('reverse_settlement', { settlement_id: settle.entity_id, reason: 'DEMO' }, { depends_on: [settle.operation_id] });
    const revDoc = op('reverse_document', { document_id: sale.entity_id, reason: 'DEMO' }, { depends_on: [sale.operation_id] });
    const edit = op('upsert_contact', { name: 'Cliente DEMO Idem v2' }, { entity_id: contact.entity_id, base_version: 1, depends_on: [contact.operation_id] });
    const del = op('delete_contact', {}, { entity_id: contact.entity_id, base_version: 2, depends_on: [edit.operation_id] });
    const harvest = op('record_harvest', { product_id: IDS.cebolla, quantity: '40', unit: 'kg', occurred_on: '2026-09-01' });
    const loss = op('record_stock_movement', { product_id: IDS.cebolla, kind: 'loss', quantity: '3', unit: 'kg', occurred_on: '2026-09-02' });
    const all = [contact, sale, expense, settle, revSettle, revDoc, edit, del, harvest, loss];

    const snapshot = async () => ({
      docs: await count(`select count(*) n from public.financial_documents where organization_id = $1`, [IDS.orgP2]),
      lines: await count(`select count(*) n from public.document_lines where organization_id = $1`, [IDS.orgP2]),
      sets: await count(`select count(*) n from public.settlements where organization_id = $1`, [IDS.orgP2]),
      lots: await count(`select count(*) n from public.harvest_lots where organization_id = $1`, [IDS.orgP2]),
      movs: await count(`select count(*) n from public.stock_movements where organization_id = $1`, [IDS.orgP2]),
      contactVersion: await count(`select version n from public.contacts where id = $1`, [contact.entity_id]),
      audits: await count(`select count(*) n from public.audit_events where organization_id = $1`, [IDS.orgP2]),
    });

    const first = await push(all);
    expect(first.map((r) => r.status)).toEqual(Array(all.length).fill('accepted'));
    const after1 = await snapshot();
    for (let i = 0; i < 3; i++) {
      const again = await push(all);
      expect(again.map((r) => r.status)).toEqual(Array(all.length).fill('duplicate'));
      expect(again.map((r) => r.entity_id)).toEqual(first.map((r) => r.entity_id));
    }
    // Mismo operation_id dos veces dentro de un mismo lote.
    const doubled = await push([harvest, harvest, loss, loss]);
    expect(doubled.map((r) => r.status)).toEqual(['duplicate', 'duplicate', 'duplicate', 'duplicate']);
    expect(await snapshot()).toEqual(after1);
  });
});

// ---------------------------------------------------------------------------------------------
// 5. Dependencias (14.3.2, 14.6) y contrato con el motor del dominio
// ---------------------------------------------------------------------------------------------
describe('dependency_pending / DEPENDENCY_FAILED coherentes con el contrato del dominio', () => {
  it('una venta que depende de la EDICIÓN en conflicto de un contacto ya existente se acepta (el motor TS la envía a propósito)', async () => {
    // El dominio (engine.planBatch) envía la operación dependiente cuando la dependencia es una
    // edición (base_version > 0) en revisión, porque el registro ya existe en el servidor.
    const c = op('upsert_contact', { name: 'Comprador DEMO Dep' });
    const editA = op('upsert_contact', { name: 'Comprador DEMO Dep (A)' }, { entity_id: c.entity_id, base_version: 1 });
    const staleB = op('upsert_contact', { name: 'Comprador DEMO Dep (B)' }, { entity_id: c.entity_id, base_version: 1 });
    const sale = saleOp({ quantity: '1', price: '5000' }, { depends_on: [staleB.operation_id] },
      { occurred_on: '2026-09-10', contact_id: c.entity_id });
    const res = await push([c, editA, staleB, sale]);
    expect(res.slice(0, 3).map((r) => r.status)).toEqual(['accepted', 'accepted', 'conflict']);
    expect({ status: res[3].status, code: res[3].code }).toEqual({ status: 'accepted', code: undefined });
  });

  it('dependencia en el mismo lote, antes: se procesa en orden; después: dependency_pending sin registrar', async () => {
    const sale = saleOp({ quantity: '2', price: '1000' }, {}, { occurred_on: '2026-09-11' });
    const rec = settlementOp(sale.entity_id, 'receipt', 1000, { depends_on: [sale.operation_id] }, '2026-09-11');
    const wrongOrder = await push([rec, sale]);
    expect(wrongOrder.map((r) => r.status)).toEqual(['dependency_pending', 'accepted']);
    const retry = await push([rec]);
    expect(retry[0].status).toBe('accepted');
  });
});

// ---------------------------------------------------------------------------------------------
// 6. Contrato de respuesta 15.3 / 15.4 y types.ts
// ---------------------------------------------------------------------------------------------
describe('contrato de respuesta de sync_push', () => {
  it('estados y campos coinciden con 15.3/15.4 y PushResult', async () => {
    const allowed = new Set(['accepted', 'duplicate', 'conflict', 'rejected', 'dependency_pending']);
    const c = op('upsert_contact', { name: 'Contacto DEMO Contrato' });
    const e1 = op('upsert_contact', { name: 'v2' }, { entity_id: c.entity_id, base_version: 1 });
    const e2 = op('upsert_contact', { name: 'v2b' }, { entity_id: c.entity_id, base_version: 1 });
    const r = await t.asUser(EMAILS.p2).rpc('sync_push', { p_organization_id: IDS.orgP2, p_device_id: DEVICE_P2, p_operations: [c, e1, e2] });
    expect(typeof r.server_time).toBe('string');
    for (const x of r.results) {
      expect(allowed.has(x.status)).toBe(true);
      expect(typeof x.operation_id).toBe('string');
    }
    expect(r.results[0]).toMatchObject({ operation_id: c.operation_id, status: 'accepted', entity_id: c.entity_id, server_version: 1 });
    expect(r.results[2]).toMatchObject({
      operation_id: e2.operation_id, status: 'conflict', code: 'VERSION_CONFLICT', base_version: 1, server_version: 2, retryable: false,
      message: 'Este contacto cambió en otro dispositivo. Revisa ambas versiones.',
    });
  });
});

// ---------------------------------------------------------------------------------------------
// 7. Marketplace: estados, saldos de solicitud, reservas (8.1, 9.5, 13.5.4/6, CA14–CA16)
// ---------------------------------------------------------------------------------------------
async function createRequest(qty = '100', over: Record<string, unknown> = {}) {
  return b1().rpc('create_purchase_request', {
    p: {
      buyer_organization_id: IDS.orgB1, product_id: IDS.tomate, quantity: qty, unit_code: 'kg', quality: 'Primera',
      destination_region: 'Metropolitana', destination_comuna: 'Santiago', expires_at: inDays(5),
      payment_terms: 'DEMO: 30 días', logistics: 'delivery', audience: 'open', ...over,
    },
  });
}
async function submitOffer(requestId: string, qty: string, who: 'p1' | 'p2' = 'p1', over: Record<string, unknown> = {}) {
  const s = who === 'p1' ? p1() : p2();
  return s.rpc('submit_offer', {
    p: { id: uuid(), supplier_organization_id: who === 'p1' ? IDS.orgP1 : IDS.orgP2, request_id: requestId, quantity: qty,
      unit_code: 'kg', unit_price_clp: '700', includes_transport: true, tax_treatment: 'excluded', delivery_date: today, ...over },
  });
}
async function stock() {
  const inv = await p1().rpc('inventory_balance', { p_organization_id: IDS.orgP1 });
  const row = inv.items.find((i: any) => i.product_id === IDS.tomate && i.unit_code === 'kg');
  return { on_hand: Number(row.on_hand), reserved: Number(row.reserved), available: Number(row.available) };
}
async function errCode(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'OK';
  } catch (e: any) {
    return e.hint ?? e.message;
  }
}

describe('estados comerciales y reservas', () => {
  it('transiciones inválidas básicas devuelven errores de negocio', async () => {
    const req = await createRequest('50');
    const o1 = await submitOffer(req.id, '50');
    const order = await b1().rpc('select_offer', { p_offer_id: o1.id });
    expect(await errCode(p1().rpc('complete_order', { p_order_id: order.id }))).toBe('INVALID_STATE'); // completar sin confirmar
    await b1().rpc('cancel_order', { p_order_id: order.id, p_reason: 'DEMO' });
    expect(await errCode(p1().rpc('confirm_order', { p_order_id: order.id }))).toBe('INVALID_STATE'); // confirmar cancelado

    const req2 = await createRequest('50');
    const o2 = await submitOffer(req2.id, '50', 'p2');
    await p2().rpc('withdraw_offer', { p_offer_id: o2.id });
    expect(await errCode(b1().rpc('select_offer', { p_offer_id: o2.id }))).toBe('OFFER_NOT_AVAILABLE');
    await b1().rpc('cancel_purchase_request', { p_id: req2.id });
    expect(await errCode(submitOffer(req2.id, '10'))).toBe('REQUEST_NOT_OPEN');
  });

  it('plazo de confirmación vencido: sin reserva retroactiva ni descuento de saldo', async () => {
    const before = await stock();
    const req = await createRequest('40');
    const o = await submitOffer(req.id, '40');
    const order = await b1().rpc('select_offer', { p_offer_id: o.id, p_confirm_hours: 1 });
    await t.admin(`update public.orders set confirm_deadline = now() - interval '1 minute' where id = $1`, [order.id]);
    expect(await errCode(p1().rpc('confirm_order', { p_order_id: order.id }))).toBe('CONFIRMATION_EXPIRED');
    expect(await stock()).toEqual(before);
    const [r] = await t.admin<any>(`select remaining_quantity::text rq, status from public.purchase_requests where id = $1`, [req.id]);
    expect(r).toEqual({ rq: '40.0000', status: 'published' });
  });

  it('remaining_quantity y cierre: la segunda confirmación que excede el saldo se rechaza', async () => {
    const req = await createRequest('100');
    const a = await submitOffer(req.id, '70', 'p1');
    const b = await submitOffer(req.id, '60', 'p2');
    const oa = await b1().rpc('select_offer', { p_offer_id: a.id });
    const ob = await b1().rpc('select_offer', { p_offer_id: b.id });
    await p1().rpc('confirm_order', { p_order_id: oa.id });
    expect(await errCode(p2().rpc('confirm_order', { p_order_id: ob.id }))).toBe('REQUEST_QUANTITY_EXCEEDED');
    const [r] = await t.admin<any>(`select remaining_quantity::text rq, status from public.purchase_requests where id = $1`, [req.id]);
    expect(r).toEqual({ rq: '30.0000', status: 'published' });
    await p1().rpc('cancel_order', { p_order_id: oa.id, p_reason: 'DEMO' });
  });

  it('complete_order tras entrega: una salida, reserva consumida, sin descontar dos veces', async () => {
    const before = await stock();
    const req = await createRequest('25');
    const o = await submitOffer(req.id, '25');
    const order = await b1().rpc('select_offer', { p_offer_id: o.id });
    await p1().rpc('confirm_order', { p_order_id: order.id });
    expect(await stock()).toEqual({ on_hand: before.on_hand, reserved: before.reserved + 25, available: before.available - 25 });
    await p1().rpc('record_delivery_event', { p_order_id: order.id, p: { kind: 'delivered' } });
    await p1().rpc('record_delivery_event', { p_order_id: order.id, p: { kind: 'delivered' } });
    const c1 = await p1().rpc('complete_order', { p_order_id: order.id });
    const c2 = await p1().rpc('complete_order', { p_order_id: order.id });
    expect(c2.document_id).toBe(c1.document_id);
    expect(await stock()).toEqual({ on_hand: before.on_hand - 25, reserved: before.reserved, available: before.available - 25 });
  });

  it('pedido en controversia (disputed) tras confirmar: debe poder cancelarse y liberar la reserva (8.1, 9.5; ORDER_TRANSITIONS)', async () => {
    expect(canTransition('order', 'disputed', 'cancelled')).toBe(true);
    const before = await stock();
    const req = await createRequest('30');
    const o = await submitOffer(req.id, '30');
    const order = await b1().rpc('select_offer', { p_offer_id: o.id });
    await p1().rpc('confirm_order', { p_order_id: order.id });
    await b1().rpc('record_delivery_event', { p_order_id: order.id, p: { kind: 'discrepancy', note: 'DEMO: calidad distinta' } });
    const code = await errCode(b1().rpc('cancel_order', { p_order_id: order.id, p_reason: 'DEMO: acuerdo de anular' }));
    const after = await stock();
    expect({ cancel: code, available: after.available }).toEqual({ cancel: 'OK', available: before.available });
  });

  it('pedido en controversia: la cancelación conserva los eventos y la reserva queda liberada; completar desde disputed también es posible', async () => {
    expect(canTransition('order', 'disputed', 'completed')).toBe(true);
    // a) Cancelar desde disputed: eventos conservados, reserva 'released', saldo de la solicitud restituido.
    const reqA = await createRequest('20');
    const oA = await submitOffer(reqA.id, '20');
    const ordA = await b1().rpc('select_offer', { p_offer_id: oA.id });
    await p1().rpc('confirm_order', { p_order_id: ordA.id });
    await b1().rpc('record_delivery_event', { p_order_id: ordA.id, p: { kind: 'discrepancy', note: 'DEMO: no llegó' } });
    const c = await p1().rpc('cancel_order', { p_order_id: ordA.id, p_reason: 'DEMO: anulado de común acuerdo' });
    expect(c.status).toBe('cancelled');
    const ev = await t.admin<{ kind: string }>('select kind from public.delivery_events where order_id = $1', [ordA.id]);
    expect(ev.map((e) => e.kind)).toEqual(['discrepancy']);
    const resA = await t.admin<{ status: string }>('select status from public.reservations where order_id = $1', [ordA.id]);
    expect(resA.map((r) => r.status)).toEqual(['released']);
    const [rq] = await t.admin<any>(`select remaining_quantity::text rq from public.purchase_requests where id = $1`, [reqA.id]);
    expect(rq.rq).toBe('20.0000');

    // b) Completar desde disputed: una sola salida (la reserva se consume) y una venta.
    const before = await stock();
    const reqB = await createRequest('10');
    const oB = await submitOffer(reqB.id, '10');
    const ordB = await b1().rpc('select_offer', { p_offer_id: oB.id });
    await p1().rpc('confirm_order', { p_order_id: ordB.id });
    await b1().rpc('record_delivery_event', { p_order_id: ordB.id, p: { kind: 'discrepancy', note: 'DEMO: peso distinto' } });
    const done = await p1().rpc('complete_order', { p_order_id: ordB.id });
    expect(done).toMatchObject({ duplicate: false });
    expect(done.order.status).toBe('completed');
    const resB = await t.admin<{ status: string }>('select status from public.reservations where order_id = $1', [ordB.id]);
    expect(resB.map((r) => r.status)).toEqual(['consumed']);
    const after = await stock();
    expect(Number(before.on_hand) - Number(after.on_hand)).toBe(10);
    expect(await errCode(p1().rpc('cancel_order', { p_order_id: ordB.id, p_reason: 'DEMO' }))).toBe('INVALID_STATE');
  });

  it('complete_order desde confirmed sin entrega: el dominio no permite confirmed → completed', async () => {
    expect(canTransition('order', 'confirmed', 'completed')).toBe(false);
    const req = await createRequest('5');
    const o = await submitOffer(req.id, '5');
    const order = await b1().rpc('select_offer', { p_offer_id: o.id });
    await p1().rpc('confirm_order', { p_order_id: order.id });
    expect(await errCode(p1().rpc('complete_order', { p_order_id: order.id }))).toBe('INVALID_STATE');
  });
});

// ---------------------------------------------------------------------------------------------
// 8. Catálogo de unidades: misma definición en servidor y dominio (8.2, 13.5.7)
// ---------------------------------------------------------------------------------------------
describe('unidades: public.units ≡ UNITS del dominio', () => {
  it('dimensión y decimales coinciden por código', async () => {
    const rows = await t.admin<any>(`select code, dimension, decimals from public.units order by code`);
    const sql = Object.fromEntries(rows.map((r) => [r.code, `${r.dimension}/${r.decimals}`]));
    const ts = Object.fromEntries(Object.values(UNITS).map((u) => [u.code, `${u.dimension}/${u.decimals}`]));
    expect(sql).toEqual(ts);
  });
});

describe('categorías de gasto: public.expense_categories ≡ EXPENSE_CATEGORIES del dominio', () => {
  it('mismos códigos y rótulos, en el mismo orden', async () => {
    const rows = await t.admin<{ code: string; label: string }>(`select code, label from public.expense_categories order by sort_order`);
    expect(rows).toEqual(EXPENSE_CATEGORIES.map((c) => ({ code: c.code, label: c.label })));
  });

  it('sync_push rechaza un gasto sin categoría o con una categoría desconocida (CATEGORY_REQUIRED, igual que el dominio)', async () => {
    const unknown = expenseOp('1000', {}, { occurred_on: '2026-08-05', category: 'insumos' });
    const missing = expenseOp('1000', {}, { occurred_on: '2026-08-05', category: undefined });
    const ok = expenseOp('1000', {}, { occurred_on: '2026-08-05', category: 'otros_insumos' });
    const res = await push([unknown, missing, ok]);
    expect(res.map((r) => [r.status, r.code ?? null])).toEqual([
      ['rejected', 'CATEGORY_REQUIRED'],
      ['rejected', 'CATEGORY_REQUIRED'],
      ['accepted', null],
    ]);
    expect(isExpenseCategory('insumos')).toBe(false);
    // Ningún gasto del servidor queda con un código que el teléfono no sepa rotular.
    const cats = await t.admin<{ category: string | null }>(`select distinct category from public.financial_documents where kind = 'expense'`);
    expect(cats.filter((c) => !isExpenseCategory(c.category))).toEqual([]);
  });
});
