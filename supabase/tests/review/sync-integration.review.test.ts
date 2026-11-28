/**
 * Revisión adversarial — integración extremo a extremo del motor de sincronización del dominio
 * (packages/domain/src/sync) con el SQL real (sync_push / sync_pull / sync_bootstrap) sobre PGlite.
 *
 * El Transport llama las RPC como productor1 (organización DEMO «Huerta Demo Los Aromos») y traduce
 * los errores como lo haría PostgREST: 42501 → HTTP 403, P0001 → HTTP 400, otros → 500.
 * Todos los datos son ficticios (DEMO).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, IDS, TestDb, uuid, type DbError } from '../src/harness';
import {
  LOCAL_STATUS_LABELS,
  MemoryStore,
  SyncEngine,
  TransportError,
  configureSyncContext,
  createExpenseCommand,
  createSaleCommand,
  createSettlementCommand,
  discardLocalChanges,
  listRecordViews,
  localSummary,
  recordHarvestCommand,
  reverseSettlementCommand,
  reverseDocumentCommand,
  upsertContactCommand,
  type BootstrapResponse,
  type CommandDeps,
  type Operation,
  type OutboxEntry,
  type PullResponse,
  type PushResponse,
  type Transport,
  isExpenseCategory,
} from '../../../packages/domain/src/index';

const ORG = IDS.orgP1;
let t: TestDb;

beforeAll(async () => {
  t = await TestDb.create();
});
afterAll(async () => t?.close());

const p1 = () => t.asUser(EMAILS.p1);

/** Transport real sobre PGlite. Permite simular red caída y respuesta perdida tras ejecutar. */
class PgTransport implements Transport {
  offline = false;
  /** Cuántas respuestas de push se "pierden" después de ejecutarse en la base. */
  losePushResponses = 0;
  pushCalls = 0;
  lastPushResults: any[] = [];
  constructor(private readonly email: string) {}

  private async call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    if (this.offline) throw new TransportError({ kind: 'network' });
    try {
      const r = await t.asUser(this.email).rpc(fn, args);
      // Viaja por la red como JSON.
      return JSON.parse(JSON.stringify(r)) as T;
    } catch (e) {
      const err = e as DbError;
      const status = err.code === '42501' ? 403 : err.code === 'P0001' ? 400 : 500;
      throw new TransportError({ kind: 'http', status, code: err.hint, message: err.message });
    }
  }

  async push(organizationId: string, deviceId: string, operations: Operation[]): Promise<PushResponse> {
    this.pushCalls++;
    const r = await this.call<PushResponse>('sync_push', {
      p_organization_id: organizationId,
      p_device_id: deviceId,
      p_operations: operations,
    });
    this.lastPushResults = r.results as any[];
    if (this.losePushResponses > 0) {
      this.losePushResponses--;
      throw new TransportError({ kind: 'network', message: 'Se cortó la conexión antes de recibir la respuesta.' });
    }
    return r;
  }
  pull(organizationId: string, cursor: string | null, limit: number): Promise<PullResponse> {
    return this.call<PullResponse>('sync_pull', { p_organization_id: organizationId, p_cursor: cursor, p_limit: limit });
  }
  bootstrap(organizationId: string): Promise<BootstrapResponse> {
    return this.call<BootstrapResponse>('sync_bootstrap', { p_organization_id: organizationId });
  }
}

interface Phone {
  store: MemoryStore;
  transport: PgTransport;
  engine: SyncEngine;
  clock: { t: number };
  deps: CommandDeps;
  deviceId: string;
  advance(ms?: number): void;
}

async function phone(opts: { maxBatchOps?: number } = {}): Promise<Phone> {
  const clock = { t: Date.parse('2026-11-26T12:00:00Z') };
  const store = new MemoryStore();
  const transport = new PgTransport(EMAILS.p1);
  const deviceId = uuid();
  const deps: CommandDeps = { uuid: () => crypto.randomUUID(), now: () => new Date(clock.t) };
  await configureSyncContext(store, { organizationId: ORG, deviceId });
  const engine = new SyncEngine({ store, transport, now: () => clock.t, random: () => 0, ...opts });
  return { store, transport, engine, clock, deps, deviceId, advance: (ms = 60 * 60_000) => void (clock.t += ms) };
}

