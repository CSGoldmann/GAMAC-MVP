/**
 * Contrato ejecutado del portal de empresas (apps/empresas-web).
 *
 * Reproduce EXACTAMENTE las llamadas de apps/empresas-web/src/lib/data/*.ts (RPC, nombres de
 * parámetros, forma de p / p_filters tal como los arma la app, columnas y filtros de las lecturas
 * directas) y verifica que no fallan y que la respuesta trae cada campo que la UI lee.
 * Incluye el guion 6.5: buscar tomate por zona → ficha → favorito → cotización dirigida →
 * [productor1 responde con submit_offer] → comparar → seleccionar → seguimiento.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, IDS, TestDb, expectCode, uuid } from '../src/harness';
// Lógica pura de la app que depende de la forma real de las RPC (regresiones EW-01, EW-02, EW-04).
import { comunasFor, resolveComuna, type DirectoryZone } from '../../../apps/empresas-web/src/lib/zones';
import { pickRequestDefaults, supplierUnitsByProduct } from '../../../apps/empresas-web/src/lib/request-defaults';
import { isConfirmDeadlinePassed } from '../../../apps/empresas-web/src/lib/format';

let t: TestDb;
let today: string;
const b1 = () => t.asUser(EMAILS.b1);
const p1 = () => t.asUser(EMAILS.p1);

beforeAll(async () => {
  t = await TestDb.create();
  today = (await t.admin<{ d: string }>(`select private.today_cl()::text as d`))[0].d;
});
afterAll(async () => t?.close());

function expectKeys(obj: unknown, keys: string[], where: string) {
  expect(obj, `${where}: objeto ausente`).toBeTruthy();
  const missing = keys.filter((k) => !(k in (obj as Record<string, unknown>)));
  expect(missing, `${where}: faltan campos que la UI lee`).toEqual([]);
}

// ----- réplicas de src/lib/data/*.ts -------------------------------------------------------------

/** suppliers.ts searchSuppliers: descarta undefined, '' y false. */
function buildFilters(filters: Record<string, unknown>) {
  const p_filters: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(filters)) {
    if (v === undefined || v === '' || v === false) continue;
    p_filters[k] = v;
  }
  return p_filters;
}
/** requests.ts createPurchaseRequest: descarta undefined, null y ''. */
function buildRequestP(input: Record<string, unknown>) {
  const p: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) if (v !== undefined && v !== null && v !== '') p[k] = v;
  return p;
}
/** orders.ts recordDeliveryEvent. */
function buildEventP(input: { kind: string; quantity_delivered?: string; quantity_accepted?: string; note?: string }) {
  const p: Record<string, unknown> = { kind: input.kind };
  if (input.quantity_delivered) p.quantity_delivered = input.quantity_delivered;
  if (input.quantity_accepted) p.quantity_accepted = input.quantity_accepted;
  if (input.note) p.note = input.note;
  return p;
}

