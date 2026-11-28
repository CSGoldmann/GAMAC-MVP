/**
 * Revisión adversarial — SEGURIDAD Y AISLAMIENTO (spec 12.7, 13.5, 16.1; CA11, CA12, CA33–CA36).
 *
 * Cada prueba ataca una superficie concreta. Si una prueba falla, existe el defecto que describe.
 * Ejecutar (la config del paquete solo incluye test/; review/vitest.config.ts incluye esta carpeta):
 *   cd supabase/tests && npx vitest run --config review/vitest.config.ts review/security.review.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, IDS, TestDb, expectCode, expectDenied, op, saleOp, uuid } from '../src/harness';

let t: TestDb;
let today: string;
const P1_SALE = 'd3200000-0000-4000-8000-000000000001';

const ADVISOR = 'asesor-revision@demo.hortinexo.test';
const COLLAB = 'colaborador-revision@demo.hortinexo.test';
const REVOKED = 'revocado-revision@demo.hortinexo.test';

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

beforeAll(async () => {
  t = await TestDb.create();
  today = (await t.admin<{ d: string }>(`select private.today_cl()::text as d`))[0].d;
  for (const [email, role] of [[ADVISOR, 'advisor'], [COLLAB, 'collaborator'], [REVOKED, 'collaborator']] as const) {
    const id = await t.createUser(email);
    await t.admin(`insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)`, [id, IDS.orgP1, role]);
  }
  await t.admin(`update public.memberships set status = 'revoked' where user_id = $1`, [t.userId(REVOKED)]);
});
afterAll(async () => t?.close());

async function createRequest(over: Record<string, unknown> = {}, email: string = EMAILS.b1, buyer: string = IDS.orgB1) {
  return t.asUser(email).rpc('create_purchase_request', {
    p: {
      buyer_organization_id: buyer, product_id: IDS.tomate, quantity: '100', unit_code: 'kg', expires_at: inDays(5),
      payment_terms: 'DEMO: 30 días', notes: 'Nota interna DEMO', logistics: 'delivery', audience: 'open', ...over,
    },
  });
}
async function submitOffer(email: string, supplier: string, requestId: string, over: Record<string, unknown> = {}) {
  return t.asUser(email).rpc('submit_offer', {
    p: { id: uuid(), supplier_organization_id: supplier, request_id: requestId, quantity: '10', unit_code: 'kg',
      unit_price_clp: '700', tax_treatment: 'excluded', delivery_date: today, ...over },
  });
}

// ---------------------------------------------------------------------------------------------
// 1. Privilegios de tabla (Data API): ninguna escritura ni mantenimiento para anon/authenticated
// ---------------------------------------------------------------------------------------------
describe('privilegios de tablas en public', () => {
  it('authenticated y anon no tienen INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER sobre ninguna tabla o vista', async () => {
    const rows = await t.admin<{ rel: string; role: string; priv: string }>(`
      select c.relname as rel, r.role, p.priv
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      cross join (values ('anon'), ('authenticated')) r(role)
      cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(priv)
      where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
        and has_table_privilege(r.role, c.oid, p.priv)
      order by 1, 2, 3`);
    expect(rows).toEqual([]);
  });

  it('authenticated no tiene MAINTAIN (PG17+: LOCK/VACUUM/ANALYZE/REINDEX) sobre ninguna tabla de public', async () => {
    // GRANT ALL de los default privileges de Supabase incluye MAINTAIN en Postgres 17; la migración 0900
    // solo revoca insert/update/delete/truncate/references/trigger a authenticated.
    const rows = await t.admin<{ rel: string }>(`
      select c.relname as rel from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'm', 'p')
        and has_table_privilege('authenticated', c.oid, 'MAINTAIN')
      order by 1`);
    expect(rows.map((r) => r.rel)).toEqual([]);
  });

  it('authenticated no puede bloquear en exclusiva una tabla financiera ni el feed técnico', async () => {
    const p2 = t.asUser(EMAILS.p2);
    await expectDenied(p2.query('lock table public.financial_documents in access exclusive mode'));
    await expectDenied(p2.query('lock table public.change_log in access exclusive mode'));
    await expectDenied(p2.query('lock table public.processed_operations in access exclusive mode'));
  });

  it('escritura directa denegada en CADA tabla de public para authenticated y anon', async () => {
    const tables = await t.admin<{ rel: string; col: string }>(`
      select c.relname as rel,
             (select a.attname from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                and a.attidentity = '' and a.attgenerated = ''
                and a.attname <> 'full_name' order by a.attnum limit 1) as col
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' order by 1`);
    for (const s of [t.asUser(EMAILS.p1), t.asUser(EMAILS.b1), t.asAnon()]) {
      for (const { rel, col } of tables) {
        await expectDenied(s.query(`insert into public.${rel} default values`));
        await expectDenied(s.query(`update public.${rel} set ${col} = ${col}`));
        await expectDenied(s.query(`delete from public.${rel}`));
        await expectDenied(s.query(`truncate public.${rel}`));
      }
    }
  });

  it('tablas técnicas ilegibles para authenticated (change_log, processed_operations, sync_state, import_quarantine)', async () => {
    const p1 = t.asUser(EMAILS.p1);
    for (const rel of ['change_log', 'processed_operations', 'sync_state', 'import_quarantine']) {
      await expectDenied(p1.query(`select * from public.${rel} limit 1`));
    }
  });

  it('todas las vistas de public son security_invoker', async () => {
    const rows = await t.admin<{ rel: string }>(`
      select c.relname as rel from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'v'
        and not coalesce('security_invoker=true' = any (c.reloptions) or 'security_invoker=on' = any (c.reloptions), false)`);
    expect(rows).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// 2. EXECUTE de funciones
// ---------------------------------------------------------------------------------------------
describe('EXECUTE de funciones (pg_proc)', () => {
  it('anon y PUBLIC no ejecutan ninguna función de public ni private', async () => {
    const rows = await t.admin<{ fn: string }>(`
      select n.nspname || '.' || p.proname as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private')
        and (has_function_privilege('anon', p.oid, 'EXECUTE')
             or exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                        where a.grantee = 0 and a.privilege_type = 'EXECUTE'))`);
    expect(rows).toEqual([]);
  });

  it('authenticated no ejecuta demo_reset ni prune_change_log, ni helpers privados que no usan las políticas', async () => {
    const rows = await t.admin<{ fn: string }>(`
      select n.nspname || '.' || p.proname as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and has_function_privilege('authenticated', p.oid, 'EXECUTE')`);
    const fns = rows.map((r) => r.fn);
    expect(fns).not.toContain('public.demo_reset');
    expect(fns).not.toContain('public.prune_change_log');
    const privateAllowed = ['private.is_member', 'private.has_role', 'private.is_buyer_user', 'private.profile_is_published',
      'private.request_buyer_org', 'private.request_supplier_viewer_org', 'private.can_read_request'];
    expect(fns.filter((f) => f.startsWith('private.') && !privateAllowed.includes(f))).toEqual([]);
    await expectDenied(t.asUser(EMAILS.p1).rpc('demo_reset'));
    await expectDenied(t.asUser(EMAILS.p1).rpc('prune_change_log'));
  });

  it('toda función SECURITY DEFINER de public/private fija search_path', async () => {
    const rows = await t.admin<{ fn: string }>(`
      select n.nspname || '.' || p.proname as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
    expect(rows).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// 3. Escalamiento: membresías/organizaciones propias y datos DEMO
// ---------------------------------------------------------------------------------------------
describe('escalamiento de privilegios', () => {
  it('crear una organización propia no da acceso a otras ni permite autoasignarse membresías', async () => {
    const email = 'atacante-revision@demo.hortinexo.test';
    await t.createUser(email);
    const a = t.asUser(email);
    const org = await a.rpc('create_organization', { p_name: 'Org atacante DEMO', p_kind: 'producer' });
    await expectDenied(a.query(`insert into public.memberships (user_id, organization_id, role) values ($1, $2, 'owner')`,
      [t.userId(email), IDS.orgP1]));
    await expectDenied(a.query(`update public.memberships set organization_id = $1 where organization_id = $2`, [IDS.orgP1, org.organization_id]));
    await expectDenied(a.query(`update public.memberships set role = 'owner'`));
    await expectDenied(a.query(`update public.organizations set is_demo = true`));
    expect(await a.query('select * from public.financial_documents where organization_id = $1', [IDS.orgP1])).toEqual([]);
    await expectCode(a.rpc('report_summary', { p_organization_id: IDS.orgP1, p_from: '2026-01-01', p_to: '2026-12-31' }), 'FORBIDDEN');
    await expectCode(a.rpc('create_organization', { p_name: 'x', p_kind: 'admin' }), 'VALIDATION_ERROR');
  });

  it('demo_reset no entrega la organización DEMO a una cuenta autorregistrada con el email demo', async () => {
    // config.toml: enable_signup = true y enable_confirmations = false. El email demo está publicado en el
    // repositorio. Un tercero se registra primero con productor1@demo.hortinexo.test y su propia contraseña;
    // create-demo-users.mjs dice «ya existe; no se modifica» y demo_reset lo hace owner de la Huerta DEMO.
    const db = await TestDb.create({ users: [EMAILS.p2, EMAILS.b1, EMAILS.b2], demo: false });
    try {
      const rows = await db.admin<{ id: string }>(`
        insert into auth.users (email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
        values ($1, 'hash-del-atacante', now(), '{"provider":"email","providers":["email"]}'::jsonb,
                '{"demo": true, "full_name": "Atacante"}'::jsonb)
        returning id`, [EMAILS.p1]);
      const attacker = rows[0].id;
      await db.asService().rpc('demo_reset');
      const m = await db.admin('select role from public.memberships where user_id = $1 and organization_id = $2', [attacker, IDS.orgP1]);
      expect(m, 'la cuenta autorregistrada quedó como miembro de la organización DEMO').toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('demo_reset no se puede invocar con JWT de usuario aunque se intente como service_role por claims', async () => {
    await expectDenied(t.asUser(EMAILS.b1).rpc('demo_reset'));
    await expectDenied(t.asAnon().rpc('demo_reset'));
  });
});

// ---------------------------------------------------------------------------------------------
// 4. Roles dentro de la organización (5.2)
// ---------------------------------------------------------------------------------------------
describe('roles collaborator / advisor / revocado (5.2)', () => {
  it('advisor: solo lectura; no registra, no oferta, no publica, no confirma ni resuelve', async () => {
    const adv = t.asUser(ADVISOR);
    // Lectura permitida
    await adv.rpc('report_summary', { p_organization_id: IDS.orgP1, p_from: '2026-01-01', p_to: '2026-12-31' });
    // Escrituras prohibidas
    await expectCode(adv.rpc('sync_push', { p_organization_id: IDS.orgP1, p_device_id: uuid(),
      p_operations: [saleOp({ quantity: '1', price: '1' })] }), 'FORBIDDEN');
    await expectCode(adv.rpc('upsert_supplier_profile', { p: { organization_id: IDS.orgP1, description: 'x' } }), 'FORBIDDEN');
    await expectCode(adv.rpc('withdraw_supplier_profile', { p_organization_id: IDS.orgP1 }), 'FORBIDDEN');
    await expectCode(submitOffer(ADVISOR, IDS.orgP1, IDS.reqDemo), 'FORBIDDEN');
    await expectCode(adv.rpc('create_packaging_conversion', { p: { organization_id: IDS.orgP1, product_id: IDS.tomate,
      from_unit: 'cajon', to_unit: 'kg', factor: '18' } }), 'FORBIDDEN');
    const req = await createRequest({ quantity: '10' });
    const o = await submitOffer(EMAILS.p1, IDS.orgP1, req.id);
    const order = await t.asUser(EMAILS.b1).rpc('select_offer', { p_offer_id: o.id });
    await expectCode(adv.rpc('confirm_order', { p_order_id: order.id }), 'FORBIDDEN');
    await expectCode(adv.rpc('cancel_order', { p_order_id: order.id, p_reason: 'x' }), 'FORBIDDEN');
    await expectCode(adv.rpc('record_delivery_event', { p_order_id: order.id, p: { kind: 'note', note: 'x' } }), 'FORBIDDEN');
    await expectCode(adv.rpc('complete_order', { p_order_id: order.id }), 'FORBIDDEN');
    // Administración: no ve otras membresías ni la auditoría
    const ms = await adv.query<{ user_id: string }>('select user_id from public.memberships');
    expect(ms.every((m) => m.user_id === t.userId(ADVISOR))).toBe(true);
    expect(await adv.query('select * from public.audit_events')).toEqual([]);
  });

  it('collaborator: no ve membresías de otros ni auditoría', async () => {
    const c = t.asUser(COLLAB);
    const ms = await c.query<{ user_id: string }>('select user_id from public.memberships');
    expect(ms.every((m) => m.user_id === t.userId(COLLAB))).toBe(true);
    expect(await c.query('select * from public.audit_events')).toEqual([]);
  });

  it('membresía revocada: sin lectura por RLS ni RPC', async () => {
    const r = t.asUser(REVOKED);
    expect(await r.query('select * from public.financial_documents')).toEqual([]);
    expect(await r.query('select * from public.contacts')).toEqual([]);
    expect(await r.query('select * from public.organizations')).toEqual([]);
    await expectCode(r.rpc('sync_bootstrap', { p_organization_id: IDS.orgP1 }), 'FORBIDDEN');
    await expectCode(r.rpc('sync_push', { p_organization_id: IDS.orgP1, p_device_id: uuid(), p_operations: [] }), 'FORBIDDEN');
    await expectCode(r.rpc('list_orders', { p_organization_id: IDS.orgP1 }), 'FORBIDDEN');
    expect((await r.rpc('my_context')).organizations).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// 5. RPC con organización ajena y productor/comprador cruzados (CA11, CA12)
// ---------------------------------------------------------------------------------------------
describe('RPC con organization_id ajeno', () => {
  it('productor P2 contra P1: todas las RPC de cuaderno/sync/proveedor responden FORBIDDEN', async () => {
    const p2 = t.asUser(EMAILS.p2);
    const cases: [string, Record<string, unknown>][] = [
      ['sync_push', { p_organization_id: IDS.orgP1, p_device_id: uuid(), p_operations: [saleOp({ quantity: '1', price: '1' })] }],
      ['sync_pull', { p_organization_id: IDS.orgP1 }],
      ['sync_bootstrap', { p_organization_id: IDS.orgP1 }],
      ['report_summary', { p_organization_id: IDS.orgP1, p_from: '2026-01-01', p_to: '2026-12-31' }],
      ['inventory_balance', { p_organization_id: IDS.orgP1 }],
      ['list_requests_for_supplier', { p_organization_id: IDS.orgP1 }],
      ['list_orders', { p_organization_id: IDS.orgP1 }],
      ['publish_supplier_profile', { p_organization_id: IDS.orgP1 }],
      ['withdraw_supplier_profile', { p_organization_id: IDS.orgP1 }],
    ];
    for (const [fn, args] of cases) {
      const err = await expectCode(p2.rpc(fn, args), 'FORBIDDEN');
      expect(err.message, fn).not.toMatch(/30000|Huerta|Aromos/);
    }
    await expectCode(p2.rpc('upsert_supplier_profile', { p: { organization_id: IDS.orgP1, trade_name: 'x' } }), 'FORBIDDEN');
    await expectCode(p2.rpc('upsert_supplier_product', { p: { organization_id: IDS.orgP1, product_id: IDS.tomate, unit_codes: ['kg'] } }), 'FORBIDDEN');
    await expectCode(submitOffer(EMAILS.p2, IDS.orgP1, IDS.reqDemo), 'FORBIDDEN');
  });

  it('cursor de P1 presentado por P2: INVALID_CURSOR sin contenido; con org P1: FORBIDDEN', async () => {
    const cur = (await t.asUser(EMAILS.p1).rpc('sync_bootstrap', { p_organization_id: IDS.orgP1 })).cursor;
    const p2 = t.asUser(EMAILS.p2);
    await expectCode(p2.rpc('sync_pull', { p_organization_id: IDS.orgP2, p_cursor: cur }), 'INVALID_CURSOR');
    await expectCode(p2.rpc('sync_pull', { p_organization_id: IDS.orgP1, p_cursor: cur }), 'FORBIDDEN');
  });

  it('sync_push en P2 no puede revertir/abonar/editar entidades de P1 (sin efecto en P1)', async () => {
    const p2 = t.asUser(EMAILS.p2);
    const before = await t.admin<{ v: number; s: string }>('select version as v, status as s from public.financial_documents where id = $1', [P1_SALE]);
    const contact = 'd3000000-0000-4000-8000-000000000001';
    const r = await p2.rpc('sync_push', {
      p_organization_id: IDS.orgP2, p_device_id: uuid(), p_operations: [
        op('reverse_document', { document_id: P1_SALE, reason: 'ataque' }),
        op('upsert_contact', { name: 'Robado' }, { entity_id: contact, base_version: 1 }),
        op('delete_contact', {}, { entity_id: contact, base_version: 1 }),
        op('reverse_settlement', { settlement_id: 'd3400000-0000-4000-8000-000000000001', reason: 'ataque' }),
        op('create_sale', { occurred_on: '2026-11-20', replaces_id: P1_SALE,
          lines: [{ concept: 'x', quantity: '1', unit: 'unidad', unit_price_clp: '1' }] }),
      ],
    });
    for (const res of r.results) expect(['accepted', 'duplicate']).not.toContain(res.status);
    expect(JSON.stringify(r)).not.toContain('Cliente DEMO');
    const after = await t.admin<{ v: number; s: string }>('select version as v, status as s from public.financial_documents where id = $1', [P1_SALE]);
    expect(after).toEqual(before);
    const c = await t.admin<{ name: string; organization_id: string; deleted_at: string | null }>(
      'select name, organization_id, deleted_at from public.contacts where id = $1', [contact]);
    expect(c[0]).toMatchObject({ organization_id: IDS.orgP1, deleted_at: null });
    expect(c[0].name).not.toBe('Robado');
    expect(await t.admin('select * from public.sync_conflicts where organization_id = $1', [IDS.orgP2])).toEqual([]);
  });

  it('productor no actúa como comprador ni comprador como productor', async () => {
    const p1 = t.asUser(EMAILS.p1);
    const b1 = t.asUser(EMAILS.b1);
    await expectCode(p1.rpc('search_suppliers', { p_filters: {} }), 'FORBIDDEN');
    await expectCode(p1.rpc('get_supplier', { p_supplier_profile_id: IDS.spP2 }), 'NOT_FOUND');
    await expectCode(createRequest({}, EMAILS.p1, IDS.orgP1), 'FORBIDDEN');
    await expectCode(p1.rpc('set_supplier_favorite', { p_buyer_organization_id: IDS.orgP1, p_supplier_profile_id: IDS.spP2 }), 'FORBIDDEN');
    await expectCode(p1.rpc('buyer_dashboard', { p_buyer_organization_id: IDS.orgP1 }), 'FORBIDDEN');
    expect(await p1.query('select id from public.supplier_profiles where id = $1', [IDS.spP2])).toEqual([]);
    await expectCode(b1.rpc('sync_push', { p_organization_id: IDS.orgB1, p_device_id: uuid(), p_operations: [] }), 'FORBIDDEN');
    await expectCode(b1.rpc('report_summary', { p_organization_id: IDS.orgB1, p_from: '2026-01-01', p_to: '2026-12-31' }), 'FORBIDDEN');
    await expectCode(b1.rpc('upsert_supplier_profile', { p: { organization_id: IDS.orgB1, trade_name: 'x' } }), 'FORBIDDEN');
    await expectCode(b1.rpc('list_requests_for_supplier', { p_organization_id: IDS.orgB1 }), 'FORBIDDEN');
    await expectCode(submitOffer(EMAILS.b1, IDS.orgB1, IDS.reqDemo), 'FORBIDDEN');
  });

  it('empresa B1 contra B2: tablero, favoritos y solicitudes aislados (CA34, CA36)', async () => {
    const b1 = t.asUser(EMAILS.b1);
    await t.asUser(EMAILS.b2).rpc('set_supplier_favorite', { p_buyer_organization_id: IDS.orgB2, p_supplier_profile_id: IDS.spP1 });
    await expectCode(b1.rpc('buyer_dashboard', { p_buyer_organization_id: IDS.orgB2 }), 'FORBIDDEN');
    await expectCode(b1.rpc('list_supplier_favorites', { p_buyer_organization_id: IDS.orgB2 }), 'FORBIDDEN');
    await expectCode(b1.rpc('set_supplier_favorite', { p_buyer_organization_id: IDS.orgB2, p_supplier_profile_id: IDS.spP2 }), 'FORBIDDEN');
    await expectCode(b1.rpc('list_orders', { p_organization_id: IDS.orgB2 }), 'FORBIDDEN');
    expect(await b1.query('select * from public.supplier_favorites where buyer_organization_id = $1', [IDS.orgB2])).toEqual([]);
    expect(await b1.query('select * from public.buyer_profiles where organization_id = $1', [IDS.orgB2])).toEqual([]);
    const reqB2 = await createRequest({}, EMAILS.b2, IDS.orgB2);
    await expectCode(b1.rpc('get_purchase_request', { p_id: reqB2.id }), 'NOT_FOUND');
    await expectCode(b1.rpc('list_offers_for_request', { p_request_id: reqB2.id }), 'NOT_FOUND');
    await expectCode(b1.rpc('cancel_purchase_request', { p_id: reqB2.id }), 'NOT_FOUND');
    expect(await b1.query('select id from public.purchase_requests where id = $1', [reqB2.id])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// 6. Marketplace: dirigidas, borradores, competidores, fichas no publicadas (CA12, CA33, CA35)
// ---------------------------------------------------------------------------------------------
describe('marketplace: visibilidad', () => {
  it('CA35 — dirigida a P1: P2 y B2 no la ven ni sus ofertas por tabla ni RPC', async () => {
    const req = await createRequest({ audience: 'direct', target_supplier_profile_id: IDS.spP1 });
    const o = await submitOffer(EMAILS.p1, IDS.orgP1, req.id);
    for (const email of [EMAILS.p2, EMAILS.b2, EMAILS.none]) {
      const s = t.asUser(email);
      expect(await s.query('select id from public.purchase_requests where id = $1', [req.id]), email).toEqual([]);
      expect(await s.query('select id from public.offers where request_id = $1', [req.id]), email).toEqual([]);
      await expectCode(s.rpc('get_purchase_request', { p_id: req.id }), 'NOT_FOUND');
      await expectCode(s.rpc('list_offers_for_request', { p_request_id: req.id }), 'NOT_FOUND');
    }
    await expectCode(submitOffer(EMAILS.p2, IDS.orgP2, req.id), 'NOT_FOUND');
    // Reutilizar el ID de oferta de P1 no expone ni modifica la oferta ajena.
    const hijack = t.asUser(EMAILS.p2).rpc('submit_offer', { p: { id: o.id, supplier_organization_id: IDS.orgP2,
      request_id: IDS.reqDemo, quantity: '1', unit_code: 'kg', unit_price_clp: '1' } });
    const err = await hijack.then(() => null, (e) => e);
    expect(err).not.toBeNull();
    expect(String(err.message)).not.toContain('700');
  });

  it('solicitud en borrador: ningún proveedor la ve ni puede ofertar', async () => {
    const req = await createRequest({ status: 'draft' });
    for (const email of [EMAILS.p1, EMAILS.p2]) {
      const s = t.asUser(email);
      expect(await s.query('select id from public.purchase_requests where id = $1', [req.id])).toEqual([]);
      await expectCode(s.rpc('get_purchase_request', { p_id: req.id }), 'NOT_FOUND');
    }
    await expectCode(submitOffer(EMAILS.p1, IDS.orgP1, req.id, { status: 'draft' }), 'NOT_FOUND');
  });

  it('CA12 — un proveedor no ve ofertas de competidores ni por tabla, ni por RPC, ni por pedido', async () => {
    const req = await createRequest({ quantity: '50' });
    const o1 = await submitOffer(EMAILS.p1, IDS.orgP1, req.id, { unit_price_clp: '611' });
    const o2 = await submitOffer(EMAILS.p2, IDS.orgP2, req.id, { unit_price_clp: '622' });
    const p2 = t.asUser(EMAILS.p2);
    expect((await p2.query<{ id: string }>('select id from public.offers where request_id = $1', [req.id])).map((x) => x.id)).toEqual([o2.id]);
    const list = await p2.rpc('list_offers_for_request', { p_request_id: req.id });
    expect(JSON.stringify(list)).not.toContain(o1.id);
    expect(JSON.stringify(list)).not.toContain('611');
    const detail = await p2.rpc('get_purchase_request', { p_id: req.id });
    expect(JSON.stringify(detail)).not.toContain(o1.id);
    expect(detail.offers_count).toBeUndefined();
    const order = await t.asUser(EMAILS.b1).rpc('select_offer', { p_offer_id: o1.id });
    expect(await p2.query('select id from public.orders where id = $1', [order.id])).toEqual([]);
    expect(await p2.query('select id from public.delivery_events where order_id = $1', [order.id])).toEqual([]);
    await expectCode(p2.rpc('confirm_order', { p_order_id: order.id }), 'NOT_FOUND');
    await expectCode(p2.rpc('cancel_order', { p_order_id: order.id, p_reason: 'x' }), 'NOT_FOUND');
  });

  it('CA33 — ficha en borrador o retirada no se ve por Data API ni RPC (perfil, productos, disponibilidad)', async () => {
    const email = 'productor-ficha-revision@demo.hortinexo.test';
    await t.createUser(email);
    const pr = t.asUser(email);
    const org = (await pr.rpc('create_organization', { p_name: 'Huerta DEMO Revisión', p_kind: 'producer', p_region: 'Maule', p_comuna: 'Talca' })).organization_id;
    const prof = await pr.rpc('upsert_supplier_profile', { p: { organization_id: org, trade_name: 'Huerta DEMO Revisión' } });
    const sp = await pr.rpc('upsert_supplier_product', { p: { organization_id: org, product_id: IDS.lechuga, unit_codes: ['unidad'] } });
    await pr.rpc('upsert_availability_listing', { p: { organization_id: org, supplier_product_id: sp.supplier_product_id, quantity: '100', unit_code: 'unidad', kind: 'in_stock' } });
    const b1 = t.asUser(EMAILS.b1);
    const check = async (visible: boolean) => {
      const n = visible ? 1 : 0;
      expect((await b1.query('select id from public.supplier_profiles where organization_id = $1', [org])).length).toBe(n);
      expect((await b1.query('select * from public.supplier_products where organization_id = $1', [org])).length).toBe(n);
      expect((await b1.query('select * from public.availability_listings where organization_id = $1', [org])).length).toBe(n);
      const found = await b1.rpc('search_suppliers', { p_filters: { q: 'Revisión' } });
      expect(found.items.length).toBe(n);
      if (!visible) {
        await expectCode(b1.rpc('get_supplier', { p_supplier_profile_id: prof.supplier_profile_id }), 'NOT_FOUND');
        await expectCode(b1.rpc('set_supplier_favorite', { p_buyer_organization_id: IDS.orgB1, p_supplier_profile_id: prof.supplier_profile_id }), 'NOT_FOUND');
        await expectCode(createRequest({ audience: 'direct', target_supplier_profile_id: prof.supplier_profile_id }), 'SUPPLIER_NOT_AVAILABLE');
      }
    };
    await check(false); // borrador
    await pr.rpc('publish_supplier_profile', { p_organization_id: org });
    await b1.rpc('set_supplier_favorite', { p_buyer_organization_id: IDS.orgB1, p_supplier_profile_id: prof.supplier_profile_id });
    await check(true);
    await pr.rpc('withdraw_supplier_profile', { p_organization_id: org });
    await check(false); // retirada
    const favs = await b1.rpc('list_supplier_favorites', { p_buyer_organization_id: IDS.orgB1 });
    const fav = favs.items.find((x: any) => x.supplier_profile_id === prof.supplier_profile_id);
    expect(fav).toMatchObject({ available: false });
    expect(Object.keys(fav).sort()).toEqual(['available', 'favorited_at', 'message', 'supplier_profile_id']);
  });

  it('CA36 — el directorio y la ficha devuelven solo la proyección comercial (sin campos internos)', async () => {
    const b1 = t.asUser(EMAILS.b1);
    const found = await b1.rpc('search_suppliers', { p_filters: {} });
    const detail = await b1.rpc('get_supplier', { p_supplier_profile_id: IDS.spP1 });
    for (const item of [...found.items, detail]) {
      const s = JSON.stringify(item);
      for (const banned of ['created_by', 'inventory_enabled', 'total_clp', 'contact_id', 'phone', 'on_hand', 'reserved', 'is_demo', 'sync_epoch']) {
        expect(s, banned).not.toContain(`"${banned}"`);
      }
    }
  });

  it('Data API no expone identificadores internos de usuarios de otra organización (created_by)', async () => {
    // D06: el comprador debe ver solo la proyección comercial. La política supplier_profiles_select deja leer
    // la tabla completa por Data API, incluida created_by (UUID de auth.users del productor). Lo mismo ocurre
    // con purchase_requests (UUID del usuario comprador, visible a todo productor) y offers (usuario proveedor).
    const b1 = t.asUser(EMAILS.b1);
    const leak = async (s: ReturnType<typeof t.asUser>, sql: string) => {
      try {
        return (await s.query<{ created_by: string | null }>(sql)).filter((r) => r.created_by !== null);
      } catch (e: any) {
        if (e.code === '42501') return [];
        throw e;
      }
    };
    const req = await createRequest({ quantity: '5' });
    await submitOffer(EMAILS.p1, IDS.orgP1, req.id, { quantity: '5' });
    const leaks = {
      supplier_profiles: await leak(b1, `select created_by from public.supplier_profiles where organization_id <> '${IDS.orgB1}'`),
      purchase_requests: await leak(t.asUser(EMAILS.p2), `select created_by from public.purchase_requests where buyer_organization_id <> '${IDS.orgP2}'`),
      offers: await leak(b1, `select created_by from public.offers where supplier_organization_id <> '${IDS.orgB1}'`),
    };
    expect(leaks).toEqual({ supplier_profiles: [], purchase_requests: [], offers: [] });
  });
});