/** Otro dispositivo (p. ej. la web) escribiendo directamente por sync_push. */
async function pushFromOtherDevice(ops: Array<Partial<Operation> & { command: string; payload: Record<string, unknown> }>) {
  const full = ops.map((o) => ({
    operation_id: o.operation_id ?? uuid(),
    schema_version: 1,
    command: o.command,
    entity_id: o.entity_id ?? uuid(),
    base_version: o.base_version ?? 0,
    depends_on: o.depends_on ?? [],
    payload: o.payload,
  }));
  const r = await p1().rpc('sync_push', { p_organization_id: ORG, p_device_id: OTHER_DEVICE, p_operations: full });
  return { ops: full, results: r.results as any[] };
}
const OTHER_DEVICE = uuid();

async function countDocs(id: string): Promise<number> {
  const r = await p1().query<{ n: number }>('select count(*)::int as n from public.financial_documents where id = $1', [id]);
  return r[0]!.n;
}
async function outbox(store: MemoryStore): Promise<OutboxEntry[]> {
  return store.transaction((tx) => tx.listOutbox());
}
async function rec(store: MemoryStore, entity: string, id: string) {
  return store.transaction((tx) => tx.getRecord(entity, id));
}
const SUMMARY_KEYS = [
  'sales_clp', 'receipts_clp', 'expenses_clp', 'payments_clp', 'receivable_clp', 'payable_clp',
  'net_cash_flow_clp', 'recorded_result_clp', 'documents_count',
] as const;
async function compareSummaries(store: MemoryStore, from: string, to: string) {
  const local = await localSummary(store, { from, to });
  const server = await p1().rpc('report_summary', { p_organization_id: ORG, p_from: from, p_to: to });
  const pick = (o: any) => Object.fromEntries(SUMMARY_KEYS.map((k) => [k, o[k]]));
  return { local: pick(local), server: pick(server) };
}