// Campos que lee la UI (supplier-card.tsx, proveedores/[id]/page.tsx, favoritos, solicitudes, pedidos).
const CARD_KEYS = ['supplier_profile_id', 'trade_name', 'region', 'comuna', 'offers_pickup', 'offers_delivery', 'products', 'availability', 'is_favorite', 'updated_at'];
const CARD_DETAIL_KEYS = [...CARD_KEYS, 'description', 'delivery_notes', 'capacity_note', 'verification_note'];
const PRODUCT_KEYS = ['supplier_product_id', 'product_id', 'product_name', 'variety', 'unit_codes', 'formats', 'declared_quality', 'updated_at'];
const LISTING_KEYS = ['listing_id', 'product_name', 'variety', 'quantity', 'unit_code', 'kind', 'available_from', 'available_until', 'note', 'updated_at'];
const REQUEST_KEYS = ['id', 'product_id', 'product_name', 'variety', 'quantity', 'remaining_quantity', 'unit_code', 'quality', 'destination_region', 'destination_comuna', 'window_start', 'window_end', 'expires_at', 'payment_terms', 'logistics', 'notes', 'audience', 'target_supplier_trade_name', 'status', 'created_at'];
const OFFER_KEYS = ['id', 'supplier_profile_id', 'supplier_available', 'supplier_profile_status', 'supplier_trade_name', 'quantity', 'unit_code', 'unit_price_clp', 'total_clp', 'includes_transport', 'tax_treatment', 'delivery_date', 'valid_until', 'quality', 'terms', 'status'];
const ORDER_KEYS = ['id', 'request_id', 'product_name', 'quantity', 'unit_code', 'unit_price_clp', 'total_clp', 'supplier_trade_name', 'status', 'confirm_deadline', 'confirmed_at', 'delivered_at', 'completed_at', 'cancelled_at', 'cancelled_reason', 'created_at', 'updated_at', 'terms_snapshot', 'delivery_events'];
const SNAPSHOT_KEYS = ['captured_at', 'variety', 'tax_treatment', 'includes_transport', 'delivery_date', 'offer_quality', 'request_quality', 'logistics', 'destination_region', 'destination_comuna', 'payment_terms', 'offer_terms'];
const EVENT_KEYS = ['id', 'kind', 'actor_side', 'quantity_delivered', 'quantity_accepted', 'note', 'created_at'];
const DASH_KEYS = ['requests', 'open_requests_count', 'offers_received_count', 'orders_by_status', 'awaiting_supplier_overdue_count', 'recent_orders', 'favorites_count'];
const DASH_REQ_KEYS = ['id', 'product_name', 'variety', 'quantity', 'unit_code', 'audience', 'target_supplier_trade_name', 'expires_at', 'status', 'logistics', 'offers_count', 'orders_count'];
const BUYER_PROFILE_COLUMNS = 'organization_id, trade_name, business_type, region, comuna, contact_person, delivery_preferences, updated_at';

