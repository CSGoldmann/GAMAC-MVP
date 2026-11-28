/**
 * Cuaderno + sync_push: criterios CA03–CA09, dependencias y resumen (sección 14 y 17.2).
 * Se usa la organización DEMO «Hortalizas Demo El Peumo» (productor2), cuyo cuaderno parte vacío,
 * y períodos de fecha propios en cada caso para que los resúmenes sean independientes.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, IDS, TestDb, expectCode, expenseOp, op, saleOp, settlementOp, uuid, type Operation } from '../src/harness';

let t: TestDb;
const ORG = IDS.orgP2;
const DEVICE_A = uuid();
const DEVICE_B = uuid();

beforeAll(async () => {
  t = await TestDb.create();
});
afterAll(async () => t?.close());

const p2 = () => t.asUser(EMAILS.p2);
async function push(ops: Operation[], device = DEVICE_A) {
  const r = await p2().rpc('sync_push', { p_organization_id: ORG, p_device_id: device, p_operations: ops });
  return r.results as any[];
}
async function summary(from: string, to: string) {
  return p2().rpc('report_summary', { p_organization_id: ORG, p_from: from, p_to: to });
}

describe('sync_push — idempotencia y reglas financieras', () => {
  it('formato 15.3: venta aceptada con total recalculado en el servidor', async () => {
    const o = saleOp({ quantity: '200.0000', price: '600.0000' }, {}, { occurred_on: '2026-01-05', total_clp: 999 });
    const [r] = await push([o]);
    expect(r).toMatchObject({ operation_id: o.operation_id, status: 'accepted', entity_id: o.entity_id, server_version: 1, total_clp: 120000 });
    expect(r.warnings[0]).toMatchObject({ code: 'TOTAL_RECALCULATED', client_value: 999, server_value: 120000 });
    const [doc] = await p2().query('select total_clp::text, kind, status from public.financial_documents where id = $1', [o.entity_id]);
    expect(doc).toEqual({ total_clp: '120000', kind: 'sale', status: 'confirmed' });
  });

  it('total de línea = round(cantidad × precio) al peso, mitad hacia arriba', async () => {
    // 2,5 kg × 333,3333 = 833,33325 → 833 ; 1,5 × 0,5 → 0,75 → 1 ; 3 × 0,5 = 1,5 → 2
    const o = op('create_sale', {
      occurred_on: '2026-01-06', tax_treatment: 'not_specified', source: 'web',
      lines: [
        { product_id: IDS.tomate, quantity: '2.5', unit: 'kg', unit_price_clp: '333.3333' },
        { concept: 'Atados DEMO', quantity: '1.5', unit: 'kg', unit_price_clp: '0.5' },
        { concept: 'Bolsa DEMO', quantity: '3', unit: 'unidad', unit_price_clp: '0.5' },
      ],
    });
    const [r] = await push([o]);
    expect(r.status).toBe('accepted');
    expect(r.total_clp).toBe(833 + 1 + 2);
    const lines = await p2().query<{ line_total_clp: string }>(
      'select line_total_clp::text from public.document_lines where document_id = $1 order by line_no', [o.entity_id]);
    expect(lines.map((l) => l.line_total_clp)).toEqual(['833', '1', '2']);
  });

  it('CA03 — respuesta perdida y diez reintentos de la misma operación → un documento y un efecto', async () => {
    const o = saleOp({ quantity: '10', price: '1000' }, {}, { occurred_on: '2026-02-01' });
    const first = await push([o]);
    expect(first[0].status).toBe('accepted');
    for (let i = 0; i < 10; i++) {
      const [r] = await push([o]);
      expect(r.status).toBe('duplicate');
      expect(r.entity_id).toBe(o.entity_id);
      expect(r.server_version).toBe(1);
    }
    const docs = await p2().query<{ n: number }>('select count(*)::int as n from public.financial_documents where id = $1', [o.entity_id]);
    expect(docs[0].n).toBe(1);
    const s = await summary('2026-02-01', '2026-02-28');
    expect(s.sales_clp).toBe(10000);
    expect(s.documents_count).toBe(1);
  });

  it('CA04 — misma clave con payload distinto → IDEMPOTENCY_KEY_REUSED sin modificar la primera', async () => {
    const o = saleOp({ quantity: '5', price: '1000' }, {}, { occurred_on: '2026-02-10' });
    await push([o]);
    const altered = { ...o, payload: { ...o.payload, lines: [{ product_id: IDS.tomate, quantity: '50', unit: 'kg', unit_price_clp: '1000' }] } };
    const [r] = await push([altered]);
    expect(r).toMatchObject({ status: 'rejected', code: 'IDEMPOTENCY_KEY_REUSED', retryable: false });
    const [doc] = await p2().query<{ total_clp: string }>('select total_clp::text from public.financial_documents where id = $1', [o.entity_id]);
    expect(doc.total_clp).toBe('5000');
    // El reintento original sigue respondiendo duplicate.
    const [again] = await push([o]);
    expect(again.status).toBe('duplicate');
  });

  it('CA05 — venta 120.000 con cobros de 50.000 y 20.000 → por cobrar 50.000', async () => {
    const base = await summary('2026-03-01', '2026-03-31');
    const sale = saleOp({ quantity: '200.0000', price: '600.0000' }, {}, { occurred_on: '2026-03-02' });
    const c1 = settlementOp(sale.entity_id, 'receipt', 50000, { depends_on: [sale.operation_id] }, '2026-03-03');
    const c2 = settlementOp(sale.entity_id, 'receipt', 20000, { depends_on: [sale.operation_id] }, '2026-03-04');
    const res = await push([sale, c1, c2]);
    expect(res.map((r) => r.status)).toEqual(['accepted', 'accepted', 'accepted']);
    expect(res[2].balance_clp).toBe(50000);
    const s = await summary('2026-03-01', '2026-03-31');
    expect(s).toMatchObject({ sales_clp: 120000, receipts_clp: 70000, expenses_clp: 0, net_cash_flow_clp: 70000 });
    // Por cobrar es acumulado hasta p_to (incluye períodos anteriores): se mide el efecto de este caso.
    expect(s.receivable_clp - base.receivable_clp).toBe(50000);
    const [bal] = await p2().query<{ balance_clp: string }>('select balance_clp::text from public.document_balances where document_id = $1', [sale.entity_id]);
    expect(bal.balance_clp).toBe('50000');
  });

  it('CA06 — dos dispositivos aplican abonos que exceden el saldo → el segundo queda in_review y visible', async () => {
    const base = await summary('2026-04-01', '2026-04-30');
    const sale = saleOp({ quantity: '100', price: '1000' }, {}, { occurred_on: '2026-04-02' });
    await push([sale]);
    const fromA = settlementOp(sale.entity_id, 'receipt', 80000, {}, '2026-04-03');
    const fromB = settlementOp(sale.entity_id, 'receipt', 80000, {}, '2026-04-03');
    const [ra] = await push([fromA], DEVICE_A);
    const [rb] = await push([fromB], DEVICE_B);
    expect(ra).toMatchObject({ status: 'accepted', settlement_status: 'applied' });
    expect(rb).toMatchObject({ status: 'conflict', code: 'SETTLEMENT_EXCEEDS_BALANCE', settlement_status: 'in_review', balance_clp: 20000, retryable: false });
    // La entrada local no se pierde: existe en el servidor, en revisión, y con su conflicto abierto.
    const [st] = await p2().query('select status, review_reason from public.settlements where id = $1', [fromB.entity_id]);
    expect(st).toEqual({ status: 'in_review', review_reason: 'EXCEEDS_BALANCE' });
    const conflicts = await p2().query('select conflict_kind, status from public.sync_conflicts where entity_id = $1', [fromB.entity_id]);
    expect(conflicts).toEqual([{ conflict_kind: 'settlement_exceeds_balance', status: 'open' }]);
    const s = await summary('2026-04-01', '2026-04-30');
    expect(s).toMatchObject({ sales_clp: 100000, receipts_clp: 80000, in_review_count: 1 });
    expect(s.receivable_clp - base.receivable_clp).toBe(20000);
    // Reintento del abono en revisión: mismo resultado, sin duplicar.
    const [rb2] = await push([fromB], DEVICE_B);
    expect(rb2).toMatchObject({ status: 'conflict', code: 'SETTLEMENT_EXCEEDS_BALANCE', replayed: true });
    // El usuario corrige el duplicado revirtiéndolo: el conflicto queda resuelto.
    const fix = op('reverse_settlement', { settlement_id: fromB.entity_id, reason: 'Duplicado registrado en otro teléfono' });
    const [rf] = await push([fix], DEVICE_B);
    expect(rf.status).toBe('accepted');
    const [c] = await p2().query('select status, resolution from public.sync_conflicts where entity_id = $1', [fromB.entity_id]);
    expect(c).toEqual({ status: 'resolved', resolution: 'settlement_reversed' });
  });

  it('CA07 — gasto 35.000 con pago 10.000 → por pagar 25.000, gasto y pago separados', async () => {
    const exp = expenseOp('35000', {}, { occurred_on: '2026-05-02' });
    const pay = settlementOp(exp.entity_id, 'payment', 10000, { depends_on: [exp.operation_id] }, '2026-05-02');
    const res = await push([exp, pay]);
    expect(res.map((r) => r.status)).toEqual(['accepted', 'accepted']);
    const s = await summary('2026-05-01', '2026-05-31');
    expect(s).toMatchObject({ expenses_clp: 35000, payments_clp: 10000, payable_clp: 25000, sales_clp: 0, recorded_result_clp: -35000, net_cash_flow_clp: -10000 });
    expect(s.expenses_by_category).toEqual({ fertilizantes: 35000 });
    // Un cobro no se puede aplicar a un gasto.
    const [bad] = await push([settlementOp(exp.entity_id, 'receipt', 1000)]);
    expect(bad).toMatchObject({ status: 'rejected', code: 'SETTLEMENT_KIND_MISMATCH' });
  });

  it('CA08 — dos dispositivos editan el mismo contacto desde una versión antigua → VERSION_CONFLICT y sync_conflicts', async () => {
    const contactId = uuid();
    const [created] = await push([op('upsert_contact', { name: 'Cliente DEMO Vega', phone: '+56 9 1111 1111' }, { entity_id: contactId, base_version: 0 })]);
    expect(created).toMatchObject({ status: 'accepted', server_version: 1 });
    const [a] = await push([op('upsert_contact', { name: 'Cliente DEMO Vega Central' }, { entity_id: contactId, base_version: 1 })], DEVICE_A);
    expect(a).toMatchObject({ status: 'accepted', server_version: 2 });
    const bOp = op('upsert_contact', { name: 'Cliente DEMO Vega (B)', phone: '+56 9 2222 2222' }, { entity_id: contactId, base_version: 1 });
    const [b] = await push([bOp], DEVICE_B);
    expect(b).toMatchObject({
      status: 'conflict', code: 'VERSION_CONFLICT', base_version: 1, server_version: 2, retryable: false,
      message: 'Este contacto cambió en otro dispositivo. Revisa ambas versiones.',
    });
    expect(b.server_data.name).toBe('Cliente DEMO Vega Central');
    const [conf] = await p2().query('select * from public.sync_conflicts where id = $1', [b.conflict_id]);
    expect(conf).toMatchObject({ entity: 'contacts', entity_id: contactId, base_version: 1, server_version: 2, status: 'open', operation_id: bOp.operation_id });
    expect(conf.local_payload.name).toBe('Cliente DEMO Vega (B)');
    expect(conf.server_payload.name).toBe('Cliente DEMO Vega Central');
    // El servidor no se sobrescribió.
    const [c] = await p2().query('select name, version from public.contacts where id = $1', [contactId]);
    expect(c).toEqual({ name: 'Cliente DEMO Vega Central', version: 2 });
    const resolved = await p2().rpc('resolve_sync_conflict', { p_conflict_id: b.conflict_id, p_resolution: 'kept_server' });
    expect(resolved.status).toBe('resolved');
  });

  it('CA09 — reversa de venta: original y reversa trazables; el resumen no duplica', async () => {
    const sale = saleOp({ quantity: '40', price: '1000' }, {}, { occurred_on: '2026-06-02' });
    const base = await summary('2026-06-01', '2026-06-30');
    await push([sale]);
    const before = await summary('2026-06-01', '2026-06-30');
    expect(before.sales_clp).toBe(40000);

    const rev = op('reverse_document', { document_id: sale.entity_id, reason: 'Precio mal digitado', occurred_on: '2026-06-03' });
    const replacement = saleOp({ quantity: '40', price: '900' }, { depends_on: [rev.operation_id] }, { occurred_on: '2026-06-02', replaces_id: sale.entity_id });
    const res = await push([rev, replacement]);
    expect(res.map((r) => r.status)).toEqual(['accepted', 'accepted']);

    const docs = await p2().query<any>(
      `select id, status, document_role, reverses_id, replaces_id, total_clp::text
       from public.financial_documents where id in ($1, $2, $3) order by created_at_server`,
      [sale.entity_id, rev.entity_id, replacement.entity_id]);
    expect(docs).toEqual([
      { id: sale.entity_id, status: 'reversed', document_role: 'normal', reverses_id: null, replaces_id: null, total_clp: '40000' },
      { id: rev.entity_id, status: 'confirmed', document_role: 'reversal', reverses_id: sale.entity_id, replaces_id: null, total_clp: '40000' },
      { id: replacement.entity_id, status: 'confirmed', document_role: 'replacement', reverses_id: null, replaces_id: sale.entity_id, total_clp: '36000' },
    ]);
    const after = await summary('2026-06-01', '2026-06-30');
    expect(after).toMatchObject({ sales_clp: 36000, documents_count: 1, reversed_documents_count: 1 });
    expect(after.receivable_clp - base.receivable_clp).toBe(36000);
    // Revertir dos veces se rechaza.
    const [again] = await push([op('reverse_document', { document_id: sale.entity_id, reason: 'otra vez' })]);
    expect(again).toMatchObject({ status: 'rejected', code: 'ALREADY_REVERSED' });
  });

  it('reverse_document con abonos aplicados → SETTLEMENTS_PENDING', async () => {
    const sale = saleOp({ quantity: '10', price: '1000' }, {}, { occurred_on: '2026-06-10' });
    const rec = settlementOp(sale.entity_id, 'receipt', 5000, { depends_on: [sale.operation_id] }, '2026-06-10');
    await push([sale, rec]);
    const [r] = await push([op('reverse_document', { document_id: sale.entity_id, reason: 'error' })]);
    expect(r).toMatchObject({ status: 'rejected', code: 'SETTLEMENTS_PENDING' });
  });
});

describe('sync_push — dependencias, validación y límites', () => {
  it('dependency_pending: abono cuya venta aún no llega (sin registrar el resultado)', async () => {
    const sale = saleOp({ quantity: '3', price: '1000' }, {}, { occurred_on: '2026-07-01' });
    const rec = settlementOp(sale.entity_id, 'receipt', 1000, { depends_on: [sale.operation_id] }, '2026-07-01');
    const [pending] = await push([rec]);
    expect(pending).toMatchObject({ status: 'dependency_pending', code: 'DEPENDENCY_PENDING', retryable: true });
    // Sin depends_on declarado y referencia ausente → también se espera.
    const orphan = settlementOp(uuid(), 'receipt', 1000);
    const [pending2] = await push([orphan]);
    expect(pending2.status).toBe('dependency_pending');
    // Llega la venta y luego el abono se acepta con el mismo operation_id.
    const res = await push([sale, rec]);
    expect(res.map((r) => r.status)).toEqual(['accepted', 'accepted']);
  });

  it('dependencia rechazada → DEPENDENCY_FAILED', async () => {
    const bad = op('create_sale', { occurred_on: '2026-07-02', lines: [] });
    const rec = settlementOp(bad.entity_id, 'receipt', 1000, { depends_on: [bad.operation_id] });
    const res = await push([bad, rec]);
    expect(res[0]).toMatchObject({ status: 'rejected', code: 'VALIDATION_ERROR' });
    expect(res[1]).toMatchObject({ status: 'rejected', code: 'DEPENDENCY_FAILED' });
  });

  it('resultados por operación: un lote mixto no falla completo', async () => {
    const good = saleOp({ quantity: '1', price: '1000' }, {}, { occurred_on: '2026-07-03' });
    const badUnit = saleOp({ quantity: '1', price: '1000', unit: 'tonelada' }, {}, { occurred_on: '2026-07-03' });
    const badDecimals = saleOp({ quantity: '1.5', price: '1000', unit: 'cajon' }, {}, { occurred_on: '2026-07-03' });
    const negative = saleOp({ quantity: '-1', price: '1000' }, {}, { occurred_on: '2026-07-03' });
    const unknown = op('borrar_todo', {});
    const oldSchema = saleOp({ quantity: '1', price: '1' }, { schema_version: 99 });
    const res = await push([good, badUnit, badDecimals, negative, unknown, oldSchema]);
    expect(res.map((r) => [r.status, r.code])).toEqual([
      ['accepted', undefined],
      ['rejected', 'UNKNOWN_UNIT'],
      ['rejected', 'INVALID_QUANTITY'],
      ['rejected', 'INVALID_DECIMAL'],
      ['rejected', 'UNKNOWN_COMMAND'],
      ['rejected', 'UNSUPPORTED_SCHEMA_VERSION'],
    ]);
  });

  it('lote > 100 operaciones → BATCH_TOO_LARGE (error de lote)', async () => {
    const ops = Array.from({ length: 101 }, () => saleOp({ quantity: '1', price: '1' }));
    await expectCode(push(ops), 'BATCH_TOO_LARGE');
    const docs = await t.admin<{ n: number }>(`select count(*)::int as n from public.financial_documents where id = any($1::uuid[])`, [`{${ops.map((o) => o.entity_id).join(',')}}`]);
    expect(docs[0].n).toBe(0);
  });

  it('sin membresía o con rol de solo lectura no se puede escribir', async () => {
    await expectCode(t.asUser(EMAILS.none).rpc('sync_push', { p_organization_id: ORG, p_device_id: uuid(), p_operations: [] }), 'FORBIDDEN');
    await expectCode(t.asUser(EMAILS.p1).rpc('sync_push', { p_organization_id: ORG, p_device_id: uuid(), p_operations: [] }), 'FORBIDDEN');
    await expectCode(t.asUser(EMAILS.b1).rpc('sync_push', { p_organization_id: IDS.orgB1, p_device_id: uuid(), p_operations: [] }), 'FORBIDDEN');
  });

  it('CA26 — membresía revocada: las operaciones se bloquean al reconectar', async () => {
    const extra = 'colaborador-demo@demo.hortinexo.test';
    const uid = await t.createUser(extra);
    await t.admin(`insert into public.memberships (user_id, organization_id, role) values ($1, $2, 'collaborator')`, [uid, ORG]);
    const ok = await t.asUser(extra).rpc('sync_push', { p_organization_id: ORG, p_device_id: uuid(), p_operations: [saleOp({ quantity: '1', price: '10' })] });
    expect(ok.results[0].status).toBe('accepted');
    await t.admin(`update public.memberships set status = 'revoked' where user_id = $1`, [uid]);
    await expectCode(t.asUser(extra).rpc('sync_push', { p_organization_id: ORG, p_device_id: uuid(), p_operations: [saleOp({ quantity: '1', price: '10' })] }), 'FORBIDDEN');
    await expectCode(t.asUser(extra).rpc('sync_pull', { p_organization_id: ORG }), 'FORBIDDEN');
  });

  it('dispositivo revocado → DEVICE_REVOKED', async () => {
    const dev = uuid();
    await push([], dev);
    await t.admin('update public.devices set revoked_at = now() where id = $1', [dev]);
    await expectCode(push([saleOp({ quantity: '1', price: '1' })], dev), 'DEVICE_REVOKED');
  });

  it('contacto: tombstone con delete_contact y edición posterior no resucita', async () => {
    const id = uuid();
    await push([op('upsert_contact', { name: 'Contacto DEMO temporal' }, { entity_id: id })]);
    const [del] = await push([op('delete_contact', {}, { entity_id: id, base_version: 1 })]);
    expect(del).toMatchObject({ status: 'accepted', server_version: 2 });
    const [edit] = await push([op('upsert_contact', { name: 'Revivir' }, { entity_id: id, base_version: 2 })]);
    expect(edit).toMatchObject({ status: 'rejected', code: 'ENTITY_DELETED' });
  });

  it('report_summary: fórmula, cobertura y permisos', async () => {
    const s = await summary('2026-01-01', '2026-12-31');
    expect(s.formula.receivable_clp).toContain('menos cobros');
    expect(s.notes[0]).toContain('no equivale a utilidad');
    expect(s.sales_clp - s.expenses_clp).toBe(s.recorded_result_clp);
    expect(s.receipts_clp - s.payments_clp).toBe(s.net_cash_flow_clp);
    await expectCode(t.asUser(EMAILS.p1).rpc('report_summary', { p_organization_id: ORG, p_from: '2026-01-01', p_to: '2026-12-31' }), 'FORBIDDEN');
    await expectCode(summary('2026-12-31', '2026-01-01'), 'VALIDATION_ERROR');
  });
});

describe('Inventario mínimo (D08)', () => {
  it('cosecha + merma + venta offline con faltante → discrepancia visible, sin borrar la venta', async () => {
    const p1 = t.asUser(EMAILS.p1);
    const dev = uuid();
    const harvest = op('record_harvest', { product_id: IDS.lechuga, quantity: '100', unit: 'unidad', occurred_on: '2026-11-20', lot_code: 'DEMO-LEC-01' });
    const loss = op('record_stock_movement', { product_id: IDS.lechuga, kind: 'loss', quantity: '10', unit: 'unidad', occurred_on: '2026-11-21', note: 'Daño por helada DEMO' });
    const sale = saleOp({ quantity: '120', price: '500', product: IDS.lechuga, unit: 'unidad' }, {}, { occurred_on: '2026-11-22' });
    const r = await p1.rpc('sync_push', { p_organization_id: IDS.orgP1, p_device_id: dev, p_operations: [harvest, loss, sale] });
    expect(r.results.map((x: any) => x.status)).toEqual(['accepted', 'accepted', 'accepted']);
    const inv = await p1.rpc('inventory_balance', { p_organization_id: IDS.orgP1 });
    const lechuga = inv.items.find((i: any) => i.product_id === IDS.lechuga);
    expect(lechuga).toMatchObject({ on_hand: '-30.0000', discrepancy: true, unit_code: 'unidad' });
    // Las unidades no se mezclan: el tomate en kg sigue aparte.
    const tomate = inv.items.find((i: any) => i.product_id === IDS.tomate && i.unit_code === 'kg');
    expect(tomate.on_hand).toBe('500.0000');
  });
});

describe('Asignación de costos (13.2)', () => {
  it('la suma asignada a ciclos no supera el gasto', async () => {
    const exp = expenseOp('20000', {}, { occurred_on: '2026-08-01' });
    await push([exp]);
    const [line] = await t.admin<{ id: string }>('select id from public.document_lines where document_id = $1', [exp.entity_id]);
    const svc = t.asService();
    const [cycle] = await svc.query<{ id: string }>(
      `insert into public.crop_cycles (organization_id, product_id, name, started_on) values ($1, $2, 'Ciclo DEMO tomate', '2026-08-01') returning id`,
      [ORG, IDS.tomate]);
    await svc.query('insert into public.cost_allocations (organization_id, document_line_id, crop_cycle_id, amount_clp) values ($1, $2, $3, 15000)', [ORG, line.id, cycle.id]);
    await expectCode(
      svc.query('insert into public.cost_allocations (organization_id, document_line_id, crop_cycle_id, amount_clp) values ($1, $2, $3, 6000)', [ORG, line.id, cycle.id]),
      'ALLOCATION_EXCEEDS_EXPENSE');
  });
});