describe('E2E motor de dominio ↔ SQL real (PGlite)', () => {
  it('CA01/CA02 — venta y gasto sin red, reconexión y sincronización → una sola vez en financial_documents', async () => {
    const ph = await phone();
    ph.transport.offline = true;
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-01-10', counterparty_name: 'Feria DEMO', lines: [{ product_id: IDS.tomate, quantity: '200', unit: 'kg', unit_price_clp: '600' }] },
      ph.deps,
    );
    const expense = await createExpenseCommand(
      ph.store,
      { occurred_on: '2027-01-11', category: 'fertilizantes', amount_clp: 35000, concept: 'Fertilizante DEMO' },
      ph.deps,
    );
    expect(sale.message).toBe('Guardado en este teléfono');
    const off = await ph.engine.syncNow();
    expect(off.state).toBe('offline');
    expect((await rec(ph.store, 'financial_documents', sale.record.id))?.sync_status).toBe('pending');

    // Reconexión.
    ph.transport.offline = false;
    ph.advance();
    const on = await ph.engine.syncNow();
    expect(on.state).toBe('ok');
    expect(on.confirmed).toBe(2);
    expect(await countDocs(sale.record.id)).toBe(1);
    expect(await countDocs(expense.record.id)).toBe(1);
    const [srv] = await p1().query('select total_clp::int as total, kind, category from public.financial_documents where id = $1', [expense.record.id]);
    expect(srv).toEqual({ total: 35000, kind: 'expense', category: 'fertilizantes' });

    // Reintento adicional: no se reenvía nada ni se duplica.
    ph.advance();
    const again = await ph.engine.syncNow();
    expect(again.sent).toBe(0);
    expect(await countDocs(sale.record.id)).toBe(1);

    const views = await listRecordViews(ph.store, 'financial_documents');
    const mine = views.filter((v) => v.id === sale.record.id || v.id === expense.record.id);
    expect(mine).toHaveLength(2);
    expect(mine.every((v) => v.statusLabel === LOCAL_STATUS_LABELS.backed_up)).toBe(true);

    const { local, server } = await compareSummaries(ph.store, '2027-01-01', '2027-01-31');
    expect(local).toEqual(server);
  });

  it('CA03 — respuesta perdida (push se ejecuta, la red cae antes de responder) y reintentos → un efecto', async () => {
    const ph = await phone();
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-02-03', lines: [{ product_id: IDS.lechuga, quantity: '10', unit: 'unidad', unit_price_clp: '700' }] },
      ph.deps,
    );
    ph.transport.losePushResponses = 3;
    for (let i = 0; i < 3; i++) {
      const r = await ph.engine.syncNow();
      expect(r.state).toBe('offline');
      ph.advance();
    }
    expect(ph.transport.lastPushResults[0]).toMatchObject({ status: 'duplicate', entity_id: sale.record.id });
    const ok = await ph.engine.syncNow();
    expect(ok.state).toBe('ok');
    expect(ok.confirmed).toBe(1);
    expect(ph.transport.pushCalls).toBe(4);
    expect(await countDocs(sale.record.id)).toBe(1);
    const lines = await p1().query<{ n: number }>('select count(*)::int as n from public.document_lines where document_id = $1', [sale.record.id]);
    expect(lines[0]!.n).toBe(1);
    const ob = await outbox(ph.store);
    expect(ob.find((e) => e.entity_id === sale.record.id)?.status).toBe('confirmed');
    const s = await p1().rpc('report_summary', { p_organization_id: ORG, p_from: '2027-02-03', p_to: '2027-02-03' });
    expect(s.sales_clp).toBe(7000);
  });

  it('venta + cobro dependientes en el MISMO lote → ambos aceptados en orden', async () => {
    const ph = await phone();
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-03-02', lines: [{ product_id: IDS.tomate, quantity: '200.000', unit: 'kg', unit_price_clp: '600.0000' }] },
      ph.deps,
    );
    const receipt = await createSettlementCommand(ph.store, { document_id: sale.record.id, occurred_on: '2027-03-03', amount_clp: 50000, method: 'cash' }, ph.deps);
    expect(receipt.operation.depends_on).toEqual([sale.operation.operation_id]);
    const r = await ph.engine.syncNow();
    expect(r.state).toBe('ok');
    expect(ph.transport.pushCalls).toBe(1);
    expect(ph.transport.lastPushResults.map((x) => x.status)).toEqual(['accepted', 'accepted']);
    const [bal] = await p1().query('select balance_clp::int as b from public.document_balances where document_id = $1', [sale.record.id]);
    expect(bal).toEqual({ b: 70000 });
    expect((await rec(ph.store, 'settlements', receipt.record.id))?.sync_status).toBe('backed_up');
  });

  it('venta + cobro dependientes en lotes DISTINTOS (maxBatchOps=1) → ambos aceptados', async () => {
    const ph = await phone({ maxBatchOps: 1 });
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-03-05', lines: [{ product_id: IDS.tomate, quantity: '100', unit: 'kg', unit_price_clp: '1000' }] },
      ph.deps,
    );
    const receipt = await createSettlementCommand(ph.store, { document_id: sale.record.id, occurred_on: '2027-03-06', amount_clp: 30000, method: 'transfer' }, ph.deps);
    const r = await ph.engine.syncNow();
    expect(r.state).toBe('ok');
    expect(ph.transport.pushCalls).toBe(2);
    expect(r.confirmed).toBe(2);
    const [st] = await p1().query('select status, amount_clp::int as a from public.settlements where id = $1', [receipt.record.id]);
    expect(st).toEqual({ status: 'applied', a: 30000 });
  });

  it('cobro creado cuando la venta ya fue enviada pero su respuesta se perdió → mismo lote, sin duplicar', async () => {
    const ph = await phone();
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-03-08', lines: [{ product_id: IDS.tomate, quantity: '10', unit: 'kg', unit_price_clp: '1000' }] },
      ph.deps,
    );
    ph.transport.losePushResponses = 1;
    await ph.engine.syncNow();
    const receipt = await createSettlementCommand(ph.store, { document_id: sale.record.id, occurred_on: '2027-03-08', amount_clp: 10000, method: 'cash' }, ph.deps);
    ph.advance();
    const r = await ph.engine.syncNow();
    expect(r.state).toBe('ok');
    expect(ph.transport.lastPushResults.map((x) => x.status)).toEqual(['duplicate', 'accepted']);
    expect(await countDocs(sale.record.id)).toBe(1);
    expect((await rec(ph.store, 'settlements', receipt.record.id))?.sync_status).toBe('backed_up');
  });

  it('conflicto de contacto (CA08) llega a la UI como «Requiere revisión» con la versión del servidor', async () => {
    const ph = await phone();
    const c = await upsertContactCommand(ph.store, { name: 'Comprador DEMO Uno', phone: '+56 9 1111 1111' }, ph.deps);
    await ph.engine.syncNow();
    expect((await rec(ph.store, 'contacts', c.record.id))?.server_version).toBe(1);
    // Edición desde otro dispositivo (versión 1 → 2).
    const other = await pushFromOtherDevice([{ command: 'upsert_contact', entity_id: c.record.id, base_version: 1, payload: { name: 'Comprador DEMO (web)' } }]);
    expect(other.results[0].status).toBe('accepted');
    // Edición local sobre la versión 1.
    await upsertContactCommand(ph.store, { id: c.record.id, name: 'Comprador DEMO (teléfono)' }, ph.deps);
    ph.advance();
    const r = await ph.engine.syncNow();
    expect(r.needsReview).toBe(1);
    const view = (await listRecordViews(ph.store, 'contacts')).find((v) => v.id === c.record.id)!;
    expect(view.status).toBe('needs_review');
    expect(view.statusLabel).toBe('Requiere revisión');
    expect(view.reviewMessage).toMatch(/otro dispositivo/);
    expect(view.data.name).toBe('Comprador DEMO (teléfono)'); // la entrada local se conserva
    const local = await rec(ph.store, 'contacts', c.record.id);
    expect(local?.server_data?.name).toBe('Comprador DEMO (web)');
    expect(local?.server_version).toBe(2);
  });

  it('tras un conflicto de contacto, volver a editar el contacto («me quedo con mi versión») llega al servidor', async () => {
    const ph = await phone();
    const c = await upsertContactCommand(ph.store, { name: 'Contacto DEMO Dos' }, ph.deps);
    await ph.engine.syncNow();
    await pushFromOtherDevice([{ command: 'upsert_contact', entity_id: c.record.id, base_version: 1, payload: { name: 'Contacto DEMO Dos (web)' } }]);
    await upsertContactCommand(ph.store, { id: c.record.id, name: 'Contacto DEMO Dos (teléfono)' }, ph.deps);
    ph.advance();
    await ph.engine.syncNow(); // conflicto + pull de la versión 2
    // El usuario revisa y re-guarda su versión sobre la versión vigente del servidor.
    const retry = await upsertContactCommand(ph.store, { id: c.record.id, name: 'Contacto DEMO Dos (definitivo)' }, ph.deps);
    expect(retry.operation.base_version).toBe(2);
    ph.advance();
    await ph.engine.syncNow();
    const sent = ph.transport.lastPushResults.find((x) => x.operation_id === retry.operation.operation_id);
    // Esperado: accepted (base_version coincide). Regresión SYNC-E2E-01 (antes: depends_on incluye la operación en conflicto
    // y el servidor responde DEPENDENCY_FAILED para siempre).
    expect(sent).toMatchObject({ status: 'accepted' });
    const [srv] = await p1().query('select name from public.contacts where id = $1', [c.record.id]);
    expect(srv).toEqual({ name: 'Contacto DEMO Dos (definitivo)' });
  });

  it('CA06 — abono que excede el saldo queda en revisión y se puede corregir revirtiéndolo desde el teléfono', async () => {
    const ph = await phone();
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-04-02', lines: [{ product_id: IDS.tomate, quantity: '100', unit: 'kg', unit_price_clp: '1000' }] },
      ph.deps,
    );
    await ph.engine.syncNow();
    // Otro dispositivo cobra 80.000 antes de que este teléfono descargue.
    await pushFromOtherDevice([
      { command: 'create_settlement', payload: { document_id: sale.record.id, kind: 'receipt', occurred_on: '2027-04-03', amount_clp: 80000, method: 'cash' } },
    ]);
    const mine = await createSettlementCommand(ph.store, { document_id: sale.record.id, occurred_on: '2027-04-03', amount_clp: 80000, method: 'cash' }, ph.deps);
    ph.advance();
    const r = await ph.engine.syncNow();
    expect(ph.transport.lastPushResults[0]).toMatchObject({ status: 'conflict', code: 'SETTLEMENT_EXCEEDS_BALANCE' });
    expect(r.needsReview).toBe(1);
    const view = (await listRecordViews(ph.store, 'settlements')).find((v) => v.id === mine.record.id)!;
    expect(view.statusLabel).toBe('Requiere revisión');
    // El flujo documentado por el servidor (contracts/limitations): revertir el abono en revisión.
    const fix = await reverseSettlementCommand(ph.store, { settlement_id: mine.record.id, reason: 'Duplicado DEMO registrado en otro teléfono' }, ph.deps);
    ph.advance();
    await ph.engine.syncNow();
    const fixEntry = (await outbox(ph.store)).find((e) => e.operation_id === fix.operation.operation_id);
    expect(fixEntry?.last_error?.code).not.toBe('DEPENDENCY_FAILED');
    const [st] = await p1().query('select status from public.settlements where id = $1', [mine.record.id]);
    expect(st).toEqual({ status: 'reversed' });
  });

  it('CA06 — alternativa: descartar el cambio local y revertir el abono en revisión', async () => {
    const ph = await phone();
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-04-10', lines: [{ product_id: IDS.tomate, quantity: '100', unit: 'kg', unit_price_clp: '1000' }] },
      ph.deps,
    );
    await ph.engine.syncNow();
    await pushFromOtherDevice([
      { command: 'create_settlement', payload: { document_id: sale.record.id, kind: 'receipt', occurred_on: '2027-04-11', amount_clp: 80000, method: 'cash' } },
    ]);
    const mine = await createSettlementCommand(ph.store, { document_id: sale.record.id, occurred_on: '2027-04-11', amount_clp: 80000, method: 'cash' }, ph.deps);
    ph.advance();
    await ph.engine.syncNow();
    await discardLocalChanges(ph.store, 'settlements', mine.record.id);
    const after = await rec(ph.store, 'settlements', mine.record.id);
    expect(after?.data.status).toBe('in_review'); // proyección del servidor
    // El servidor sí permite revertir un abono in_review; el dominio debe permitir enviarlo.
    await expect(
      reverseSettlementCommand(ph.store, { settlement_id: mine.record.id, reason: 'Duplicado DEMO' }, ph.deps),
    ).resolves.toMatchObject({ message: 'Guardado en este teléfono' });
  });

  it('pull trae una venta creada «desde la web» (otro device) sin duplicar las locales', async () => {
    const ph = await phone();
    await ph.engine.syncNow(); // bootstrap inicial
    const local = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-05-02', lines: [{ product_id: IDS.tomate, quantity: '5', unit: 'kg', unit_price_clp: '900' }] },
      ph.deps,
    );
    const web = await pushFromOtherDevice([
      {
        command: 'create_sale',
        payload: {
          occurred_on: '2027-05-03', source: 'web', tax_treatment: 'not_specified', currency: 'CLP',
          lines: [{ product_id: IDS.cebolla, quantity: '30.0000', unit: 'kg', unit_price_clp: '450.0000' }],
        },
      },
    ]);
    const webId = web.ops[0]!.entity_id;
    ph.advance();
    const r = await ph.engine.syncNow();
    expect(r.state).toBe('ok');
    const docs = await ph.store.transaction((tx) => tx.listRecords('financial_documents'));
    expect(docs.filter((d) => d.id === local.record.id)).toHaveLength(1);
    expect(docs.filter((d) => d.id === webId)).toHaveLength(1);
    const webRec = docs.find((d) => d.id === webId)!;
    expect(webRec.sync_status).toBe('backed_up');
    expect(webRec.data).toMatchObject({ kind: 'sale', status: 'confirmed', document_role: 'normal', total_clp: 13500, occurred_on: '2027-05-03' });
    const lines = await ph.store.transaction((tx) => tx.listRecords('document_lines'));
    const webLines = lines.filter((l) => l.data.document_id === webId);
    expect(webLines).toHaveLength(1);
    expect(webLines[0]!.data).toMatchObject({ quantity: '30.0000', unit_price_clp: '450.0000', unit_code: 'kg', line_total_clp: 13500 });
    const { local: ls, server: ss } = await compareSummaries(ph.store, '2027-05-01', '2027-05-31');
    expect(ls).toEqual(ss);
  });

  it('resync_required (cambio de época) → bootstrap preserva outbox y registros locales; luego se envían una vez', async () => {
    const ph = await phone();
    await ph.engine.syncNow(); // bootstrap → cursor
    ph.transport.offline = true;
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-06-02', lines: [{ product_id: IDS.tomate, quantity: '3', unit: 'kg', unit_price_clp: '1000' }] },
      ph.deps,
    );
    await ph.engine.syncNow(); // offline → backoff
    ph.transport.offline = false;
    await t.admin('update public.organizations set sync_epoch = gen_random_uuid() where id = $1', [ORG]);
    const r = await ph.engine.syncNow(); // sin avanzar reloj: no hay push, pull → resync → bootstrap
    expect(r.resynced).toBe(true);
    const ob = await outbox(ph.store);
    expect(ob.find((e) => e.operation_id === sale.operation.operation_id)?.status).toBe('pending');
    expect((await rec(ph.store, 'financial_documents', sale.record.id))?.sync_status).toBe('pending');
    ph.advance();
    const r2 = await ph.engine.syncNow();
    expect(r2.state).toBe('ok');
    expect(await countDocs(sale.record.id)).toBe(1);
    expect((await rec(ph.store, 'financial_documents', sale.record.id))?.sync_status).toBe('backed_up');
  });
});

