/**
 * Contrato ejecutado de la app móvil Offline-First (apps/mobile).
 *
 * Usa el código REAL de la app: SupabaseTransport (src/lib/transport.ts), el adaptador web
 * (SnapshotStore sobre localStorage simulado, src/storage/webStore.ts), el SyncEngine y los comandos
 * de la copia del dominio (src/domain), y las funciones de mercado (src/lib/market.ts). Solo se
 * reemplaza el cliente supabase-js por un adaptador mínimo sobre PGlite que expone la misma forma
 * `{ data, error, status }` de `supabase.rpc` (error PostgREST con message/code/hint).
 *
 * Escenario: productor1 guarda venta + gasto + cobro sin red → sincroniza → aparecen UNA vez en
 * financial_documents (lo que leería la web) → reintento (acuse perdido / reinicio) sin duplicar →
 * la web crea una venta por sync_push → el teléfono la recibe por sync_pull → oportunidades y
 * submit_offer con los campos que la UI lee.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, IDS, TestDb, uuid, type Session } from '../src/harness';
import {
  SyncEngine,
  configureSyncContext,
  createExpenseCommand,
  createSaleCommand,
  createSettlementCommand,
  localSummary,
} from '../../../apps/mobile/src/domain';
import { SupabaseTransport, type RpcClientLike } from '../../../apps/mobile/src/lib/transport';
import { MemoryStorage, createWebStorageBundle } from '../../../apps/mobile/src/storage/webStore';
import { downloadOpportunities, downloadOrders, submitOffer, type MarketClient } from '../../../apps/mobile/src/lib/market';
import { loadSnapshot, historyItems, linesOf } from '../../../apps/mobile/src/lib/localData';

let t: TestDb;
let today: string;
const ORG = IDS.orgP1;
const randomUUID = () => uuid();
const deps = { uuid: randomUUID };

beforeAll(async () => {
  t = await TestDb.create();
  today = (await t.admin<{ d: string }>(`select private.today_cl()::text as d`))[0].d;
});
afterAll(async () => t?.close());

/** Adaptador supabase-js → PGlite. `online=false` simula fetch fallido (status 0). */
class PgliteClient implements RpcClientLike, MarketClient {
  online = true;
  /** Ejecuta la RPC pero pierde la respuesta (commit en servidor y corte de red). */
  dropNextAck = false;
  calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  constructor(private readonly session: () => Session) {}
  auth = {
    getSession: async () => ({ data: { session: { access_token: 'x' } as unknown }, error: null }),
  };
  rpc(fn: string, args: Record<string, unknown> = {}) {
    this.calls.push({ fn, args });
    const run = async () => {
      if (!this.online) return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 };
      try {
        const data = await this.session().rpc(fn, args);
        if (this.dropNextAck) {
          this.dropNextAck = false;
          return { data: null, error: { message: 'TypeError: Network request failed' }, status: 0 };
        }
        return { data, error: null, status: 200 };
      } catch (e: any) {
        const status = e.code === '42501' ? 403 : e.code === 'P0001' ? 400 : 400;
        return { data: null, error: { message: e.message, code: e.code, hint: e.hint ?? null, details: null }, status };
      }
    };
    return { then: (res: any, rej: any) => run().then(res, rej) } as PromiseLike<any>;
  }
}

function expectKeys(obj: unknown, keys: string[], where: string) {
  expect(obj, `${where}: objeto ausente`).toBeTruthy();
  const missing = keys.filter((k) => !(k in (obj as Record<string, unknown>)));
  expect(missing, `${where}: faltan campos que la UI lee`).toEqual([]);
}

let clock = Date.now();
function openApp(ls: MemoryStorage, client: PgliteClient) {
  const bundle = createWebStorageBundle(ls);
  const transport = new SupabaseTransport({ getClient: () => client, timeoutMs: 30_000 });
  const engine = new SyncEngine({ store: bundle.store, transport, random: () => 0, now: () => clock });
  return { bundle, store: bundle.store, engine };
}