describe('empresas-web — contrato ejecutado', () => {
  let orgId: string;

  it('context.ts: my_context → organización compradora con rol', async () => {
    const ctx = await b1().rpc('my_context');
    expectKeys(ctx.user, ['id', 'email', 'full_name'], 'my_context.user');
    const buyer = ctx.organizations.filter((o: any) => o.kind === 'buyer');
    expect(buyer).toHaveLength(1);
    expectKeys(buyer[0], ['organization_id', 'name', 'kind', 'role', 'region', 'comuna'], 'my_context.organizations[]');
    expect(buyer[0].role).toBe('buyer_admin');
    orgId = buyer[0].organization_id;
    expect(orgId).toBe(IDS.orgB1);
  });

  it('catalog.ts: from(products).select(id, name, synonyms, category).eq(active,true).order(name)', async () => {
    const rows = await b1().query(`select id, name, synonyms, category from public.products where active = true order by name`);
    expect(rows.length).toBeGreaterThan(5);
    expectKeys(rows[0], ['id', 'name'], 'products');
  });

  it('account.ts: buyer_profiles (columnas nombradas) + upsert_buyer_profile con todas las claves', async () => {
    const sel = `select ${BUYER_PROFILE_COLUMNS} from public.buyer_profiles where organization_id = $1`;
    const before = await b1().query(sel, [orgId]);
    expect(before).toHaveLength(1);
    expectKeys(before[0], BUYER_PROFILE_COLUMNS.split(', '), 'buyer_profiles');
    await b1().rpc('upsert_buyer_profile', {
      p: {
        organization_id: orgId, trade_name: 'Distribuidora Demo Andes Verde', business_type: 'Distribuidora',
        region: 'Metropolitana', comuna: 'Santiago', contact_person: null, delivery_preferences: null,
      },
    });
    const after = await b1().query(sel, [orgId]);
    expect(after[0].contact_person).toBeNull();
    // Otro comprador no ve el perfil (RLS).
    expect(await t.asUser(EMAILS.b2).query(sel, [orgId])).toEqual([]);
  });

  it('dashboard: buyer_dashboard trae todo lo que leen /inicio y /solicitudes', async () => {
    const d = await b1().rpc('buyer_dashboard', { p_buyer_organization_id: orgId });
    expectKeys(d, DASH_KEYS, 'buyer_dashboard');
    expect(d.requests.length).toBeGreaterThan(0);
    expectKeys(d.requests[0], DASH_REQ_KEYS, 'buyer_dashboard.requests[]');
  });

  describe('guion 6.5', () => {
    let reqId: string;
    let offerId: string;
    let orderId: string;

    it('1. buscar tomate por zona (filtros como los arma /proveedores)', async () => {
      const r = await b1().rpc('search_suppliers', {
        p_filters: buildFilters({ limit: 12, product_id: IDS.tomate, region: "O'Higgins", comuna: 'Rengo', only_available: false }),
      });
      expectKeys(r, ['items', 'next_offset'], 'search_suppliers');
      expect(r.items.map((i: any) => i.supplier_profile_id)).toEqual([IDS.spP1]);
      const it0 = r.items[0];
      expectKeys(it0, CARD_KEYS, 'search_suppliers.items[]');
      expectKeys(it0.products[0], ['supplier_product_id', 'product_name', 'variety'], 'items[].products[]');
      expectKeys(it0.availability[0], ['listing_id', 'product_name', 'variety', 'quantity', 'unit_code', 'kind', 'available_from', 'available_until'], 'items[].availability[]');
      expect(r.next_offset).toBeNull();

      // Texto libre + filtros de disponibilidad (min_quantity solo con unit_code, como valida la página).
      const r2 = await b1().rpc('search_suppliers', {
        p_filters: buildFilters({ limit: 12, q: 'tomate', unit_code: 'kg', min_quantity: '200', logistics: 'delivery', only_available: true, available_from: today, available_to: today }),
      });
      expect(r2.items.map((i: any) => i.supplier_profile_id)).toContain(IDS.spP1);

      // Paginación offset.
      const r3 = await b1().rpc('search_suppliers', { p_filters: buildFilters({ limit: 12, offset: 12 }) });
      expect(r3.items).toEqual([]);
    });

    it('2. abrir la ficha: get_supplier con todos los campos del detalle; estimado ≠ existencia', async () => {
      const s = await b1().rpc('get_supplier', { p_supplier_profile_id: IDS.spP1 });
      expectKeys(s, CARD_DETAIL_KEYS, 'get_supplier');
      for (const p of s.products) expectKeys(p, PRODUCT_KEYS, 'get_supplier.products[]');
      for (const l of s.availability) expectKeys(l, LISTING_KEYS, 'get_supplier.availability[]');
      expect(new Set(s.availability.map((l: any) => l.kind))).toEqual(new Set(['in_stock', 'expected']));
      // El portal nunca recibe datos del cuaderno / inventario / contactos.
      const json = JSON.stringify(s);
      for (const forbidden of ['total_clp', 'stock_reserved', 'balance', 'phone', 'Cliente DEMO', 'Fertilizante', 'inventory_enabled', '550']) {
        expect(json, `get_supplier expone ${forbidden}`).not.toContain(forbidden);
      }
    });

    it('3. favorito idempotente y listado', async () => {
      const args = { p_buyer_organization_id: orgId, p_supplier_profile_id: IDS.spP1, p_favorite: true };
      expectKeys(await b1().rpc('set_supplier_favorite', args), ['supplier_profile_id', 'favorite'], 'set_supplier_favorite');
      await b1().rpc('set_supplier_favorite', args);
      const favs = await b1().rpc('list_supplier_favorites', { p_buyer_organization_id: orgId });
      expect(favs.items).toHaveLength(1);
      expectKeys(favs.items[0], ['available', 'supplier_profile_id', 'trade_name', 'region', 'comuna', 'has_availability', 'updated_at', 'favorited_at'], 'list_supplier_favorites.items[]');
      expect((await b1().rpc('get_supplier', { p_supplier_profile_id: IDS.spP1 })).is_favorite).toBe(true);
    });

    it('4. cotización dirigida (createRequestAction) y opción de solicitud abierta', async () => {
      reqId = uuid();
      const input = {
        buyer_organization_id: orgId, id: reqId, product_id: IDS.tomate, variety: null, quantity: '200', unit_code: 'kg',
        quality: 'Primera', destination_region: 'Metropolitana', destination_comuna: 'Santiago',
        window_start: today, window_end: null, expires_at: new Date(Date.now() + 5 * 86_400_000).toISOString(),
        payment_terms: null, logistics: 'either', notes: null, audience: 'direct', target_supplier_profile_id: IDS.spP1,
        status: 'published',
      };
      const r = await b1().rpc('create_purchase_request', { p: buildRequestP(input) });
      expect(r.id).toBe(reqId);
      expect(r.audience).toBe('direct');
      expect(r.target_supplier_trade_name).toBe('Huerta Demo Los Aromos');
      // Reenvío del mismo formulario (mismo id oculto) no duplica.
      expect((await b1().rpc('create_purchase_request', { p: buildRequestP(input) })).duplicate).toBe(true);

      // Abierta como borrador → publicar → cancelar (acciones de /solicitudes/[id]).
      const openId = uuid();
      const draft = await b1().rpc('create_purchase_request', {
        p: buildRequestP({ ...input, id: openId, audience: 'open', target_supplier_profile_id: null, status: 'draft' }),
      });
      expect(draft.status).toBe('draft');
      expect((await b1().rpc('publish_purchase_request', { p_id: openId })).status).toBe('published');
      expect((await b1().rpc('cancel_purchase_request', { p_id: openId })).status).toBe('cancelled');

      // La dirigida no la ve productor2; productor1 sí.
      const forP2 = await t.asUser(EMAILS.p2).rpc('list_requests_for_supplier', { p_organization_id: IDS.orgP2 });
      expect(forP2.items.map((x: any) => x.id)).not.toContain(reqId);
      const forP1 = await p1().rpc('list_requests_for_supplier', { p_organization_id: IDS.orgP1 });
      expect(forP1.items.map((x: any) => x.id)).toContain(reqId);
    });

    it('5. [productor1 responde] y el comprador compara con list_offers_for_request', async () => {
      offerId = uuid();
      await p1().rpc('submit_offer', {
        p: { id: offerId, supplier_organization_id: IDS.orgP1, request_id: reqId, quantity: '200', unit_code: 'kg',
          unit_price_clp: '650', includes_transport: true, tax_treatment: 'excluded', delivery_date: today, quality: 'Primera', terms: 'DEMO' },
      });
      const r = await b1().rpc('list_offers_for_request', { p_request_id: reqId });
      expect(r.viewer).toBe('buyer');
      expectKeys(r, ['viewer', 'request', 'items', 'comparison_note'], 'list_offers_for_request');
      expectKeys(r.request, REQUEST_KEYS, 'list_offers_for_request.request');
      expect(r.items).toHaveLength(1);
      expectKeys(r.items[0], OFFER_KEYS, 'list_offers_for_request.items[]');
      expect(r.items[0].total_clp).toBe(130000);
      // Sin costos del proveedor en la respuesta.
      expect(JSON.stringify(r)).not.toMatch(/cost|expense|settlement|balance/i);
    });

    it('6. seleccionar (selectOfferAction p_confirm_hours=48) → pedido awaiting_supplier', async () => {
      const o = await b1().rpc('select_offer', { p_offer_id: offerId, p_confirm_hours: 48 });
      orderId = o.id;
      expect(o.status).toBe('awaiting_supplier');
      expectKeys(o, ORDER_KEYS, 'select_offer');
      expectKeys(o.terms_snapshot, SNAPSHOT_KEYS, 'select_offer.terms_snapshot');
      expect('reservation_status' in o).toBe(false);
      expect('sale_document_id' in o).toBe(false);
    });

    it('7. seguimiento: list_orders / getOrder, recepción, discrepancia y cancelación', async () => {
      await p1().rpc('confirm_order', { p_order_id: orderId });
      const list = await b1().rpc('list_orders', { p_organization_id: orgId });
      const o = list.items.find((x: any) => x.id === orderId);
      expectKeys(o, ORDER_KEYS, 'list_orders.items[]');
      expect(o.status).toBe('confirmed');
      expect('reservation_status' in o).toBe(false);
      // orders.ts getOrder → rpc('get_order'): mismo objeto, valida la org compradora activa.
      const one = await b1().rpc('get_order', { p_order_id: orderId });
      expect(one).toEqual(o);
      expect(one.buyer_organization_id).toBe(orgId);
      await expectCode(t.asUser(EMAILS.b2).rpc('get_order', { p_order_id: orderId }), 'NOT_FOUND');

      const rec = await b1().rpc('record_delivery_event', { p_order_id: orderId, p: buildEventP({ kind: 'received', quantity_delivered: '200.0000', quantity_accepted: '190.0000' }) });
      expectKeys(rec, ['event_id', 'order'], 'record_delivery_event');
      const dis = await b1().rpc('record_delivery_event', { p_order_id: orderId, p: buildEventP({ kind: 'discrepancy', note: 'Faltan 10 kg' }) });
      expect(dis.order.status).toBe('disputed');
      expectKeys(dis.order.delivery_events[0], EVENT_KEYS, 'delivery_events[]');
      expect(dis.order.delivery_events.every((e: any) => e.actor_side === 'buyer')).toBe(true);

      const c = await b1().rpc('cancel_order', { p_order_id: orderId, p_reason: 'DEMO: no se resolvió' });
      expect(c.status).toBe('cancelled');
      expect(c.cancelled_reason).toBe('DEMO: no se resolvió');
      expect(c.delivery_events).toHaveLength(2);

      const d = await b1().rpc('buyer_dashboard', { p_buyer_organization_id: orgId });
      expect(d.orders_by_status.cancelled).toBe(1);
      expectKeys(d.recent_orders[0], ['id', 'product_name', 'quantity', 'unit_code', 'supplier_trade_name', 'total_clp', 'status'], 'buyer_dashboard.recent_orders[]');
    });

    it('8. quitar favorito y favorito de ficha retirada → available:false', async () => {
      await p1().rpc('withdraw_supplier_profile', { p_organization_id: IDS.orgP1 });
      const favs = await b1().rpc('list_supplier_favorites', { p_buyer_organization_id: orgId });
      expect(favs.items[0].available).toBe(false);
      expectKeys(favs.items[0], ['supplier_profile_id', 'available', 'message', 'favorited_at'], 'favorito retirado');
      expect(favs.items[0].trade_name).toBeUndefined();
      // EW-03: la tabla de ofertas de /solicitudes/[id] no enlaza a la ficha retirada («Proveedor retirado»).
      const offers = await b1().rpc('list_offers_for_request', { p_request_id: reqId });
      expect(offers.items.find((x: any) => x.id === offerId)).toMatchObject({ supplier_available: false, supplier_profile_status: 'withdrawn' });
      // /proveedores/[id] → NOT_FOUND → notFound(); /solicitudes/nueva?proveedor= → aviso.
      await expectCode(b1().rpc('get_supplier', { p_supplier_profile_id: IDS.spP1 }), 'NOT_FOUND');
      // RemoveButton de /favoritos sobre un retirado.
      await b1().rpc('set_supplier_favorite', { p_buyer_organization_id: orgId, p_supplier_profile_id: IDS.spP1, p_favorite: false });
      expect((await b1().rpc('list_supplier_favorites', { p_buyer_organization_id: orgId })).items).toEqual([]);
    });
  });

  describe('seguridad del portal', () => {
    it('el comprador no lee tablas financieras ni del cuaderno del proveedor', async () => {
      for (const table of ['financial_documents', 'document_lines', 'settlements', 'contacts', 'stock_movements', 'harvest_lots', 'reservations']) {
        const rows = await b1().query(`select id from public.${table}`).catch(() => [] as unknown[]);
        expect(rows, table).toEqual([]);
      }
    });
    it('un productor no usa el directorio (FORBIDDEN) y la org activa se valida en el servidor', async () => {
      await expectCode(p1().rpc('search_suppliers', { p_filters: buildFilters({ limit: 12 }) }), 'FORBIDDEN');
      // Cookie hx_buyer_org manipulada con la org de otra empresa: cada RPC revalida membresía.
      await expectCode(b1().rpc('buyer_dashboard', { p_buyer_organization_id: IDS.orgB2 }), 'FORBIDDEN');
      await expectCode(b1().rpc('list_supplier_favorites', { p_buyer_organization_id: IDS.orgB2 }), 'FORBIDDEN');
    });
  });

  describe('regresiones de la revisión (EW-01 a EW-05)', () => {
    /** suppliers.ts listDirectoryZones: recorre search_suppliers de a 50. */
    async function listDirectoryZones(maxPages = 4): Promise<DirectoryZone[]> {
      const zones: DirectoryZone[] = [];
      let offset: number | null = 0;
      for (let page = 0; page < maxPages && offset !== null; page++) {
        const r: any = await b1().rpc('search_suppliers', { p_filters: buildFilters({ limit: 50, offset: offset || undefined }) });
        for (const it of r.items) if (it.comuna) zones.push({ region: it.region ?? null, comuna: it.comuna });
        offset = r.next_offset;
      }
      return zones;
    }

    it('EW-01: comuna en minúsculas o sin tildes se resuelve a la de la ficha antes de llamar al servidor', async () => {
      // Desde 20261127000200 el servidor compara normalizado: «buin» sin resolver ya encuentra la ficha de Buin.
      // (Rengo no aparece porque el perfil 1 se retiró en el paso 8.)
      const raw = await b1().rpc('search_suppliers', { p_filters: buildFilters({ limit: 12, comuna: 'buin' }) });
      expect(raw.items.map((i: any) => i.supplier_profile_id)).toEqual([IDS.spP2]);
      expect((await b1().rpc('search_suppliers', { p_filters: buildFilters({ limit: 12, comuna: 'rengo' }) })).items).toEqual([]);

      const zones = await listDirectoryZones();
      // Lo que publica la demo cuando este bloque corre (el perfil 1 ya se retiró en el paso 8).
      expect(comunasFor(zones)).toEqual(['Buin']);
      expect(resolveComuna('buin', zones)).toBe('Buin');
      expect(resolveComuna('  BUÍN ', zones, 'Metropolitana')).toBe('Buin');
      expect(resolveComuna('Viña del Mar', zones)).toBe('Viña del Mar'); // desconocida: sin cambios
      expect(comunasFor(zones, "O'Higgins")).toEqual([]);

      const filtered = await b1().rpc('search_suppliers', {
        p_filters: buildFilters({ limit: 12, region: 'Metropolitana', comuna: resolveComuna('buin', zones, 'Metropolitana') }),
      });
      expect(filtered.items.map((i: any) => i.supplier_profile_id)).toEqual([IDS.spP2]);

      // Normalización pura con tildes y ñ (caso «Vina del Mar» del revisor).
      const z: DirectoryZone[] = [{ region: 'Valparaíso', comuna: 'Viña del Mar' }, { region: "O'Higgins", comuna: 'Rengo' }];
      expect(resolveComuna('vina del mar', z)).toBe('Viña del Mar');
      expect(resolveComuna('RENGO', z, "O'Higgins")).toBe('Rengo');
    });

    it('EW-02: cotización dirigida no preselecciona el primer producto alfabético ni una unidad ajena', async () => {
      const s = await b1().rpc('get_supplier', { p_supplier_profile_id: IDS.spP2 });
      const catalog = await b1().query<{ id: string }>(`select id from public.products where active = true order by name`);
      const catalogIds = new Set(catalog.map((c) => c.id));
      const units = supplierUnitsByProduct(s.products);
      expect(Object.keys(units).length).toBeGreaterThan(1);

      // Sin producto filtrado y con varios productos: elección explícita (ni producto ni unidad).
      expect(pickRequestDefaults({ catalogIds, supplierUnits: units })).toEqual({ product: '', unit: '' });
      // Producto arrastrado desde la búsqueda/ficha (?producto=): se respeta; unidad solo si es única.
      const papa = s.products.find((p: any) => p.unit_codes.length === 1);
      expect(pickRequestDefaults({ catalogIds, supplierUnits: units, requestedProduct: papa.product_id })).toEqual({
        product: papa.product_id,
        unit: papa.unit_codes[0],
      });
      const multi = s.products.find((p: any) => p.unit_codes.length > 1);
      expect(pickRequestDefaults({ catalogIds, supplierUnits: units, requestedProduct: multi.product_id })).toEqual({
        product: multi.product_id,
        unit: '',
      });
      // Un id manipulado que no está en el catálogo no se usa.
      expect(pickRequestDefaults({ catalogIds, supplierUnits: units, requestedProduct: uuid() }).product).toBe('');
      // Proveedor con un solo producto: se preselecciona ese.
      const one = supplierUnitsByProduct([{ product_id: IDS.tomate, unit_codes: ['kg', 'cajon'] }]);
      expect(pickRequestDefaults({ catalogIds, supplierUnits: one })).toEqual({ product: IDS.tomate, unit: '' });
    });

    it('EW-04: pedido «Esperando proveedor» con plazo vencido se distingue en la lista', async () => {
      const s = await b1().rpc('get_supplier', { p_supplier_profile_id: IDS.spP2 });
      const cebolla = s.products.find((p: any) => p.unit_codes.includes('saco'));
      const reqId = uuid();
      await b1().rpc('create_purchase_request', {
        p: buildRequestP({
          buyer_organization_id: orgId, id: reqId, product_id: cebolla.product_id, quantity: '10', unit_code: 'saco',
          expires_at: new Date(Date.now() + 3 * 86_400_000).toISOString(), logistics: 'pickup', audience: 'direct',
          target_supplier_profile_id: IDS.spP2, status: 'published',
        }),
      });
      const offerId = uuid();
      await t.asUser(EMAILS.p2).rpc('submit_offer', {
        p: { id: offerId, supplier_organization_id: IDS.orgP2, request_id: reqId, quantity: '10', unit_code: 'saco',
          unit_price_clp: '9000', includes_transport: false, tax_treatment: 'included', delivery_date: today, quality: 'Primera', terms: 'DEMO' },
      });
      const order = await b1().rpc('select_offer', { p_offer_id: offerId, p_confirm_hours: 24 });
      let o = (await b1().rpc('list_orders', { p_organization_id: orgId })).items.find((x: any) => x.id === order.id);
      expect(o.status).toBe('awaiting_supplier');
      expect(isConfirmDeadlinePassed(o)).toBe(false);

      await t.admin(`update public.orders set confirm_deadline = now() - interval '1 hour' where id = $1`, [order.id]);
      o = (await b1().rpc('list_orders', { p_organization_id: orgId })).items.find((x: any) => x.id === order.id);
      expect(o.status).toBe('awaiting_supplier'); // el backend no lo cambia solo
      expect(isConfirmDeadlinePassed(o)).toBe(true);
      // «Ya no puede confirmarlo», como dice el aviso.
      await expectCode(t.asUser(EMAILS.p2).rpc('confirm_order', { p_order_id: order.id }), 'CONFIRMATION_EXPIRED');
      // buyer_dashboard lo sigue contando en awaiting_supplier y además informa cuántos vencieron (/inicio).
      const d = await b1().rpc('buyer_dashboard', { p_buyer_organization_id: orgId });
      expect(d.orders_by_status.awaiting_supplier).toBe(1);
      expect(d.awaiting_supplier_overdue_count).toBe(1);
    });

    it('EW-05: «Respuestas por revisar» no cuenta ofertas vencidas ni de solicitudes vencidas', async () => {
      const count = async () => (await b1().rpc('buyer_dashboard', { p_buyer_organization_id: orgId })).offers_received_count;
      const before = await count();
      const s = await b1().rpc('get_supplier', { p_supplier_profile_id: IDS.spP2 });
      const cebolla = s.products.find((p: any) => p.unit_codes.includes('saco'));
      const reqId = uuid();
      await b1().rpc('create_purchase_request', {
        p: buildRequestP({ buyer_organization_id: orgId, id: reqId, product_id: cebolla.product_id, quantity: '10', unit_code: 'saco',
          expires_at: new Date(Date.now() + 3 * 86_400_000).toISOString(), audience: 'direct', target_supplier_profile_id: IDS.spP2 }),
      });
      const offerId = uuid();
      await t.asUser(EMAILS.p2).rpc('submit_offer', {
        p: { id: offerId, supplier_organization_id: IDS.orgP2, request_id: reqId, quantity: '5', unit_code: 'saco', unit_price_clp: '9000',
          valid_until: new Date(Date.now() + 3_600_000).toISOString() },
      });
      expect(await count()).toBe(before + 1);
      await t.admin(`update public.offers set valid_until = now() - interval '1 minute' where id = $1`, [offerId]);
      expect(await count()).toBe(before);
    });
  });
});
