/**
 * Prueba Node del adaptador web (SnapshotStore sobre un localStorage simulado) con el
 * SyncEngine del dominio y un transporte falso:
 *   guardar sin red → «reiniciar» (nueva instancia leyendo el mismo storage) → sincronizar sin
 *   duplicar (incluido el acuse perdido), CA10 (falla de almacenamiento sin éxito falso) y el
 *   mapeo de errores del transporte Supabase.
 *
 * Ejecutar: npm test   (vitest, solo en apps/mobile)
 */

import { describe, expect, it } from 'vitest';
import {
  LocalStoreError,
  SyncEngine,
  TransportError,
  configureSyncContext,
  createExpenseCommand,
  createSaleCommand,
  createSettlementCommand,
  localSummary,
  type BootstrapResponse,
  type Change,
  type Operation,
  type PullResponse,
  type PushResponse,
  type PushResult,
  type Transport,
} from '../src/domain';
import { submitOffer, type MarketClient } from '../src/lib/market';
import { toTransportError } from '../src/lib/rpcErrors';
import { SupabaseTransport, type RpcClientLike } from '../src/lib/transport';
import { MemoryStorage, WEB_STORE_KEY, createWebStorageBundle } from '../src/storage/webStore';
import type { OfferDraft } from '../src/state/types';

const ORG = 'd0000000-0000-4000-8000-000000000001';
const TOMATO = '10000000-0000-4000-8000-000000000001';
/** Web Crypto global de Node ≥ 19 (sin depender de @types/node). */
const randomUUID = (): string => (globalThis as unknown as { crypto: { randomUUID(): string } }).crypto.randomUUID();
const deps = { uuid: randomUUID };

/** Servidor falso con idempotencia por operation_id y feed incremental. */
class FakeServer implements Transport {
  online = false;
  /** Procesa el lote pero «pierde» la respuesta (simula corte de red tras el commit). */
  dropNextAck = false;
  pushCalls = 0;
  readonly processed = new Map<string, PushResult>();
  readonly rows = new Map<string, Record<string, unknown>>();
  private readonly log: Array<{ seq: number; change: Change }> = [];
  private seq = 0;

  private requireOnline() {
    if (!this.online) throw new TransportError({ kind: 'network', code: 'NETWORK' });
  }

  async push(organizationId: string, deviceId: string, operations: Operation[]): Promise<PushResponse> {
    this.requireOnline();
    this.pushCalls++;
    expect(organizationId).toBe(ORG);
    expect(deviceId).toMatch(/^[0-9a-f-]{36}$/);
    const results: PushResult[] = operations.map((op) => {
      const prev = this.processed.get(op.operation_id);
      if (prev) return { ...prev, status: 'duplicate' };
      const p = op.payload as Record<string, unknown>;
      let entity = 'financial_documents';
      let row: Record<string, unknown>;
      if (op.command === 'create_sale' || op.command === 'create_expense') {
        row = { ...p, id: op.entity_id, organization_id: ORG, kind: op.command === 'create_sale' ? 'sale' : 'expense', status: 'confirmed', document_role: 'normal', version: 1 };
      } else if (op.command === 'create_settlement') {
        entity = 'settlements';
        row = { ...p, id: op.entity_id, organization_id: ORG, status: 'applied', reverses_id: null, version: 1 };
      } else {
        throw new Error(`comando no soportado en el servidor falso: ${op.command}`);
      }
      this.rows.set(`${entity}:${op.entity_id}`, row);
      this.log.push({ seq: ++this.seq, change: { entity, entity_id: op.entity_id, op: 'upsert', data: row } });
      const r: PushResult = { operation_id: op.operation_id, status: 'accepted', entity_id: op.entity_id, server_version: 1 };
      this.processed.set(op.operation_id, r);
      return r;
    });
    if (this.dropNextAck) {
      this.dropNextAck = false;
      throw new TransportError({ kind: 'network', code: 'NETWORK' });
    }
    return { results };
  }

  async pull(_org: string, cursor: string | null): Promise<PullResponse> {
    this.requireOnline();
    const from = cursor ? Number(cursor) : 0;
    return { changes: this.log.filter((l) => l.seq > from).map((l) => l.change), cursor: String(this.seq), has_more: false };
  }