describe('apps/mobile — cuaderno offline → sync_push/sync_pull reales (productor1)', () => {
  const ls = new MemoryStorage();
  const client = new PgliteClient(() => t.asUser(EMAILS.p1));
  const DEVICE = uuid();
  let saleId: string;
  let expenseId: string;
  let settlementId: string;

  it('guarda venta + gasto + cobro sin red (formularios de la app)', async () => {
    client.online = false;
    const app = openApp(ls, client);
    await configureSyncContext(app.store, { organizationId: ORG, deviceId: DEVICE }, deps);
    // Igual que SaleForm.tsx (source mobile, precio como String(parseAmount))
    const sale = await createSaleCommand(
      app.store,
      {
        occurred_on: today,
        due_on: null,
        contact_id: null,
        counterparty_name: 'Feria DEMO Rengo',
        notes: null,
        source: 'mobile',
        lines: [{ product_id: IDS.tomate, concept: null, quantity: '100', unit: 'kg', unit_price_clp: String(850) }],
      },
      deps,
    );
    saleId = sale.record.id;
    // Igual que ExpenseForm.tsx
    const expense = await createExpenseCommand(
      app.store,
      {
        occurred_on: today,
        due_on: null,
        category: 'fertilizantes',
        amount_clp: 35000,
        concept: 'Fertilizantes',
        contact_id: null,
        counterparty_name: null,
        notes: null,
        source: 'mobile',
      },
      deps,
    );
    expenseId = expense.record.id;
    // Igual que SettlementForm.tsx (incluye notes)
    const st = await createSettlementCommand(
      app.store,
      { document_id: saleId, kind: 'receipt', occurred_on: today, amount_clp: 30000, method: 'cash', notes: null },
      deps,
    );
    settlementId = st.record.id;

    const r = await app.engine.syncNow();
    expect(r.state).toBe('offline');
    expect((await app.engine.getStatus()).pendingCount).toBe(3);
  });

  it('sincroniza: aceptadas por el servidor y visibles UNA vez en financial_documents', async () => {
    client.online = true;
    client.dropNextAck = true; // el primer lote se aplica pero el acuse se pierde
    clock += 3_600_000;
    let app = openApp(ls, client);
    const lost = await app.engine.syncNow();
    expect(lost.state).toBe('offline');
    const applied = await t.admin<{ n: number }>(`select count(*)::int as n from public.processed_operations where organization_id = $1 and command in ('create_sale','create_expense','create_settlement')`, [ORG]);
    expect(applied[0].n, 'el servidor debió aplicar el lote cuyo acuse se perdió').toBeGreaterThanOrEqual(3);

    clock += 3_600_000;
    app = openApp(ls, client); // reinicio de la app
    const ok = await app.engine.syncNow();
    const status = await app.engine.getStatus();
    expect(status.lastError, JSON.stringify(status.lastError)).toBeNull();
    expect(ok.state).toBe('ok');
    expect(ok.confirmed).toBe(3);
    expect(status.pendingCount).toBe(0);
    expect(status.needsReviewCount).toBe(0);

    // Lo que leería la web del productor
    const docs = await t
      .asUser(EMAILS.p1)
      .query<{ id: string; kind: string; total_clp: string; source: string; category: string | null }>(
        `select id, kind, total_clp::text, source, category from public.financial_documents where id = any($1::uuid[])`,
        [`{${saleId},${expenseId}}`],
      );
    expect(docs).toHaveLength(2);
    const sale = docs.find((d) => d.id === saleId)!;
    expect(sale).toMatchObject({ kind: 'sale', total_clp: '85000', source: 'mobile' });
    expect(docs.find((d) => d.id === expenseId)).toMatchObject({ kind: 'expense', total_clp: '35000', category: 'fertilizantes' });
    const sts = await t.asUser(EMAILS.p1).query(`select id, amount_clp::text, status from public.settlements where document_id = $1`, [saleId]);
    expect(sts).toEqual([{ id: settlementId, amount_clp: '30000', status: 'applied' }]);
    const bal = await t.asUser(EMAILS.p1).query(`select balance_clp::text from public.document_balances where document_id = $1`, [saleId]);
    expect(bal[0].balance_clp).toBe('55000');

    // Otra sincronización: no reenvía y no duplica
    const pushesBefore = client.calls.filter((c) => c.fn === 'sync_push').length;
    const again = await app.engine.syncNow();
    expect(again.state).toBe('ok');
    expect(again.sent).toBe(0);
    expect(client.calls.filter((c) => c.fn === 'sync_push').length).toBe(pushesBefore);
    const n = await t.admin<{ n: number }>(`select count(*)::int as n from public.financial_documents where id = any($1::uuid[])`, [`{${saleId},${expenseId}}`]);
    expect(n[0].n).toBe(2);

    // Resumen local coincide con el servidor
    const local = await localSummary(app.store, { from: today, to: today });
    expect(local.sales_clp).toBeGreaterThanOrEqual(85000);
  });

  it('pull: una venta creada desde la web llega al teléfono con sus líneas', async () => {
    const webOp = {
      operation_id: uuid(),
      command: 'create_sale',
      entity: 'financial_documents',
      entity_id: uuid(),
      base_version: 0,
      schema_version: 1,
      client_recorded_at: new Date().toISOString(),
      depends_on: [],
      payload: {
        occurred_on: today,
        counterparty_name: 'Cliente WEB DEMO',
        tax_treatment: 'not_specified',
        source: 'web',
        lines: [{ product_id: IDS.lechuga, quantity: '10.0000', unit: 'unidad', unit_price_clp: '500.0000' }],
      },
    };
    const res = await t.asUser(EMAILS.p1).rpc('sync_push', { p_organization_id: ORG, p_device_id: uuid(), p_operations: [webOp] });
    expect(res.results[0].status).toBe('accepted');

    clock += 60_000;
    const app = openApp(ls, client);
    const r = await app.engine.syncNow();
    expect(r.state).toBe('ok');
    expect(r.pulled).toBeGreaterThan(0);
    const snap = await loadSnapshot(app.store);
    const rec = snap.documents.find((d) => d.id === webOp.entity_id);
    const doc = rec?.data as any;
    expect(doc, 'la venta de la web no llegó al teléfono').toBeTruthy();
    expect(Number(doc.total_clp)).toBe(5000);
    const lines = linesOf(snap, doc);
    expect(lines.length, 'las líneas de la venta web no llegaron (document_lines en el feed)').toBe(1);
    expect(historyItems(snap).some((h: any) => h.id === webOp.entity_id)).toBe(true);
  });

  it('nuevo teléfono: sync_bootstrap trae lo guardado y el catálogo, con inventory_enabled', async () => {
    const ls2 = new MemoryStorage();
    let orgInfo: Record<string, unknown> | null = null;
    const bundle = createWebStorageBundle(ls2);
    const transport = new SupabaseTransport({
      getClient: () => client,
      onBootstrap: ({ organization }) => {
        orgInfo = organization;
      },
    });
    const engine = new SyncEngine({ store: bundle.store, transport });
    await configureSyncContext(bundle.store, { organizationId: ORG, deviceId: uuid() }, deps);
    const r = await engine.syncNow();
    expect(r.state).toBe('ok');
    expect(r.resynced).toBe(true);
    expect(orgInfo, 'sync_bootstrap no entrega organization (inventory_enabled)').toBeTruthy();
    expect((orgInfo as any).inventory_enabled).toBe(true);
    const snap = await loadSnapshot(bundle.store);
    expect(snap.documents.some((d) => d.id === saleId)).toBe(true);
    const products = await bundle.store.transaction((tx) => tx.listRecords('products'));
    expect(products.length).toBeGreaterThan(5);
    expectKeys(products[0]!.data, ['id', 'name', 'active', 'synonyms'], 'products');
  });
});

