/**
 * Migración 20261127000200_integration.sql: huecos de backend detectados al integrar las tres apps (I1–I10).
 * Cada bloque cita el hallazgo de la revisión de las apps (PW-xx productor-web, EW-xx empresas-web) o el CA.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-ignore módulos JS sin declaraciones de tipos
import { attemptSql } from '../../../scripts/odepa/fetch.mjs';
// @ts-ignore
import { analyze, buildSql, loadProductMap } from '../../../scripts/odepa/import.mjs';
import { EMAILS, IDS, TestDb, expectCode, expectDenied, uuid } from '../src/harness';

const COLLAB = 'colaborador-integracion@demo.hortinexo.test';
const ADVISOR = 'asesor-integracion@demo.hortinexo.test';

let t: TestDb;
let today: string;
const p1 = () => t.asUser(EMAILS.p1);
const p2 = () => t.asUser(EMAILS.p2);
const b1 = () => t.asUser(EMAILS.b1);
const b2 = () => t.asUser(EMAILS.b2);

beforeAll(async () => {
  t = await TestDb.create();
  today = (await t.admin<{ d: string }>(`select private.today_cl()::text as d`))[0]!.d;
  for (const [email, role] of [[COLLAB, 'collaborator'], [ADVISOR, 'advisor']] as const) {
    const id = await t.createUser(email);
    await t.admin(`insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)`, [id, IDS.orgP1, role]);
  }
});
afterAll(async () => t?.close());

const offerP = (id: string, requestId: string, org: string = IDS.orgP2, extra: Record<string, unknown> = {}) => ({
  p: { id, supplier_organization_id: org, request_id: requestId, quantity: '10', unit_code: 'kg', unit_price_clp: '700',
    includes_transport: false, tax_treatment: 'excluded', ...extra },
});

async function openRequest(qty = '100') {
  const id = uuid();
  await b1().rpc('create_purchase_request', {
    p: { buyer_organization_id: IDS.orgB1, id, product_id: IDS.lechuga, quantity: qty, unit_code: 'kg',
      expires_at: new Date(Date.now() + 5 * 86_400_000).toISOString() },
  });
  return id;
}

describe('I1 get_order (detalle sin descargar list_orders)', () => {
  let orderId: string;
  beforeAll(async () => {
    const req = await openRequest();
    const offer = uuid();
    await p2().rpc('submit_offer', offerP(offer, req));
    orderId = (await b1().rpc('select_offer', { p_offer_id: offer, p_confirm_hours: 48 })).id;
  });

  it('cada parte ve su vista: el proveedor con reserva/venta, el comprador sin ellas', async () => {
    const sup = await p2().rpc('get_order', { p_order_id: orderId });
    expect(sup).toMatchObject({ id: orderId, status: 'awaiting_supplier', supplier_organization_id: IDS.orgP2 });
    expect('reservation_status' in sup && 'sale_document_id' in sup).toBe(true);
    const buy = await b1().rpc('get_order', { p_order_id: orderId });
    expect(buy).toMatchObject({ id: orderId, buyer_organization_id: IDS.orgB1 });
    expect('reservation_status' in buy || 'sale_document_id' in buy).toBe(false);
    // Igual al elemento de list_orders (mismo order_json).
    const listed = (await b1().rpc('list_orders', { p_organization_id: IDS.orgB1 })).items.find((o: any) => o.id === orderId);
    expect(buy).toEqual(listed);
  });

  it('CA11: un tercero, un id inexistente y anon no obtienen nada', async () => {
    await expectCode(p1().rpc('get_order', { p_order_id: orderId }), 'NOT_FOUND');
    await expectCode(b2().rpc('get_order', { p_order_id: orderId }), 'NOT_FOUND');
    await expectCode(b1().rpc('get_order', { p_order_id: uuid() }), 'NOT_FOUND');
    await expectDenied(t.asAnon().rpc('get_order', { p_order_id: orderId }));
  });
});

describe('I2 submit_offer: una oferta vencida no bloquea otra (PW-01)', () => {
  it('se guarda como expired y se acepta la nueva; una vigente sí bloquea', async () => {
    const req = await openRequest();
    const first = uuid();
    await p2().rpc('submit_offer', offerP(first, req, IDS.orgP2, { valid_until: new Date(Date.now() + 3_600_000).toISOString() }));
    await expectCode(p2().rpc('submit_offer', offerP(uuid(), req)), 'OFFER_ALREADY_EXISTS');
    await t.admin(`update public.offers set valid_until = now() - interval '1 minute' where id = $1`, [first]);
    const second = uuid();
    const o = await p2().rpc('submit_offer', offerP(second, req));
    expect(o).toMatchObject({ id: second, status: 'submitted' });
    expect((await t.admin<{ status: string }>(`select status from public.offers where id = $1`, [first]))[0]!.status).toBe('expired');
    // my_offer pasa a ser la nueva; el comprador ve la vencida como 'expired' (no seleccionable).
    expect((await p2().rpc('get_purchase_request', { p_id: req })).my_offer.id).toBe(second);
    const items = (await b1().rpc('list_offers_for_request', { p_request_id: req })).items;
    expect(items.map((i: any) => [i.id, i.status]).sort()).toEqual([[first, 'expired'], [second, 'submitted']].sort());
    // Guardada como 'expired': ya no se puede seleccionar (antes respondía OFFER_EXPIRED por la vigencia).
    await expectCode(b1().rpc('select_offer', { p_offer_id: first, p_confirm_hours: 48 }), 'OFFER_NOT_AVAILABLE');
  });
});

describe('I3/I4 offer_json y buyer_dashboard (EW-03, EW-04, EW-05)', () => {
  it('offer_json informa si la ficha del proveedor sigue publicada', async () => {
    const req = await openRequest();
    const id = uuid();
    const o = await p2().rpc('submit_offer', offerP(id, req));
    expect(o).toMatchObject({ supplier_profile_id: IDS.spP2, supplier_profile_status: 'published', supplier_available: true });
    await p2().rpc('withdraw_supplier_profile', { p_organization_id: IDS.orgP2 });
    const item = (await b1().rpc('list_offers_for_request', { p_request_id: req })).items.find((i: any) => i.id === id);
    expect(item).toMatchObject({ supplier_profile_status: 'withdrawn', supplier_available: false });
    await p2().rpc('publish_supplier_profile', { p_organization_id: IDS.orgP2 });
  });

  it('offers_received_count solo cuenta ofertas vigentes de solicitudes vigentes; overdue cuenta plazos vencidos', async () => {
    const before = await b1().rpc('buyer_dashboard', { p_buyer_organization_id: IDS.orgB1 });
    const req = await openRequest();
    const live = uuid();
    await p2().rpc('submit_offer', offerP(live, req));
    const req2 = await openRequest();
    const stale = uuid();
    await p1().rpc('submit_offer', offerP(stale, req2, IDS.orgP1, { valid_until: new Date(Date.now() + 3_600_000).toISOString() }));
    const mid = await b1().rpc('buyer_dashboard', { p_buyer_organization_id: IDS.orgB1 });
    expect(mid.offers_received_count).toBe(before.offers_received_count + 2);
    // Oferta vencida por vigencia y solicitud vencida: dejan de contar.
    await t.admin(`update public.offers set valid_until = now() - interval '1 minute' where id = $1`, [stale]);
    await t.admin(`update public.purchase_requests set expires_at = now() - interval '1 minute' where id = $1`, [req]);
    const after = await b1().rpc('buyer_dashboard', { p_buyer_organization_id: IDS.orgB1 });
    expect(after.offers_received_count).toBe(before.offers_received_count);

    // Pedido esperando al proveedor con plazo vencido.
    const req3 = await openRequest();
    const off3 = uuid();
    await p2().rpc('submit_offer', offerP(off3, req3));
    const order = await b1().rpc('select_offer', { p_offer_id: off3, p_confirm_hours: 24 });
    const d1 = await b1().rpc('buyer_dashboard', { p_buyer_organization_id: IDS.orgB1 });
    await t.admin(`update public.orders set confirm_deadline = now() - interval '1 minute' where id = $1`, [order.id]);
    const d2 = await b1().rpc('buyer_dashboard', { p_buyer_organization_id: IDS.orgB1 });
    expect(d2.awaiting_supplier_overdue_count).toBe(d1.awaiting_supplier_overdue_count + 1);
    expect(d2.orders_by_status.awaiting_supplier).toBe(d1.orders_by_status.awaiting_supplier);
  });
});

describe('I5 search_suppliers con región y comuna normalizadas (EW-01)', () => {
  it('zone_key: mayúsculas, tildes, ñ y espacios', async () => {
    const r = await t.admin<{ a: string; b: string; c: string; d: string | null }>(
      `select private.zone_key('  Viña   del Mar ') a, private.zone_key('VINA DEL MAR') b, private.zone_key('O’Higgins') c, private.zone_key('   ') d`);
    expect(r[0]).toEqual({ a: 'vina del mar', b: 'vina del mar', c: "o'higgins", d: null });
  });

  it('«rengo», « RENGO » y «o’higgins» encuentran la ficha de Rengo; una comuna distinta no', async () => {
    const find = async (f: Record<string, unknown>) =>
      (await b1().rpc('search_suppliers', { p_filters: { limit: 50, ...f } })).items.map((i: any) => i.supplier_profile_id);
    expect(await find({ comuna: 'rengo' })).toEqual([IDS.spP1]);
    expect(await find({ comuna: ' RENGO ', region: 'o’higgins' })).toEqual([IDS.spP1]);
    expect(await find({ comuna: 'buin', region: 'metropolitana' })).toEqual([IDS.spP2]);
    expect(await find({ comuna: 'Rengos' })).toEqual([]);
  });
});

describe('I6 publicar / retirar ficha: solo owner', () => {
  it('collaborator y advisor reciben FORBIDDEN; el owner puede (y queda auditado)', async () => {
    for (const email of [COLLAB, ADVISOR]) {
      await expectCode(t.asUser(email).rpc('withdraw_supplier_profile', { p_organization_id: IDS.orgP1 }), 'FORBIDDEN');
      await expectCode(t.asUser(email).rpc('publish_supplier_profile', { p_organization_id: IDS.orgP1 }), 'FORBIDDEN');
    }
    // El colaborador sigue pudiendo editar la ficha (registrar operaciones comerciales según permiso).
    const sp = await t.asUser(COLLAB).rpc('upsert_supplier_profile', { p: { organization_id: IDS.orgP1, capacity_note: 'DEMO colaborador' } });
    expect(sp.status).toBe('published');
    await p1().rpc('withdraw_supplier_profile', { p_organization_id: IDS.orgP1 });
    await p1().rpc('publish_supplier_profile', { p_organization_id: IDS.orgP1 });
    const audit = await t.admin<{ action: string }>(
      `select action from public.audit_events where organization_id = $1 and resource = 'supplier_profiles' order by id desc limit 2`, [IDS.orgP1]);
    expect(audit.map((a) => a.action)).toEqual(['publish', 'withdraw']);
  });
});

describe('I7 export_notebook: solo owner, auditado, paginado (PW-04, CA11, CA28)', () => {
  it('owner exporta documentos, líneas (con nombre de producto) y abonos; queda un evento de auditoría por exportación', async () => {
    const auditBefore = (await t.admin<{ n: number }>(`select count(*)::int n from public.audit_events where action = 'export'`))[0]!.n;
    const docs = await p1().rpc('export_notebook', { p_organization_id: IDS.orgP1, p_dataset: 'documents' });
    const nDocs = (await t.admin<{ n: number }>(`select count(*)::int n from public.financial_documents where organization_id = $1`, [IDS.orgP1]))[0]!.n;
    expect(nDocs).toBeGreaterThan(0);
    expect(docs.rows).toHaveLength(nDocs);
    expect(docs.next_offset).toBeNull();
    expect(docs.rows.every((r: any) => r.organization_id === IDS.orgP1 && !('created_by' in r))).toBe(true);
    const lines = await p1().rpc('export_notebook', { p_organization_id: IDS.orgP1, p_dataset: 'lines' });
    expect(lines.rows.some((r: any) => r.product_name === 'Tomate')).toBe(true);
    expect(typeof lines.rows[0].quantity).toBe('string');
    await p1().rpc('export_notebook', { p_organization_id: IDS.orgP1, p_dataset: 'settlements' });
    const audit = await t.admin<{ reason: string; actor_user_id: string }>(
      `select reason, actor_user_id from public.audit_events where action = 'export' order by id`);
    expect(audit.length).toBe(auditBefore + 3);
    expect(audit.slice(-3).map((a) => a.reason)).toEqual(['documents', 'lines', 'settlements']);
    expect(audit.at(-1)!.actor_user_id).toBe(t.userId(EMAILS.p1));
  });

  it('paginación: offset/limit cubren todo sin repetir y solo la primera página audita', async () => {
    const all = (await p1().rpc('export_notebook', { p_organization_id: IDS.orgP1, p_dataset: 'documents' })).rows.map((r: any) => r.id);
    const audit0 = (await t.admin<{ n: number }>(`select count(*)::int n from public.audit_events where action = 'export'`))[0]!.n;
    const got: string[] = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const page: any = await p1().rpc('export_notebook', { p_organization_id: IDS.orgP1, p_dataset: 'documents', p_offset: offset, p_limit: 1 });
      got.push(...page.rows.map((r: any) => r.id));
      offset = page.next_offset;
    }
    expect(got).toEqual(all);
    expect((await t.admin<{ n: number }>(`select count(*)::int n from public.audit_events where action = 'export'`))[0]!.n).toBe(audit0 + 1);
  });

  it('collaborator, advisor, otra organización, comprador y anon: denegado; parámetros inválidos rechazados', async () => {
    for (const email of [COLLAB, ADVISOR]) {
      await expectCode(t.asUser(email).rpc('export_notebook', { p_organization_id: IDS.orgP1, p_dataset: 'documents' }), 'FORBIDDEN');
    }
    await expectCode(p2().rpc('export_notebook', { p_organization_id: IDS.orgP1, p_dataset: 'documents' }), 'FORBIDDEN');
    await expectCode(b1().rpc('export_notebook', { p_organization_id: IDS.orgB1, p_dataset: 'documents' }), 'FORBIDDEN');
    await expectDenied(t.asAnon().rpc('export_notebook', { p_organization_id: IDS.orgP1, p_dataset: 'documents' }));
    await expectCode(p1().rpc('export_notebook', { p_organization_id: IDS.orgP1, p_dataset: 'contacts' }), 'VALIDATION_ERROR');
    await expectCode(p1().rpc('export_notebook', { p_organization_id: IDS.orgP1, p_dataset: 'documents', p_limit: 5000 }), 'VALIDATION_ERROR');
  });
});

describe('I8–I10 ODEPA: mercados, publicación por partes e intentos de descarga', () => {
  const FIX = join(__dirname, '..', 'fixtures', 'odepa');
  const productMap = loadProductMap();
  const source = (fileName: string) => ({
    source_url: `https://example.invalid/fixture/${fileName}`,
    resource_id: 'fixture-de-prueba',
    file_name: fileName,
    license: 'FIXTURE DE PRUEBA (no son precios reales)',
    downloaded_at: '2026-11-21T12:00:00Z',
  });

  it('I9: el lote dividido en partes no es visible hasta la última; las anteriores quedan «partial»', async () => {
    const a = analyze(readFileSync(join(FIX, 'odepa_fixture_v1.csv')), { source: source('odepa_fixture_v1.csv'), productMap, maxQuarantineRatio: 0.5 });
    expect(a.status).toBe('validated');
    const files = buildSql(a, { maxRowsPerFile: 3 });
    expect(files.length).toBe(3);
    const visible = async () => (await p1().query<{ n: number }>('select count(*)::int as n from public.price_observations'))[0]!.n;
    await t.db.exec(files[0].sql);
    await t.db.exec(files[1].sql);
    expect(await visible()).toBe(0);
    expect((await p1().query('select id from public.import_batches')).length).toBe(0);
    const st = await p1().rpc('odepa_status');
    expect(st).toMatchObject({ has_data: false, last_import_outcome: 'partial', import_in_progress: { parts_done: 2, parts: 3 } });
    await t.db.exec(files[2].sql);
    expect(await visible()).toBe(8);
    const runs = await t.admin<{ part: number; outcome: string }>(`select part, outcome from public.import_runs order by started_at, finished_at`);
    expect(runs.map((r) => [r.part, r.outcome])).toEqual([[1, 'partial'], [2, 'partial'], [3, 'published']]);
    const st2 = await p1().rpc('odepa_status');
    expect(st2).toMatchObject({ has_data: true, import_in_progress: null, last_import_outcome: 'published' });
    // Reaplicar las partes de un lote ya publicado: cada parte queda 'published' y no duplica (CA20).
    for (const f of files) await t.db.exec(f.sql);
    expect(await visible()).toBe(8);
  });

  it('I8: odepa_markets entrega los mercados distintos de lotes publicados, ordenados', async () => {
    const r = await b1().rpc('odepa_markets');
    const expected = (await p1().query<{ market: string }>('select distinct market from public.price_observations order by 1')).map((x) => x.market);
    expect(expected.length).toBeGreaterThan(0);
    expect(r.items.map((i: any) => i.market)).toEqual(expected);
    expect(r.items[0]).toMatchObject({ observations: expect.any(Number), last_observed_on: expect.any(String) });
    await expectDenied(t.asAnon().rpc('odepa_markets'));
  });

  it('I10 (CA21): una descarga fallida queda registrada y odepa_status la informa sin ocultar la última versión válida', async () => {
    const failed = attemptSql({ ok: false, code: 'DOWNLOAD_FAILED', message: "No se pudo conectar con https://datos.odepa.gob.cl: l'erreur \u0000 ENOTFOUND" },
      { resourceId: 'res-fixture', attemptedAt: '2026-11-28T10:00:00Z' });
    await t.db.exec(failed);
    const st = await b1().rpc('odepa_status');
    expect(st).toMatchObject({ has_data: true, last_check_at: '2026-11-28T10:00:00+00:00', last_check_outcome: 'download_failed' });
    expect(st.last_check_message).toMatch(/ENOTFOUND/);
    // Revisión posterior sin cambios: ya no hay mensaje de falla.
    await t.db.exec(attemptSql({ ok: true, unchanged: true, sha256: 'a'.repeat(64), size: 10, downloaded_at: '2026-11-21T12:00:00Z' },
      { resourceId: 'res-fixture', attemptedAt: '2026-11-28T11:00:00Z' }));
    expect(await b1().rpc('odepa_status')).toMatchObject({ last_check_outcome: 'unchanged', last_check_message: null });
    // Solo servidor: ni la tabla ni la función son accesibles con la Data API.
    await expectDenied(p1().query('select id from public.import_attempts'));
    await expectDenied(p1().query(`select private.odepa_record_attempt('{"outcome":"unchanged"}'::jsonb)`));
  });
});

describe('privilegios de los objetos nuevos (patrón 0900)', () => {
  it('anon no ejecuta ninguna función nueva; authenticated no ejecuta las server-only', async () => {
    const rows = await t.admin<{ fn: string; anon: boolean; auth: boolean }>(`
      select p.oid::regprocedure::text as fn,
             has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where (n.nspname, p.proname) in (('public','get_order'), ('public','export_notebook'), ('public','odepa_markets'),
                                       ('private','zone_key'), ('private','odepa_record_attempt'))
      order by 1`);
    expect(rows.length).toBe(5);
    expect(rows.filter((r) => r.anon)).toEqual([]);
    expect(rows.filter((r) => r.auth).map((r) => r.fn.split('(')[0]).sort()).toEqual(['export_notebook', 'get_order', 'odepa_markets']);
    const tbl = await t.admin<{ s: boolean; i: boolean }>(`select has_table_privilege('authenticated', 'public.import_attempts', 'SELECT') s,
      has_table_privilege('authenticated', 'public.import_attempts', 'INSERT') i`);
    expect(tbl[0]).toEqual({ s: false, i: false });
    void today;
  });
});