  async bootstrap(): Promise<BootstrapResponse> {
    this.requireOnline();
    const snapshot: Record<string, Array<Record<string, unknown>>> = { products: [{ id: TOMATO, name: 'Tomate', active: true }] };
    for (const [key, row] of this.rows) {
      const entity = key.split(':')[0]!;
      (snapshot[entity] ??= []).push(row);
    }
    return { snapshot, cursor: String(this.seq) };
  }
}

/** «Abre la app»: nueva instancia de store + motor sobre el MISMO localStorage. */
/** Reloj de prueba compartido: se adelanta para saltar el backoff entre intentos. */
let clock = Date.parse('2026-11-25T12:00:00Z');
const advance = (ms: number) => (clock += ms);

function openApp(ls: MemoryStorage, server: FakeServer) {
  const bundle = createWebStorageBundle(ls);
  const engine = new SyncEngine({ store: bundle.store, transport: server, random: () => 0, now: () => clock });
  return { bundle, store: bundle.store, engine };
}

describe('adaptador web (SnapshotStore + localStorage) con SyncEngine', () => {
  it('guarda sin red, sobrevive a un reinicio y sincroniza sin duplicar', async () => {
    const ls = new MemoryStorage();
    const server = new FakeServer();

    // ── Primera sesión: sin red ──
    let app = openApp(ls, server);
    expect(app.bundle.kind).toBe('web-localstorage');
    expect(app.bundle.warning).toMatch(/prueba acotada en navegador/i);
    await configureSyncContext(app.store, { organizationId: ORG }, deps);

    const sale = await createSaleCommand(
      app.store,
      { occurred_on: '2026-11-20', counterparty_name: 'Feria Rengo', lines: [{ product_id: TOMATO, quantity: '100', unit: 'kg', unit_price_clp: '850' }] },
      deps,
    );
    expect(sale.message).toBe('Guardado en este teléfono');
    expect(sale.record.sync_status).toBe('saved_local');
    const expense = await createExpenseCommand(app.store, { occurred_on: '2026-11-21', category: 'fertilizantes', amount_clp: 35000, concept: 'fertilizante' }, deps);
    await createSettlementCommand(app.store, { document_id: sale.record.id, occurred_on: '2026-11-22', amount_clp: 50000, method: 'cash' }, deps);

    const offline = await app.engine.syncNow();
    expect(offline.state).toBe('offline');
    let status = await app.engine.getStatus();
    expect(status.pendingCount).toBe(3);
    expect(status.lastSyncOkAt).toBeNull();
    expect(server.processed.size).toBe(0);
    expect(ls.getItem(WEB_STORE_KEY)).toBeTruthy();

    // ── «Cerrar y reabrir» la app: nueva instancia leyendo el mismo storage ──
    app = openApp(ls, server);
    const docs = await app.store.transaction((tx) => tx.listRecords('financial_documents'));
    expect(docs.map((d) => d.id).sort()).toEqual([sale.record.id, expense.record.id].sort());
    expect(docs.every((d) => d.sync_status === 'saved_local' || d.sync_status === 'pending')).toBe(true);
    status = await app.engine.getStatus();
    expect(status.pendingCount).toBe(3);
    const before = await localSummary(app.store, { from: '2026-11-01', to: '2026-11-30' });
    expect(before.sales_clp).toBe(85000);
    expect(before.receipts_clp).toBe(50000);
    expect(before.expenses_clp).toBe(35000);
    expect(before.receivable_clp).toBe(35000);
    expect(before.coverage.unsynced_count).toBe(3);

    // ── Vuelve la conexión, pero el primer acuse se pierde (commit en servidor + corte) ──
    server.online = true;
    server.dropNextAck = true;
    advance(60 * 60_000);
    const lost = await app.engine.syncNow();
    expect(lost.state).toBe('offline');
    expect(server.processed.size).toBe(3); // el servidor sí aplicó
    expect((await app.engine.getStatus()).pendingCount).toBe(3); // el teléfono no lo sabe aún

    // ── Reinicio otra vez y sincronización con conexión ──
    app = openApp(ls, server);
    advance(60 * 60_000);
    const engineNow = app.engine;
    const ok = await engineNow.syncNow();
    expect(ok.state).toBe('ok');
    expect(ok.confirmed).toBe(3);
    expect(server.processed.size).toBe(3); // reenvío = duplicate, sin filas nuevas
    expect([...server.rows.keys()].filter((k) => k.startsWith('financial_documents:'))).toHaveLength(2);
    status = await engineNow.getStatus();
    expect(status.pendingCount).toBe(0);
    expect(status.needsReviewCount).toBe(0);
    expect(status.lastSyncOkAt).not.toBeNull();

    const after = await app.store.transaction(async (tx) => ({
      docs: await tx.listRecords('financial_documents'),
      settlements: await tx.listRecords('settlements'),
      products: await tx.listRecords('products'),
      outbox: await tx.listOutbox(),
    }));
    expect(after.docs).toHaveLength(2); // mismo ID local y servidor: sin doble conteo
    expect(after.settlements).toHaveLength(1);
    expect(after.docs.every((d) => d.sync_status === 'backed_up')).toBe(true);
    expect(after.outbox.every((e) => e.status === 'confirmed')).toBe(true);
    expect(after.products).toHaveLength(1); // catálogo descargado en el bootstrap
    const summary = await localSummary(app.store, { from: '2026-11-01', to: '2026-11-30' });
    expect(summary.sales_clp).toBe(85000);
    expect(summary.coverage.unsynced_count).toBe(0);

    // ── Otra sincronización: no reenvía nada ──
    const calls = server.pushCalls;
    const again = await engineNow.syncNow();
    expect(again.state).toBe('ok');
    expect(again.sent).toBe(0);
    expect(server.pushCalls).toBe(calls);
  });

  it('CA10: si localStorage falla al guardar, no hay éxito ni datos a medias (también tras reiniciar)', async () => {
    const ls = new MemoryStorage();
    const server = new FakeServer();
    let app = openApp(ls, server);
    await configureSyncContext(app.store, { organizationId: ORG }, deps);
    ls.failOnSet = () => true;
    await expect(
      createSaleCommand(app.store, { occurred_on: '2026-11-20', lines: [{ concept: 'lechuga', quantity: '10', unit: 'unidad', unit_price_clp: '500' }] }, deps),
    ).rejects.toBeInstanceOf(LocalStoreError);
    ls.failOnSet = null;
    expect(await app.store.transaction((tx) => tx.listRecords('financial_documents'))).toHaveLength(0);
    expect(await app.store.transaction((tx) => tx.listOutbox())).toHaveLength(0);
    app = openApp(ls, server);
    expect(await app.store.transaction((tx) => tx.listOutbox())).toHaveLength(0);
    expect((await app.store.transaction((tx) => tx.getMeta())).organizationId).toBe(ORG);
  });

  it('401 pausa la cola sin perderla y se reanuda tras iniciar sesión', async () => {
    const ls = new MemoryStorage();
    const transport: Transport = {
      push: async () => {
        throw new TransportError({ kind: 'http', status: 401, code: 'UNAUTHENTICATED' });
      },
      pull: async () => ({ changes: [], cursor: '0', has_more: false }),
      bootstrap: async () => ({ snapshot: {}, cursor: '0' }),
    };
    const bundle = createWebStorageBundle(ls);
    const engine = new SyncEngine({ store: bundle.store, transport });
    await configureSyncContext(bundle.store, { organizationId: ORG }, deps);
    await createExpenseCommand(bundle.store, { occurred_on: '2026-11-21', category: 'transporte', amount_clp: 12000 }, deps);
    const r = await engine.syncNow();
    expect(r.state).toBe('auth_required');
    const st = await engine.getStatus();
    expect(st.authRequired).toBe(true);
    expect(st.pendingCount).toBe(1);
    await engine.resumeAfterAuth();
    expect((await engine.getStatus()).authRequired).toBe(false);
  });
});

