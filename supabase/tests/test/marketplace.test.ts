/**
 * Marketplace (RF10–RF12, RF19–RF24): CA12 (ofertas ajenas), CA14, CA15, CA16, CA31–CA36.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, IDS, TestDb, expectCode, uuid } from '../src/harness';

let t: TestDb;
let today: string;
const AJO = '10000000-0000-4000-8000-000000000014';

beforeAll(async () => {
  t = await TestDb.create();
  today = (await t.admin<{ d: string }>(`select private.today_cl()::text as d`))[0].d;
});
afterAll(async () => t?.close());

const b1 = () => t.asUser(EMAILS.b1);
const b2 = () => t.asUser(EMAILS.b2);
const p1 = () => t.asUser(EMAILS.p1);
const p2 = () => t.asUser(EMAILS.p2);
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

async function createRequest(over: Record<string, unknown> = {}, session = b1(), buyer: string = IDS.orgB1) {
  return session.rpc('create_purchase_request', {
    p: {
      buyer_organization_id: buyer, product_id: IDS.tomate, quantity: '300', unit_code: 'kg', quality: 'Primera',
      destination_region: 'Metropolitana', destination_comuna: 'Santiago', expires_at: inDays(5),
      payment_terms: 'DEMO: 30 días', logistics: 'delivery', audience: 'open', ...over,
    },
  });
}
async function offer(session: ReturnType<typeof p1>, supplier: string, requestId: string, over: Record<string, unknown> = {}) {
  return session.rpc('submit_offer', {
    p: { id: uuid(), supplier_organization_id: supplier, request_id: requestId, quantity: '300', unit_code: 'kg',
      unit_price_clp: '700', includes_transport: true, tax_treatment: 'excluded', delivery_date: today, ...over },
  });
}

describe('CA31 / CA32 — ficha publicada, filtros y estimaciones', () => {
  it('CA31 — productor nuevo publica ficha y disponibilidad; empresa filtra por producto y comuna', async () => {
    const email = 'productor3@demo.hortinexo.test';
    await t.createUser(email);
    const p3 = t.asUser(email);
    const org = await p3.rpc('create_organization', { p_name: 'Huerta DEMO Nueva', p_kind: 'producer', p_region: "O'Higgins" });
    expect(org.role).toBe('owner');
    const profile = await p3.rpc('upsert_supplier_profile', { p: { organization_id: org.organization_id, trade_name: 'Huerta DEMO Nueva', offers_pickup: true, comuna: null } });
    expect(profile.status).toBe('draft');
    await expectCode(p3.rpc('publish_supplier_profile', { p_organization_id: org.organization_id }), 'PROFILE_INCOMPLETE');
    await p3.rpc('upsert_supplier_profile', { p: { organization_id: org.organization_id, comuna: 'Rengo', base_version: profile.version } });
    await expectCode(p3.rpc('upsert_supplier_profile', { p: { organization_id: org.organization_id, description: 'x', base_version: profile.version } }), 'VERSION_CONFLICT');

    // En borrador no aparece en el directorio.
    const before = await b1().rpc('search_suppliers', { p_filters: { product_id: AJO } });
    expect(before.items).toEqual([]);

    const sp = await p3.rpc('upsert_supplier_product', { p: { organization_id: org.organization_id, product_id: AJO, variety: 'Rosado', unit_codes: ['kg', 'malla'] } });
    await expectCode(p3.rpc('upsert_availability_listing', { p: { organization_id: org.organization_id, supplier_product_id: sp.supplier_product_id, quantity: '10', unit_code: 'saco', kind: 'in_stock' } }), 'UNIT_MISMATCH');
    const listing = await p3.rpc('upsert_availability_listing', {
      p: { organization_id: org.organization_id, supplier_product_id: sp.supplier_product_id, quantity: '150', unit_code: 'kg', kind: 'in_stock', available_from: today },
    });
    const pub = await p3.rpc('publish_supplier_profile', { p_organization_id: org.organization_id });
    expect(pub.status).toBe('published');

    const found = await b1().rpc('search_suppliers', { p_filters: { product_id: AJO, comuna: 'Rengo' } });
    expect(found.items).toHaveLength(1);
    const item = found.items[0];
    expect(item).toMatchObject({ trade_name: 'Huerta DEMO Nueva', comuna: 'Rengo', has_availability: true, has_in_stock: true });
    expect(item.availability).toEqual([expect.objectContaining({
      listing_id: listing.listing_id, product_id: AJO, product_name: 'Ajo', quantity: '150.0000', unit_code: 'kg',
      kind: 'in_stock', is_estimate: false, available_from: today,
    })]);
    expect(item.products[0]).toMatchObject({ product_name: 'Ajo', variety: 'Rosado', unit_codes: ['kg', 'malla'] });
    // Otra comuna no lo muestra; filtros combinables y búsqueda por sinónimo.
    expect((await b1().rpc('search_suppliers', { p_filters: { product_id: AJO, comuna: 'Buin' } })).items).toEqual([]);
    // «ajo rosado» es sinónimo controlado del producto Ajo en el catálogo.
    expect((await b1().rpc('search_suppliers', { p_filters: { q: 'ajo rosado' } })).items.map((i: any) => i.trade_name)).toEqual(['Huerta DEMO Nueva']);
    expect((await b1().rpc('search_suppliers', { p_filters: { q: 'frutilla' } })).items).toEqual([]);
    expect((await b1().rpc('search_suppliers', { p_filters: { q: 'Rosado' } })).items.map((i: any) => i.trade_name)).toEqual(['Huerta DEMO Nueva']);
    expect((await b1().rpc('search_suppliers', { p_filters: { q: 'zucchini' } })).items.map((i: any) => i.trade_name)).toEqual(['Hortalizas Demo El Peumo']);
    // Cantidad mínima exige unidad (no compara unidades distintas, CA17).
    await expectCode(b1().rpc('search_suppliers', { p_filters: { min_quantity: '100' } }), 'INVALID_FILTER');
    const big = await b1().rpc('search_suppliers', { p_filters: { min_quantity: '400', unit_code: 'kg' } });
    expect(big.items.map((i: any) => i.trade_name)).toEqual(['Huerta Demo Los Aromos']);
    // Paginación.
    const page1 = await b1().rpc('search_suppliers', { p_filters: { limit: 2 } });
    expect(page1.items).toHaveLength(2);
    expect(page1.next_offset).toBe(2);
    const page2 = await b1().rpc('search_suppliers', { p_filters: { limit: 2, offset: 2 } });
    expect(page2.items).toHaveLength(1);
    expect(page2.next_offset).toBeNull();
    const all = [...page1.items, ...page2.items].map((i: any) => i.supplier_profile_id);
    expect(new Set(all).size).toBe(3);
    // Un productor no usa el directorio.
    await expectCode(p1().rpc('search_suppliers', { p_filters: {} }), 'FORBIDDEN');
  });

  it('CA32 — cosecha futura estimada sin existencia: se identifica como estimación', async () => {
    const r = await b1().rpc('search_suppliers', { p_filters: { product_id: IDS.lechuga } });
    expect(r.items).toHaveLength(1);
    const item = r.items[0];
    expect(item.trade_name).toBe('Huerta Demo Los Aromos');
    expect(item.has_in_stock).toBe(false);
    const lettuce = item.availability.filter((a: any) => a.product_id === IDS.lechuga);
    expect(lettuce).toEqual([expect.objectContaining({ kind: 'expected', is_estimate: true, unit_code: 'unidad', quantity: '300.0000' })]);
    expect(lettuce[0].kind_label).toContain('estimada');
    expect(lettuce[0].kind_label).toContain('no es stock garantizado');
    // Filtrar por disponibilidad antes de la fecha estimada no lo muestra como disponible.
    const soon = await b1().rpc('search_suppliers', { p_filters: { product_id: IDS.lechuga, available_to: today } });
    expect(soon.items).toEqual([]);
  });
});

describe('CA12 — ofertas privadas entre competidores', () => {
  it('cada proveedor ve solo su oferta; el comprador titular ve todas; otra empresa nada', async () => {
    const o1 = await offer(p1(), IDS.orgP1, IDS.reqDemo, { quantity: '200', unit_price_clp: '650' });
    const o2 = await offer(p2(), IDS.orgP2, IDS.reqDemo, { quantity: '200', unit_price_clp: '620', includes_transport: false });
    const asP2 = await p2().rpc('list_offers_for_request', { p_request_id: IDS.reqDemo });
    expect(asP2.items.map((o: any) => o.id)).toEqual([o2.id]);
    expect((await p2().query('select id from public.offers')).map((r: any) => r.id)).toEqual([o2.id]);
    const asBuyer = await b1().rpc('list_offers_for_request', { p_request_id: IDS.reqDemo });
    expect(asBuyer.items.map((o: any) => o.id).sort()).toEqual([o1.id, o2.id].sort());
    expect(asBuyer.items.find((o: any) => o.id === o2.id)).toMatchObject({ includes_transport: false, tax_treatment: 'excluded', total_clp: 124000 });
    await expectCode(b2().rpc('list_offers_for_request', { p_request_id: IDS.reqDemo }), 'NOT_FOUND');
    expect(await b2().query('select id from public.offers')).toEqual([]);
    // Unidad distinta: no se convierte (CA17).
    await expectCode(offer(p1(), IDS.orgP1, IDS.reqDemo, { id: uuid(), unit_code: 'cajon', quantity: '10' }), 'UNIT_MISMATCH');
    // Una oferta activa por proveedor y solicitud; reenviar la misma es idempotente.
    await expectCode(offer(p1(), IDS.orgP1, IDS.reqDemo, { quantity: '10' }), 'OFFER_ALREADY_EXISTS');
    const dup = await p1().rpc('submit_offer', { p: { id: o1.id, supplier_organization_id: IDS.orgP1, request_id: IDS.reqDemo, quantity: '200', unit_price_clp: '650' } });
    expect(dup.duplicate).toBe(true);
    await p1().rpc('withdraw_offer', { p_offer_id: o1.id });
    await p2().rpc('withdraw_offer', { p_offer_id: o2.id });
  });
});

describe('CA14 / CA15 — reservas con bloqueo y una sola venta por pedido', () => {
  let orderA: any;
  let orderB: any;

  it('CA14 — dos confirmaciones compiten por la misma existencia (500 kg): la segunda recibe INSUFFICIENT_STOCK', async () => {
    const inv0 = await p1().rpc('inventory_balance', { p_organization_id: IDS.orgP1 });
    expect(inv0.items.find((i: any) => i.product_id === IDS.tomate).available).toBe('500.0000');
    const rA = await createRequest();
    const rB = await createRequest({}, b2(), IDS.orgB2);
    const oA = await offer(p1(), IDS.orgP1, rA.id);
    const oB = await offer(p1(), IDS.orgP1, rB.id);
    orderA = await b1().rpc('select_offer', { p_offer_id: oA.id });
    orderB = await b2().rpc('select_offer', { p_offer_id: oB.id });
    expect(orderA).toMatchObject({ status: 'awaiting_supplier', total_clp: 210000, quantity: '300.0000' });
    expect(orderA.terms_snapshot).toMatchObject({ includes_transport: true, tax_treatment: 'excluded', unit_price_clp: '700.0000', product_name: 'Tomate' });
    // Seleccionar dos veces es idempotente.
    expect((await b1().rpc('select_offer', { p_offer_id: oA.id })).id).toBe(orderA.id);

    const confirmedA = await p1().rpc('confirm_order', { p_order_id: orderA.id });
    expect(confirmedA).toMatchObject({ status: 'confirmed', stock_reserved: true, reservation_status: 'active' });
    const err = await expectCode(p1().rpc('confirm_order', { p_order_id: orderB.id }), 'INSUFFICIENT_STOCK');
    expect(err.message).toContain('200');
    const [ob] = await t.admin('select status from public.orders where id = $1', [orderB.id]);
    expect(ob.status).toBe('awaiting_supplier');
    const [rq] = await t.admin(`select remaining_quantity::text as r, status from public.purchase_requests where id = $1`, [rB.id]);
    expect(rq).toEqual({ r: '300.0000', status: 'published' });
    const [rqA] = await t.admin(`select remaining_quantity::text as r, status from public.purchase_requests where id = $1`, [rA.id]);
    expect(rqA).toEqual({ r: '0.0000', status: 'closed' });
    const inv = await p1().rpc('inventory_balance', { p_organization_id: IDS.orgP1 });
    expect(inv.items.find((i: any) => i.product_id === IDS.tomate)).toMatchObject({ on_hand: '500.0000', reserved: '300.0000', available: '200.0000' });
    // El comprador no puede confirmar por el proveedor.
    await expectCode(b2().rpc('confirm_order', { p_order_id: orderB.id }), 'FORBIDDEN');
  });

  it('saldo de solicitud: dos proveedores no superan la cantidad restante (REQUEST_QUANTITY_EXCEEDED)', async () => {
    const r = await createRequest({ quantity: '200' });
    const o1 = await offer(p1(), IDS.orgP1, r.id, { quantity: '100' });
    const o2 = await offer(p2(), IDS.orgP2, r.id, { quantity: '150' });
    const ord1 = await b1().rpc('select_offer', { p_offer_id: o1.id });
    const ord2 = await b1().rpc('select_offer', { p_offer_id: o2.id });
    const c2 = await p2().rpc('confirm_order', { p_order_id: ord2.id });
    expect(c2).toMatchObject({ status: 'confirmed', stock_reserved: false });
    await expectCode(p1().rpc('confirm_order', { p_order_id: ord1.id }), 'REQUEST_QUANTITY_EXCEEDED');
    // Cancelación posterior a confirmación conserva autor y motivo, y devuelve saldo.
    const cancelled = await b1().rpc('cancel_order', { p_order_id: ord2.id, p_reason: 'DEMO: cambio de menú' });
    expect(cancelled).toMatchObject({ status: 'cancelled', cancelled_reason: 'DEMO: cambio de menú', cancelled_by: t.userId(EMAILS.b1) });
    const [rq] = await t.admin(`select remaining_quantity::text as r from public.purchase_requests where id = $1`, [r.id]);
    expect(rq.r).toBe('200.0000');
    await expectCode(b1().rpc('cancel_order', { p_order_id: ord1.id, p_reason: '' }), 'VALIDATION_ERROR');
  });

  it('plazo de confirmación vencido → CONFIRMATION_EXPIRED, sin reserva retroactiva', async () => {
    const r = await createRequest({ quantity: '50' });
    const o = await offer(p1(), IDS.orgP1, r.id, { quantity: '50' });
    const ord = await b1().rpc('select_offer', { p_offer_id: o.id, p_confirm_hours: 1 });
    await t.admin(`update public.orders set confirm_deadline = now() - interval '1 minute' where id = $1`, [ord.id]);
    await expectCode(p1().rpc('confirm_order', { p_order_id: ord.id }), 'CONFIRMATION_EXPIRED');
    expect(await t.admin('select * from public.reservations where order_id = $1', [ord.id])).toEqual([]);
  });

  it('CA15 — entrega y cumplimiento repetidos → una venta, un vínculo, una salida de stock', async () => {
    const d1 = await p1().rpc('record_delivery_event', { p_order_id: orderA.id, p: { kind: 'delivered', quantity_delivered: '300', note: 'DEMO' } });
    expect(d1.order.status).toBe('delivered');
    await p1().rpc('record_delivery_event', { p_order_id: orderA.id, p: { kind: 'delivered' } });
    await b1().rpc('record_delivery_event', { p_order_id: orderA.id, p: { kind: 'received', quantity_accepted: '300' } });
    await expectCode(b1().rpc('record_delivery_event', { p_order_id: orderA.id, p: { kind: 'delivered' } }), 'FORBIDDEN');
    await expectCode(b1().rpc('complete_order', { p_order_id: orderA.id }), 'FORBIDDEN');

    const c1 = await p1().rpc('complete_order', { p_order_id: orderA.id });
    expect(c1).toMatchObject({ duplicate: false });
    for (let i = 0; i < 3; i++) {
      const again = await p1().rpc('complete_order', { p_order_id: orderA.id });
      expect(again).toMatchObject({ duplicate: true, document_id: c1.document_id });
    }
    const links = await t.admin<{ n: number }>('select count(*)::int as n from public.order_document_links where order_id = $1', [orderA.id]);
    expect(links[0].n).toBe(1);
    const [doc] = await t.admin('select kind, source, total_clp::text as total, organization_id from public.financial_documents where id = $1', [c1.document_id]);
    expect(doc).toEqual({ kind: 'sale', source: 'order', total: '210000', organization_id: IDS.orgP1 });
    const outs = await t.admin<{ n: number }>(`select count(*)::int as n from public.stock_movements where source_type = 'order' and source_id = $1`, [orderA.id]);
    expect(outs[0].n).toBe(1);
    const inv = await p1().rpc('inventory_balance', { p_organization_id: IDS.orgP1 });
    expect(inv.items.find((i: any) => i.product_id === IDS.tomate)).toMatchObject({ on_hand: '200.0000', reserved: '0.0000', available: '200.0000' });
    // El comprador ve el pedido completo pero no el documento financiero del proveedor.
    const buyerView = (await b1().rpc('list_orders', { p_organization_id: IDS.orgB1 })).items.find((o: any) => o.id === orderA.id);
    expect(buyerView.status).toBe('completed');
    expect(buyerView.sale_document_id).toBeUndefined();
    expect(await b1().query('select * from public.financial_documents where id = $1', [c1.document_id])).toEqual([]);
    // La venta llega al cuaderno del productor por el feed.
    const boot = await p1().rpc('sync_bootstrap', { p_organization_id: IDS.orgP1 });
    expect(boot.snapshot.financial_documents.map((d: any) => d.id)).toContain(c1.document_id);
  });
});

describe('CA16 — solicitud vencida mientras una oferta estaba offline', () => {
  it('rechaza REQUEST_EXPIRED al enviar y conserva el borrador', async () => {
    const r = await createRequest({ quantity: '80' });
    const draftId = uuid();
    const draft = await offer(p2(), IDS.orgP2, r.id, { id: draftId, quantity: '80', status: 'draft' });
    expect(draft.status).toBe('draft');
    await t.admin(`update public.purchase_requests set expires_at = now() - interval '1 minute' where id = $1`, [r.id]);
    const err = await expectCode(offer(p2(), IDS.orgP2, r.id, { id: draftId, quantity: '80' }), 'REQUEST_EXPIRED');
    expect(err.message).toContain('Conserva tu borrador');
    const [kept] = await t.admin('select status from public.offers where id = $1', [draftId]);
    expect(kept.status).toBe('draft');
    await expectCode(offer(p1(), IDS.orgP1, r.id, { quantity: '80' }), 'REQUEST_EXPIRED');
    const listed = await p2().rpc('list_requests_for_supplier', { p_organization_id: IDS.orgP2 });
    expect(listed.items.map((x: any) => x.id)).not.toContain(r.id);
    expect((await b1().rpc('get_purchase_request', { p_id: r.id })).status).toBe('expired');
  });
});

describe('CA35 — cotización dirigida', () => {
  it('solo comprador y proveedor objetivo pueden acceder y responder', async () => {
    await expectCode(createRequest({ audience: 'direct' }), 'INVALID_AUDIENCE');
    await expectCode(createRequest({ audience: 'open', target_supplier_profile_id: IDS.spP2 }), 'INVALID_AUDIENCE');
    const req = await createRequest({ audience: 'direct', target_supplier_profile_id: IDS.spP2, product_id: IDS.cebolla, unit_code: 'saco', quantity: '20' });
    expect(req).toMatchObject({ audience: 'direct', target_supplier_organization_id: IDS.orgP2, target_supplier_trade_name: 'Hortalizas Demo El Peumo' });

    // Tercer proveedor: ni por ID, ni en listados, ni por tabla, ni por feed; tampoco puede ofertar.
    await expectCode(p1().rpc('get_purchase_request', { p_id: req.id }), 'NOT_FOUND');
    expect((await p1().rpc('list_requests_for_supplier', { p_organization_id: IDS.orgP1 })).items.map((x: any) => x.id)).not.toContain(req.id);
    expect(await p1().query('select id from public.purchase_requests where id = $1', [req.id])).toEqual([]);
    await expectCode(offer(p1(), IDS.orgP1, req.id, { unit_code: 'saco', quantity: '20' }), 'NOT_FOUND');
    await expectCode(p1().rpc('list_offers_for_request', { p_request_id: req.id }), 'NOT_FOUND');
    const feed = await p1().rpc('sync_pull', { p_organization_id: IDS.orgP1, p_cursor: null, p_limit: 1000 });
    expect(JSON.stringify(feed)).not.toContain(req.id);
    // Otra empresa compradora tampoco.
    await expectCode(b2().rpc('get_purchase_request', { p_id: req.id }), 'NOT_FOUND');
    expect(await b2().query('select id from public.purchase_requests where id = $1', [req.id])).toEqual([]);

    // Proveedor objetivo sí.
    const asTarget = await p2().rpc('get_purchase_request', { p_id: req.id });
    expect(asTarget).toMatchObject({ viewer: 'supplier', audience: 'direct', product_name: 'Cebolla' });
    expect((await p2().rpc('list_requests_for_supplier', { p_organization_id: IDS.orgP2 })).items.find((x: any) => x.id === req.id).is_direct_to_me).toBe(true);
    const o = await offer(p2(), IDS.orgP2, req.id, { unit_code: 'saco', quantity: '20', unit_price_clp: '9000' });
    expect(o.status).toBe('submitted');
    expect((await b1().rpc('list_offers_for_request', { p_request_id: req.id })).items.map((x: any) => x.id)).toEqual([o.id]);
    // Una dirigida a un proveedor sin ficha publicada no se crea.
    await t.admin(`update public.supplier_profiles set status = 'draft' where id = $1`, [IDS.spP2]);
    await expectCode(createRequest({ audience: 'direct', target_supplier_profile_id: IDS.spP2 }), 'SUPPLIER_NOT_AVAILABLE');
    await t.admin(`update public.supplier_profiles set status = 'published' where id = $1`, [IDS.spP2]);
  });
});

describe('CA34 / CA33 / CA36 — favoritos, retiro de ficha y tablero', () => {
  it('CA34 — favoritos aislados por empresa; guardar repetido no duplica', async () => {
    for (let i = 0; i < 3; i++) {
      await b1().rpc('set_supplier_favorite', { p_buyer_organization_id: IDS.orgB1, p_supplier_profile_id: IDS.spP1, p_favorite: true });
    }
    await b1().rpc('set_supplier_favorite', { p_buyer_organization_id: IDS.orgB1, p_supplier_profile_id: IDS.spP2 });
    const mine = await b1().rpc('list_supplier_favorites', { p_buyer_organization_id: IDS.orgB1 });
    expect(mine.items.map((i: any) => i.supplier_profile_id).sort()).toEqual([IDS.spP1, IDS.spP2].sort());
    const rows = await t.admin<{ n: number }>('select count(*)::int as n from public.supplier_favorites where buyer_organization_id = $1', [IDS.orgB1]);
    expect(rows[0].n).toBe(2);
    // La otra empresa no puede leer la lista ajena (ni por RPC ni por tabla).
    await expectCode(b2().rpc('list_supplier_favorites', { p_buyer_organization_id: IDS.orgB1 }), 'FORBIDDEN');
    await expectCode(b2().rpc('set_supplier_favorite', { p_buyer_organization_id: IDS.orgB1, p_supplier_profile_id: IDS.spP2, p_favorite: false }), 'FORBIDDEN');
    const b2rows = await b2().query<{ buyer_organization_id: string }>('select buyer_organization_id from public.supplier_favorites');
    expect(b2rows.every((r) => r.buyer_organization_id === IDS.orgB2)).toBe(true);
    expect(b2rows).toHaveLength(1);
    // Quitar es idempotente.
    await b1().rpc('set_supplier_favorite', { p_buyer_organization_id: IDS.orgB1, p_supplier_profile_id: IDS.spP2, p_favorite: false });
    await b1().rpc('set_supplier_favorite', { p_buyer_organization_id: IDS.orgB1, p_supplier_profile_id: IDS.spP2, p_favorite: false });
    expect((await b1().rpc('list_supplier_favorites', { p_buyer_organization_id: IDS.orgB1 })).items).toHaveLength(1);
  });

  it('CA33 — ficha retirada: fuera del directorio, favorito «no disponible» sin datos, pedidos previos intactos', async () => {
    const ordersBefore = (await b1().rpc('list_orders', { p_organization_id: IDS.orgB1 })).items.filter((o: any) => o.supplier_organization_id === IDS.orgP1);
    expect(ordersBefore.length).toBeGreaterThan(0);
    await p1().rpc('withdraw_supplier_profile', { p_organization_id: IDS.orgP1 });

    const search = await b1().rpc('search_suppliers', { p_filters: {} });
    expect(search.items.map((i: any) => i.supplier_profile_id)).not.toContain(IDS.spP1);
    await expectCode(b1().rpc('get_supplier', { p_supplier_profile_id: IDS.spP1 }), 'NOT_FOUND');
    expect(await b1().query('select id from public.supplier_profiles where id = $1', [IDS.spP1])).toEqual([]);
    expect(await b1().query('select * from public.availability_listings where organization_id = $1', [IDS.orgP1])).toEqual([]);

    for (const [session, org] of [[b1(), IDS.orgB1], [b2(), IDS.orgB2]] as const) {
      const fav = (await session.rpc('list_supplier_favorites', { p_buyer_organization_id: org })).items.find((i: any) => i.supplier_profile_id === IDS.spP1);
      expect(fav).toMatchObject({ available: false });
      expect(fav.trade_name).toBeUndefined();
      expect(fav.region).toBeUndefined();
    }
    await expectCode(b1().rpc('set_supplier_favorite', { p_buyer_organization_id: IDS.orgB1, p_supplier_profile_id: IDS.spP1 }), 'NOT_FOUND');
    // Evidencia de pedidos previos se conserva.
    const ordersAfter = (await b1().rpc('list_orders', { p_organization_id: IDS.orgB1 })).items.filter((o: any) => o.supplier_organization_id === IDS.orgP1);
    expect(ordersAfter.map((o: any) => [o.id, o.status, o.total_clp, o.supplier_trade_name])).toEqual(
      ordersBefore.map((o: any) => [o.id, o.status, o.total_clp, o.supplier_trade_name]));
    // Auditoría del retiro.
    const audit = await p1().query(`select action from public.audit_events where resource = 'supplier_profiles' and resource_id = $1`, [IDS.spP1]);
    expect(audit.map((a: any) => a.action)).toContain('withdraw');
    // Volver a publicar la restituye.
    await p1().rpc('publish_supplier_profile', { p_organization_id: IDS.orgP1 });
    expect((await b1().rpc('get_supplier', { p_supplier_profile_id: IDS.spP1 })).trade_name).toBe('Huerta Demo Los Aromos');
  });

  it('CA36 — tablero y ficha: solo recursos propios y campos comerciales autorizados', async () => {
    const dash = await b1().rpc('buyer_dashboard', { p_buyer_organization_id: IDS.orgB1 });
    expect(dash.requests.every((r: any) => r.buyer_organization_id === IDS.orgB1)).toBe(true);
    expect(dash.recent_orders.every((o: any) => o.buyer_organization_id === IDS.orgB1)).toBe(true);
    expect(dash.requests.length).toBeGreaterThan(0);
    expect(typeof dash.orders_by_status).toBe('object');
    await expectCode(b2().rpc('buyer_dashboard', { p_buyer_organization_id: IDS.orgB1 }), 'FORBIDDEN');
    await expectCode(p1().rpc('buyer_dashboard', { p_buyer_organization_id: IDS.orgB1 }), 'FORBIDDEN');

    const card = await b1().rpc('get_supplier', { p_supplier_profile_id: IDS.spP1 });
    const allowed = ['supplier_profile_id', 'organization_id', 'trade_name', 'description', 'region', 'comuna', 'offers_pickup',
      'offers_delivery', 'delivery_notes', 'capacity_note', 'verification_note', 'status', 'published_at', 'updated_at', 'version',
      'products', 'availability', 'has_availability', 'has_in_stock', 'is_favorite'];
    expect(Object.keys(card).filter((k) => !allowed.includes(k))).toEqual([]);
    const text = JSON.stringify({ card, dash });
    // Ni contactos privados, ni teléfonos, ni montos del cuaderno del proveedor.
    for (const secret of ['Cliente DEMO Feria de Rengo', '+56 9 0000 0001', 'Agroinsumos DEMO', 'Fertilizante DEMO', 'total_clp":30000', 'sale_document_id']) {
      expect(text).not.toContain(secret);
    }
    expect(card.verification_note).toContain('declarada por el proveedor');
  });
});