describe('Compatibilidad de formatos dominio ↔ JSON del SQL', () => {
  it('PushResult del SQL cumple domain/src/sync/types.ts (campos y tipos)', async () => {
    const ph = await phone();
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-07-01', lines: [{ product_id: IDS.tomate, quantity: '2.5', unit: 'kg', unit_price_clp: '333.3333' }] },
      ph.deps,
    );
    await ph.engine.syncNow();
    const r = ph.transport.lastPushResults[0];
    expect(r.operation_id).toBe(sale.operation.operation_id);
    expect(['accepted', 'duplicate', 'conflict', 'rejected', 'dependency_pending']).toContain(r.status);
    expect(typeof r.server_version).toBe('number');
    expect(r.entity_id).toBe(sale.record.id);
    // Total local (dominio) = total del servidor (D03).
    expect(r.total_clp).toBe(sale.record.data.total_clp);
    expect(r.warnings).toBeUndefined();
  });

  it('la proyección local de financial_documents conserva sus campos tras el pull (sin perder datos del dispositivo)', async () => {
    const ph = await phone();
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-07-02', lines: [{ product_id: IDS.tomate, quantity: '1', unit: 'kg', unit_price_clp: '1000' }] },
      ph.deps,
    );
    const before = sale.record.data.client_recorded_at;
    expect(typeof before).toBe('string');
    await ph.engine.syncNow();
    const after = await rec(ph.store, 'financial_documents', sale.record.id);
    expect(after?.sync_status).toBe('backed_up');
    // Regresión SYNC-E2E-05: antes el dominio no enviaba client_recorded_at en el payload;
    // el servidor lo dejaba null y el pull borraba la hora registrada en el teléfono.
    expect(after?.data.client_recorded_at).not.toBeNull();
  });

  it('cosecha: la proyección local mantiene cantidad y unidad tras sincronizar', async () => {
    const ph = await phone();
    const h = await recordHarvestCommand(ph.store, { product_id: IDS.tomate, quantity: '12.5', unit: 'kg', occurred_on: '2027-07-03', lot_code: 'LOTE-DEMO-1' }, ph.deps);
    expect(h.record.data).toMatchObject({ quantity: '12.5000', unit_code: 'kg' });
    const r = await ph.engine.syncNow();
    expect(r.state).toBe('ok');
    const after = await rec(ph.store, 'harvest_lots', h.record.id);
    expect(after?.sync_status).toBe('backed_up');
    expect(after?.data).toMatchObject({ quantity: '12.5000', unit_code: 'kg', harvested_on: '2027-07-03' });
  });

  it("source='order' lo reserva el servidor: el dominio lo rechaza localmente y sync_push también", async () => {
    // Regresión SYNC-E2E-06: antes el teléfono guardaba source='order' y el servidor lo rechazaba después.
    const ph = await phone();
    await expect(
      createSaleCommand(
        ph.store,
        { occurred_on: '2027-07-04', source: 'order' as any, lines: [{ product_id: IDS.tomate, quantity: '1', unit: 'kg', unit_price_clp: '1000' }] },
        ph.deps,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_FIELD', field: 'source' });
    expect((await outbox(ph.store)).length).toBe(0);
    const direct = await pushFromOtherDevice([
      { command: 'create_sale', payload: { occurred_on: '2027-07-04', source: 'order', lines: [{ product_id: IDS.tomate, quantity: '1', unit: 'kg', unit_price_clp: '1000' }] } },
    ]);
    expect(direct.results[0]).toMatchObject({ status: 'rejected', code: 'VALIDATION_ERROR' });
    // 'web' sí se acepta extremo a extremo.
    const web = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-07-04', source: 'web', lines: [{ product_id: IDS.tomate, quantity: '1', unit: 'kg', unit_price_clp: '1000' }] },
      ph.deps,
    );
    await ph.engine.syncNow();
    expect(ph.transport.lastPushResults.find((r) => r.operation_id === web.operation.operation_id)).toMatchObject({ status: 'accepted' });
  });

  it('cantidad con 3 decimales en kg (dominio) y 4 decimales en cadena viajan y vuelven como cadena', async () => {
    const ph = await phone();
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-07-05', lines: [{ product_id: IDS.tomate, quantity: '1.255', unit: 'kg', unit_price_clp: '999.9999' }] },
      ph.deps,
    );
    await ph.engine.syncNow();
    expect(ph.transport.lastPushResults[0]).toMatchObject({ status: 'accepted', total_clp: sale.record.data.total_clp });
    const lines = await ph.store.transaction((tx) => tx.listRecords('document_lines'));
    const mine = lines.filter((l) => l.data.document_id === sale.record.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.data).toMatchObject({ quantity: '1.2550', unit_price_clp: '999.9999' });
    expect(typeof mine[0]!.data.line_total_clp).toBe('number');
  });

  it('categorías de gasto: lo que entrega el servidor (demo DEMO) es una categoría conocida por el dominio', async () => {
    const ph = await phone();
    await ph.engine.syncNow();
    const docs = await ph.store.transaction((tx) => tx.listRecords('financial_documents'));
    const expenseCats = docs.filter((d) => d.data.kind === 'expense').map((d) => d.data.category);
    expect(expenseCats.length).toBeGreaterThan(0);
    const unknown = expenseCats.filter((c) => !isExpenseCategory(c));
    // Regresión SYNC-E2E-07: demo_reset usaba 'insumos', que no existe en EXPENSE_CATEGORIES del dominio.
    expect(unknown).toEqual([]);
  });

});