describe('SupabaseTransport: mapeo de errores a TransportError', () => {
  function client(result: { data: unknown; error: unknown; status: number } | Error, session: unknown = { access_token: 'x' }): RpcClientLike {
    return {
      rpc: () => {
        const p = result instanceof Error ? Promise.reject(result) : Promise.resolve(result as never);
        return { then: (a: never, b: never) => p.then(a, b) } as never;
      },
      auth: { getSession: async () => ({ data: { session }, error: null }) },
    };
  }

  it('fetch fallido → network', async () => {
    const t = new SupabaseTransport({ getClient: () => client(new TypeError('Network request failed')) });
    await expect(t.push(ORG, randomUUID(), [])).rejects.toMatchObject({ kind: 'network' });
  });

  it('respuesta con status 0 → network', async () => {
    const t = new SupabaseTransport({ getClient: () => client({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }) });
    await expect(t.pull(ORG, null, 200)).rejects.toMatchObject({ kind: 'network' });
  });

  it('429 con Retry-After → http 429 con retryAfterMs', async () => {
    const t = new SupabaseTransport({ getClient: () => client({ data: null, error: { message: 'Too many requests' }, status: 429 }), getRetryAfter: () => '30' });
    await expect(t.push(ORG, randomUUID(), [])).rejects.toMatchObject({ kind: 'http', status: 429, retryAfterMs: 30_000 });
  });

  it('503 → http 503; 403 → http 403 con código', async () => {
    const t503 = new SupabaseTransport({ getClient: () => client({ data: null, error: { message: 'unavailable' }, status: 503 }) });
    await expect(t503.bootstrap(ORG)).rejects.toMatchObject({ kind: 'http', status: 503 });
    const t403 = new SupabaseTransport({ getClient: () => client({ data: null, error: { message: 'FORBIDDEN: sin permiso', hint: 'FORBIDDEN' }, status: 403 }) });
    await expect(t403.push(ORG, randomUUID(), [])).rejects.toMatchObject({ kind: 'http', status: 403, code: 'FORBIDDEN' });
  });

  it('sin sesión → 401 (pide iniciar sesión sin perder la cola)', async () => {
    const t = new SupabaseTransport({ getClient: () => client({ data: {}, error: null, status: 200 }, null) });
    await expect(t.push(ORG, randomUUID(), [])).rejects.toMatchObject({ kind: 'http', status: 401 });
  });

  it('INVALID_CURSOR en sync_pull → resync_required', async () => {
    const t = new SupabaseTransport({ getClient: () => client({ data: null, error: { message: 'INVALID_CURSOR: cursor ilegible', hint: 'INVALID_CURSOR' }, status: 400 }) });
    await expect(t.pull(ORG, 'xx', 200)).resolves.toEqual({ resync_required: true });
  });

  it('toTransportError usa error.hint ?? message.split(":")[0]', () => {
    const e = toTransportError({ message: 'DEVICE_REVOKED: dispositivo revocado' }, 400);
    expect(e.code).toBe('DEVICE_REVOKED');
    expect(e.message).toBe('dispositivo revocado');
  });
});

