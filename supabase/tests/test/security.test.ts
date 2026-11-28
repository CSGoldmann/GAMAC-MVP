/**
 * Aislamiento y privilegios (12.7, 13.5): CA11, CA12 (tablas financieras), acceso anónimo.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, IDS, TestDb, expectCode, expectDenied, saleOp, uuid } from '../src/harness';

let t: TestDb;
let tables: string[];
const FINANCIAL = ['contacts', 'financial_documents', 'document_lines', 'settlements', 'cost_allocations', 'crop_cycles',
  'harvest_lots', 'stock_movements', 'reservations', 'packaging_conversions', 'sync_conflicts', 'devices', 'order_document_links'];
const P1_SALE = 'd3200000-0000-4000-8000-000000000001';
const P1_CONTACT = 'd3000000-0000-4000-8000-000000000001';

beforeAll(async () => {
  t = await TestDb.create();
  tables = (await t.admin<{ tablename: string }>(`select tablename from pg_tables where schemaname = 'public' order by 1`))
    .map((r) => r.tablename);
});
afterAll(async () => t?.close());

describe('anon (clave publicable sin sesión)', () => {
  it('no puede leer ninguna tabla de public', async () => {
    const anon = t.asAnon();
    for (const table of tables) {
      await expectDenied(anon.query(`select * from public.${table} limit 1`));
    }
    await expectDenied(anon.query('select * from public.document_balances limit 1'));
  });

  it('no puede ejecutar RPC', async () => {
    const anon = t.asAnon();
    for (const fn of ['my_context', 'search_suppliers', 'demo_reset']) {
      await expectDenied(anon.rpc(fn));
    }
    await expectDenied(anon.rpc('sync_pull', { p_organization_id: IDS.orgP1 }));
    await expectDenied(anon.rpc('get_supplier', { p_supplier_profile_id: IDS.spP1 }));
  });
});

describe('CA11 — cuenta A solicita ID, resumen o cursor de la cuenta B', () => {
  it('lectura por ID adivinado devuelve vacío; RPC responde FORBIDDEN sin contenido', async () => {
    const p2 = t.asUser(EMAILS.p2);
    expect(await p2.query('select * from public.financial_documents where id = $1', [P1_SALE])).toEqual([]);
    expect(await p2.query('select * from public.contacts where id = $1', [P1_CONTACT])).toEqual([]);
    expect(await p2.query('select * from public.document_balances where document_id = $1', [P1_SALE])).toEqual([]);
    expect(await p2.query(`select * from public.organizations where id = $1`, [IDS.orgP1])).toEqual([]);
    const err = await expectCode(p2.rpc('report_summary', { p_organization_id: IDS.orgP1, p_from: '2026-01-01', p_to: '2026-12-31' }), 'FORBIDDEN');
    expect(err.message).not.toContain('30000');
    await expectCode(p2.rpc('inventory_balance', { p_organization_id: IDS.orgP1 }), 'FORBIDDEN');
    await expectCode(p2.rpc('sync_bootstrap', { p_organization_id: IDS.orgP1 }), 'FORBIDDEN');
  });

  it('no se puede referenciar un documento de otra organización en sync_push', async () => {
    const p2 = t.asUser(EMAILS.p2);
    const r = await p2.rpc('sync_push', {
      p_organization_id: IDS.orgP2, p_device_id: uuid(),
      p_operations: [{ operation_id: uuid(), schema_version: 1, command: 'create_settlement', entity_id: uuid(), base_version: 0,
        depends_on: [], payload: { document_id: P1_SALE, kind: 'receipt', occurred_on: '2026-11-20', amount_clp: 1000 } }],
    });
    // No revela que el documento existe en otra organización: se trata como referencia ausente.
    expect(r.results[0].status).toBe('dependency_pending');
    const s = await t.admin<{ n: number }>('select count(*)::int as n from public.settlements where document_id = $1', [P1_SALE]);
    expect(s[0].n).toBe(1); // solo el cobro DEMO original
  });

  it('usuario sin membresía no ve nada privado', async () => {
    const none = t.asUser(EMAILS.none);
    for (const table of FINANCIAL) {
      expect(await none.query(`select * from public.${table}`)).toEqual([]);
    }
    expect(await none.query('select * from public.organizations')).toEqual([]);
    expect(await none.query('select id from public.purchase_requests')).toEqual([]);
    await expectCode(none.rpc('search_suppliers', { p_filters: {} }), 'FORBIDDEN');
  });
});

describe('CA12 — comprador vs datos privados del proveedor; escritura directa prohibida', () => {
  it('el comprador no lee documentos financieros, contactos, costos ni inventario del proveedor', async () => {
    const b1 = t.asUser(EMAILS.b1);
    for (const table of FINANCIAL) {
      expect(await b1.query(`select * from public.${table}`), table).toEqual([]);
    }
    expect(await b1.query('select * from public.document_balances')).toEqual([]);
    expect(await b1.query('select * from public.audit_events where organization_id = $1', [IDS.orgP1])).toEqual([]);
  });

  it('authenticated no puede insertar/actualizar/borrar directamente en tablas financieras ni de marketplace', async () => {
    const p1 = t.asUser(EMAILS.p1);
    await expectDenied(p1.query(
      `insert into public.financial_documents (id, organization_id, kind, occurred_on, total_clp) values ($1, $2, 'sale', '2026-11-01', 1)`,
      [uuid(), IDS.orgP1]));
    await expectDenied(p1.query(`update public.financial_documents set total_clp = 1 where id = $1`, [P1_SALE]));
    await expectDenied(p1.query(`delete from public.settlements where organization_id = $1`, [IDS.orgP1]));
    await expectDenied(p1.query(`update public.settlements set amount_clp = 999999`));
    await expectDenied(p1.query(`insert into public.contacts (id, organization_id, name) values ($1, $2, 'x')`, [uuid(), IDS.orgP1]));
    await expectDenied(p1.query(`insert into public.stock_movements (organization_id, product_id, kind, quantity, unit_code, occurred_on)
      values ($1, $2, 'harvest', 1000, 'kg', '2026-11-01')`, [IDS.orgP1, IDS.tomate]));
    await expectDenied(p1.query(`update public.supplier_profiles set status = 'published'`));
    await expectDenied(p1.query(`insert into public.processed_operations (organization_id, operation_id, command, payload_hash, result)
      values ($1, $2, 'x', 'x', '{}')`, [IDS.orgP1, uuid()]));
    await expectDenied(p1.query('select * from public.change_log'));
    await expectDenied(p1.query('select * from public.processed_operations'));
    const b1 = t.asUser(EMAILS.b1);
    await expectDenied(b1.query(`update public.purchase_requests set remaining_quantity = 0`));
    await expectDenied(b1.query(`insert into public.supplier_favorites (buyer_organization_id, supplier_profile_id) values ($1, $2)`,
      [IDS.orgB1, IDS.spP1]));
    await expectDenied(b1.query(`update public.orders set status = 'completed'`));
    await expectDenied(b1.query(`insert into public.memberships (user_id, organization_id, role) values ($1, $2, 'owner')`,
      [t.userId(EMAILS.b1), IDS.orgP1]));
  });

  it('la única escritura directa es el nombre del propio perfil', async () => {
    const p1 = t.asUser(EMAILS.p1);
    await p1.query(`update public.profiles set full_name = 'Productor DEMO renombrado'`);
    const rows = await t.admin<{ full_name: string }>('select full_name from public.profiles where full_name = $1', ['Productor DEMO renombrado']);
    expect(rows).toHaveLength(1);
  });

  it('el productor sí lee su propio cuaderno vía RLS', async () => {
    const p1 = t.asUser(EMAILS.p1);
    const docs = await p1.query<{ id: string }>('select id from public.financial_documents order by occurred_on');
    expect(docs.map((d) => d.id)).toContain(P1_SALE);
    const r = await p1.rpc('sync_push', { p_organization_id: IDS.orgP1, p_device_id: uuid(), p_operations: [saleOp({ quantity: '1', price: '1' })] });
    expect(r.results[0].status).toBe('accepted');
  });
});