describe('Escenarios adicionales de integración', () => {
  it('venta asociada a un contacto que quedó en conflicto de versión se acepta (el contacto existe en el servidor)', async () => {
    const ph = await phone();
    const c = await upsertContactCommand(ph.store, { name: 'Cliente DEMO Tres' }, ph.deps);
    await ph.engine.syncNow();
    await pushFromOtherDevice([{ command: 'upsert_contact', entity_id: c.record.id, base_version: 1, payload: { name: 'Cliente DEMO Tres (web)' } }]);
    await upsertContactCommand(ph.store, { id: c.record.id, name: 'Cliente DEMO Tres (tel)' }, ph.deps);
    ph.advance();
    await ph.engine.syncNow(); // conflicto
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-08-01', contact_id: c.record.id, lines: [{ product_id: IDS.tomate, quantity: '4', unit: 'kg', unit_price_clp: '1000' }] },
      ph.deps,
    );
    ph.advance();
    await ph.engine.syncNow();
    const sent = ph.transport.lastPushResults.find((x) => x.operation_id === sale.operation.operation_id);
    // Regresión SYNC-E2E-01 (antes depends_on incluía la operación en conflicto del contacto → DEPENDENCY_FAILED).
    expect(sent).toMatchObject({ status: 'accepted' });
    expect(await countDocs(sale.record.id)).toBe(1);
  });

  it('venta + contacto nuevos en el mismo lote → ambos aceptados', async () => {
    const ph = await phone();
    const c = await upsertContactCommand(ph.store, { name: 'Cliente DEMO Cuatro' }, ph.deps);
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-08-02', contact_id: c.record.id, lines: [{ product_id: IDS.tomate, quantity: '2', unit: 'kg', unit_price_clp: '1000' }] },
      ph.deps,
    );
    await ph.engine.syncNow();
    expect(ph.transport.lastPushResults.map((x) => x.status)).toEqual(['accepted', 'accepted']);
    const [d] = await p1().query('select contact_id from public.financial_documents where id = $1', [sale.record.id]);
    expect(d).toEqual({ contact_id: c.record.id });
  });

  it('reversa de documento extremo a extremo: local → servidor → pull; resúmenes local y servidor coinciden', async () => {
    const ph = await phone();
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-09-02', lines: [{ product_id: IDS.tomate, quantity: '10', unit: 'kg', unit_price_clp: '500' }] },
      ph.deps,
    );
    await ph.engine.syncNow();
    const rev = await reverseDocumentCommand(ph.store, { document_id: sale.record.id, reason: 'Error de digitación DEMO' }, ph.deps);
    ph.advance();
    const r = await ph.engine.syncNow();
    expect(r.state).toBe('ok');
    expect(ph.transport.lastPushResults[0]).toMatchObject({ status: 'accepted', entity_id: rev.record.id });
    const orig = await rec(ph.store, 'financial_documents', sale.record.id);
    const reversal = await rec(ph.store, 'financial_documents', rev.record.id);
    expect(orig).toMatchObject({ sync_status: 'backed_up', server_version: 2, data: { status: 'reversed' } });
    expect(reversal).toMatchObject({ sync_status: 'backed_up', data: { document_role: 'reversal', reverses_id: sale.record.id } });
    const { local, server } = await compareSummaries(ph.store, '2027-09-01', '2027-09-30');
    expect(local).toEqual(server);
  });

  it('CA06 + resumen: tras el conflicto y el pull, resumen local = report_summary (incluido in_review_count)', async () => {
    const ph = await phone();
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-10-02', lines: [{ product_id: IDS.tomate, quantity: '100', unit: 'kg', unit_price_clp: '1000' }] },
      ph.deps,
    );
    await ph.engine.syncNow();
    await pushFromOtherDevice([
      { command: 'create_settlement', payload: { document_id: sale.record.id, kind: 'receipt', occurred_on: '2027-10-03', amount_clp: 80000, method: 'cash' } },
    ]);
    await createSettlementCommand(ph.store, { document_id: sale.record.id, occurred_on: '2027-10-03', amount_clp: 80000, method: 'cash' }, ph.deps);
    ph.advance();
    await ph.engine.syncNow();
    const local = await localSummary(ph.store, { from: '2027-10-01', to: '2027-10-31' });
    const server = await p1().rpc('report_summary', { p_organization_id: ORG, p_from: '2027-10-01', p_to: '2027-10-31' });
    for (const k of [...SUMMARY_KEYS, 'in_review_count'] as const) expect({ k, v: (local as any)[k] }).toEqual({ k, v: server[k] });
  });

  it('documento con un abono in_review (llegado por pull): el teléfono bloquea la reversa como el SQL; tras revertir el abono, la reversa se acepta', async () => {
    // Regresión SYNC-E2E-03 / BIZ-07: el dominio ahora cuenta los abonos in_review igual que cmd_reverse_document
    // (SETTLEMENTS_PENDING) y SYNC-E2E-02: el abono in_review se puede revertir desde el teléfono.
    const ph = await phone();
    const sale = await createSaleCommand(
      ph.store,
      { occurred_on: '2027-10-10', lines: [{ product_id: IDS.tomate, quantity: '100', unit: 'kg', unit_price_clp: '1000' }] },
      ph.deps,
    );
    await ph.engine.syncNow();
    const b = await pushFromOtherDevice([
      { command: 'create_settlement', payload: { document_id: sale.record.id, kind: 'receipt', occurred_on: '2027-10-11', amount_clp: 100000, method: 'cash' } },
    ]);
    const c = await pushFromOtherDevice([
      { command: 'create_settlement', payload: { document_id: sale.record.id, kind: 'receipt', occurred_on: '2027-10-11', amount_clp: 50000, method: 'cash' } },
    ]);
    expect(c.results[0].status).toBe('conflict');
    await pushFromOtherDevice([{ command: 'reverse_settlement', payload: { settlement_id: b.ops[0]!.entity_id, reason: 'Error DEMO' } }]);
    ph.advance();
    await ph.engine.syncNow(); // pull: un abono revertido + uno in_review
    await expect(
      reverseDocumentCommand(ph.store, { document_id: sale.record.id, reason: 'Venta mal registrada DEMO' }, ph.deps),
    ).rejects.toMatchObject({ code: 'SETTLEMENTS_PENDING' });

    // Corrección desde el teléfono: revertir el abono en revisión y luego el documento.
    await reverseSettlementCommand(ph.store, { settlement_id: c.ops[0]!.entity_id, reason: 'Excedente DEMO' }, ph.deps);
    ph.advance();
    await ph.engine.syncNow();
    const [st] = await p1().query('select status from public.settlements where id = $1', [c.ops[0]!.entity_id]);
    expect(st).toEqual({ status: 'reversed' });
    const rev = await reverseDocumentCommand(ph.store, { document_id: sale.record.id, reason: 'Venta mal registrada DEMO' }, ph.deps);
    ph.advance();
    await ph.engine.syncNow();
    const sent = ph.transport.lastPushResults.find((x) => x.operation_id === rev.operation.operation_id);
    expect(sent).toMatchObject({ status: 'accepted' });
    const status = await ph.engine.getStatus();
    expect({ pending: status.pendingCount, review: status.needsReviewCount }).toEqual({ pending: 0, review: 0 });
  });
});