describe('apps/mobile — my_context, oportunidades y ofertas (market.ts)', () => {
  const client = new PgliteClient(() => t.asUser(EMAILS.p1));
  const kv = new Map<string, unknown>();
  let offerId: string | null = null;
  const kvStore = { get: async (k: string) => (kv.get(k) as any) ?? null, set: async (k: string, v: unknown) => void kv.set(k, v), remove: async (k: string) => void kv.delete(k) } as any;

  it('my_context entrega lo que lee AppContext', async () => {
    const ctx = await t.asUser(EMAILS.p1).rpc('my_context');
    expectKeys(ctx.user, ['id', 'email'], 'my_context.user');
    const org = ctx.organizations.find((o: any) => o.organization_id === ORG);
    expectKeys(org, ['organization_id', 'name', 'kind', 'role', 'region', 'comuna', 'inventory_enabled'], 'my_context.org');
  });

  it('list_requests_for_supplier trae los campos de la UI y submit_offer es idempotente', async () => {
    const dl = await downloadOpportunities(client, kvStore, ORG);
    expect(dl.ok, JSON.stringify(dl)).toBe(true);
    const items = (dl as any).value.data as any[];
    expect(items.length).toBeGreaterThan(0);
    expectKeys(
      items[0],
      ['id', 'buyer_trade_name', 'product_name', 'variety', 'quantity', 'remaining_quantity', 'unit_code', 'quality', 'destination_region', 'destination_comuna', 'window_start', 'window_end', 'expires_at', 'payment_terms', 'logistics', 'notes', 'is_direct_to_me', 'my_offer', 'audience', 'status'],
      'list_requests_for_supplier.items',
    );
    const req = items.find((i) => !i.my_offer) ?? items[0];
    const draft = {
      id: uuid(),
      request_id: req.id,
      organization_id: ORG,
      unit_code: req.unit_code,
      includes_transport: false,
      tax_treatment: 'not_specified',
      quality: 'Primera',
      terms: '',
    } as any;
    const validUntil = new Date(Date.now() + 86_400_000).toISOString();
    const a = await submitOffer(client, { draft, quantity: '1', unitPrice: '700', validUntilIso: validUntil, deliveryDate: null });
    expect(a.ok, JSON.stringify(a)).toBe(true);
    expectKeys((a as any).value, ['id', 'request_id', 'status', 'quantity', 'unit_code', 'unit_price_clp', 'total_clp'], 'submit_offer');
    const b = await submitOffer(client, { draft, quantity: '1', unitPrice: '700', validUntilIso: validUntil, deliveryDate: null });
    expect(b.ok).toBe(true);
    expect((b as any).value.id).toBe(draft.id);
    offerId = draft.id;
    const n = await t.admin<{ n: number }>(`select count(*)::int as n from public.offers where id = $1`, [draft.id]);
    expect(n[0].n).toBe(1);
    const again = await downloadOpportunities(client, kvStore, ORG);
    const mine = ((again as any).value.data as any[]).find((i) => i.id === req.id);
    expectKeys(mine?.my_offer, ['id', 'status', 'quantity', 'unit_code', 'unit_price_clp', 'total_clp'], 'my_offer');
  });

  it('list_orders entrega los campos de OrdersScreen (pedido creado por la empresa)', async () => {
    expect(offerId).toBeTruthy();
    const req = await t.admin<{ buyer_organization_id: string }>(
      `select r.buyer_organization_id from public.offers o join public.purchase_requests r on r.id = o.request_id where o.id = $1`, [offerId]);
    const buyerEmail = req[0]!.buyer_organization_id === IDS.orgB1 ? EMAILS.b1 : EMAILS.b2;
    const order = await t.asUser(buyerEmail).rpc('select_offer', { p_offer_id: offerId });
    expect(order.status).toBe('awaiting_supplier');
    const r = await downloadOrders(client, kvStore, ORG);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const raw = await t.asUser(EMAILS.p1).rpc('list_orders', { p_organization_id: ORG });
    expect(Array.isArray(raw.items)).toBe(true);
    const cached = (r as any).value.data as any[];
    expect(cached.some((o) => o.id === order.id), 'el pedido no queda en la copia local').toBe(true);
    {
      expectKeys(
        raw.items.find((o: any) => o.id === order.id),
        ['id', 'product_name', 'quantity', 'unit_code', 'buyer_trade_name', 'status', 'total_clp', 'confirm_deadline', 'delivered_at', 'cancelled_at', 'cancelled_reason', 'sale_document_id', 'supplier_organization_id'],
        'list_orders.items',
      );
    }
  });

  it('sin red: submit_offer no envía y lo dice', async () => {
    client.online = false;
    const r = await submitOffer(client, {
      draft: { id: uuid(), request_id: uuid(), organization_id: ORG, unit_code: 'kg', includes_transport: false, tax_treatment: 'not_specified', quality: '', terms: '' } as any,
      quantity: '1',
      unitPrice: '1',
      validUntilIso: null,
      deliveryDate: null,
    });
    expect(r.ok).toBe(false);
    client.online = true;
  });
});