describe('ofertas: publicar solo en línea, idempotente por id', () => {
  const draft: OfferDraft = {
    id: randomUUID(),
    request_id: 'd2000000-0000-4000-8000-000000000001',
    organization_id: ORG,
    quantity: '200',
    unit_code: 'kg',
    unit_price_text: '850',
    includes_transport: false,
    tax_treatment: 'not_specified',
    delivery_date: '',
    valid_until: '',
    quality: '',
    terms: '',
    saved_at: new Date().toISOString(),
  };

  it('envía el mismo id y lee los errores de negocio', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const ok: MarketClient = {
      rpc: async (fn, args) => {
        calls.push({ fn, ...(args ?? {}) });
        return { data: { id: draft.id, request_id: draft.request_id, status: 'submitted' }, error: null, status: 200 };
      },
    };
    const r = await submitOffer(ok, { draft, quantity: '200', unitPrice: '850', validUntilIso: null, deliveryDate: null });
    expect(r.ok).toBe(true);
    expect(calls[0]).toMatchObject({ fn: 'submit_offer', p: { id: draft.id, supplier_organization_id: ORG, status: 'submitted', unit_code: 'kg' } });

    const expired: MarketClient = {
      rpc: async () => ({ data: null, error: { message: 'REQUEST_EXPIRED: La solicitud venció', hint: 'REQUEST_EXPIRED' }, status: 400 }),
    };
    const e = await submitOffer(expired, { draft, quantity: '200', unitPrice: '850', validUntilIso: null, deliveryDate: null });
    expect(e.ok).toBe(false);
    if (!e.ok) {
      expect(e.code).toBe('REQUEST_EXPIRED');
      expect(e.message).toMatch(/borrador sigue guardado/);
    }

    const offline: MarketClient = { rpc: async () => Promise.reject(new TypeError('Network request failed')) };
    const n = await submitOffer(offline, { draft, quantity: '200', unitPrice: '850', validUntilIso: null, deliveryDate: null });
    expect(n.ok).toBe(false);
    if (!n.ok) expect(n.message).toMatch(/Sin conexión/);
  });
});
