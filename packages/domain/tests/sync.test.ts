import { beforeEach, describe, expect, it } from 'vitest';
import {
  LOCAL_STATUS_LABELS,
  LocalStoreError,
  MemoryStore,
  SyncEngine,
  applyBootstrap,
  configureSyncContext,
  createExpenseCommand,
  createSaleCommand,
  createSettlementCommand,
  discardLocalChanges,
  localSummary,
  recordHarvestCommand,
  reverseDocumentCommand,
  upsertContactCommand,
  type CommandDeps,
  type OutboxEntry,
} from '../src/index';
import { FakeServer } from './helpers/fakeServer';

const ORG = '00000000-0000-4000-8000-0000000000aa';
const DEVICE = '00000000-0000-4000-8000-0000000000dd';
const TOMATE = '00000000-0000-4000-8000-000000000101';
const PERIOD = { from: '2026-11-01', to: '2026-11-30' };

function uuidGen(prefix = 'e'): () => string {
  let n = 0;
  return () => `00000000-0000-4000-8${prefix.padStart(3, '0')}-${(++n).toString(16).padStart(12, '0')}`;
}

interface Ctx {
  store: MemoryStore;
  server: FakeServer;
  engine: SyncEngine;
  clock: { t: number };
  deps: CommandDeps;
}

async function setup(opts: { maxBatchBytes?: number } = {}): Promise<Ctx> {
  const clock = { t: Date.parse('2026-11-26T12:00:00Z') };
  const store = new MemoryStore();
  const server = new FakeServer(ORG);
  const deps: CommandDeps = { uuid: uuidGen('a'), now: () => new Date(clock.t) };
  await configureSyncContext(store, { organizationId: ORG, deviceId: DEVICE });
  const engine = new SyncEngine({ store, transport: server, now: () => clock.t, random: () => 0, ...opts });
  return { store, server, engine, clock, deps };
}

const sale = (extra: Record<string, unknown> = {}) => ({
  occurred_on: '2026-11-26',
  lines: [{ product_id: TOMATE, quantity: '200', unit: 'kg', unit_price_clp: '600' }],
  ...extra,
});

async function outbox(store: MemoryStore): Promise<OutboxEntry[]> {
  return store.transaction((tx) => tx.listOutbox());
}

describe('guardado local atómico', () => {
  it('CA01 simulado: sin red la venta persiste tras reiniciar, queda pendiente y el resumen local coincide', async () => {
    const { store, server, engine, deps } = await setup();
    server.offline = true;
    const res = await createSaleCommand(store, sale(), deps);
    expect(res.message).toBe('Guardado en este teléfono');
    expect(res.operation).toMatchObject({ command: 'create_sale', schema_version: 1, base_version: 0, depends_on: [], status: 'pending' });
    expect(res.operation.payload).toMatchObject({ total_clp: 120000, currency: 'CLP', lines: [{ quantity: '200.0000', unit_price_clp: '600.0000', line_total_clp: 120000 }] });
    expect(LOCAL_STATUS_LABELS[res.record.sync_status]).toBe('Guardado en este teléfono');

    const report = await engine.syncNow();
    expect(report.state).toBe('offline');

    // «Reinicio» de la app: nuevo store desde el snapshot persistido.
    const restarted = new MemoryStore({ initial: store.dump() });
    const rec = await restarted.transaction((tx) => tx.getRecord('financial_documents', res.record.id));
    expect(rec?.sync_status).toBe('pending');
    expect(LOCAL_STATUS_LABELS[rec!.sync_status]).toBe('Pendiente de enviar');
    const ob = await outbox(restarted);
    expect(ob).toHaveLength(1);
    expect(ob[0]!.status).toBe('pending');
    const summary = await localSummary(restarted, PERIOD);
    expect(summary.sales_clp).toBe(120000);
    expect(summary.receivable_clp).toBe(120000);
    expect(summary.coverage.unsynced_count).toBe(1);

    const status = await new SyncEngine({ store: restarted, transport: server }).getStatus();
    expect(status.pendingCount).toBe(1);
    expect(status.message).toContain('Sin conexión');
  });

  it('CA10: si falla el almacenamiento no se muestra guardado y no queda nada a medias', async () => {
    let fail = false;
    const store = new MemoryStore({ failOnSave: () => fail });
    await configureSyncContext(store, { organizationId: ORG, deviceId: DEVICE });
    fail = true;
    await expect(createSaleCommand(store, sale(), { uuid: uuidGen() })).rejects.toBeInstanceOf(LocalStoreError);
    fail = false;
    expect(await outbox(store)).toHaveLength(0);
    expect(await store.transaction((tx) => tx.listRecords('financial_documents'))).toHaveLength(0);
  });

  it('valida reglas locales antes de guardar', async () => {
    const { store, deps } = await setup();
    await expect(createSaleCommand(store, sale({ lines: [] }), deps)).rejects.toMatchObject({ code: 'LINES_REQUIRED' });
    await expect(createSaleCommand(store, sale({ occurred_on: '2026-13-01' }), deps)).rejects.toMatchObject({ code: 'INVALID_DATE' });
    await expect(
      createSaleCommand(store, sale({ lines: [{ product_id: TOMATE, quantity: '1.5', unit: 'cajon', unit_price_clp: '9000' }] }), deps),
    ).rejects.toMatchObject({ code: 'INVALID_QUANTITY' });
    await expect(createExpenseCommand(store, { occurred_on: '2026-11-26', category: null, amount_clp: 1000 }, deps)).rejects.toMatchObject({ code: 'CATEGORY_REQUIRED' });
    expect(await outbox(store)).toHaveLength(0);
  });

  it('sin organización vinculada no guarda', async () => {
    const store = new MemoryStore();
    await expect(createSaleCommand(store, sale(), { uuid: uuidGen() })).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });
});

describe('envío idempotente', () => {
  it('CA03: respuesta perdida y 10 reintentos → un solo documento y un efecto', async () => {
    const { store, server, engine, clock, deps } = await setup();
    const res = await createSaleCommand(store, sale(), deps);
    // El servidor procesa pero la respuesta se pierde 10 veces seguidas.
    server.failNextPush(...Array.from({ length: 10 }, () => ({ kind: 'network' as const, afterProcessing: true })));
    for (let i = 0; i < 10; i++) {
      const r = await engine.syncNow();
      expect(r.state).toBe('offline');
      clock.t += 60 * 60_000; // avanzar más allá del backoff
    }
    const final = await engine.syncNow();
    expect(final.state).toBe('ok');
    expect(server.pushCalls).toHaveLength(11);
    expect(server.tables.financial_documents!.size).toBe(1);
    expect(server.effects.create_sale).toBe(1);
    const [entry] = await outbox(store);
    expect(entry).toMatchObject({ status: 'confirmed', attempts: 10 });
    expect(entry!.result?.status).toBe('duplicate');
    const rec = await store.transaction((tx) => tx.getRecord('financial_documents', res.record.id));
    expect(rec?.sync_status).toBe('backed_up');
    expect(LOCAL_STATUS_LABELS[rec!.sync_status]).toBe('Respaldado');
    // Sin doble conteo tras confirmar y descargar el mismo documento.
    expect((await localSummary(store, PERIOD)).sales_clp).toBe(120000);
  });

  it('backoff exponencial: no reenvía antes de next_attempt_at', async () => {
    const { store, server, engine, clock, deps } = await setup();
    await createSaleCommand(store, sale(), deps);
    server.offline = true;
    await engine.syncNow();
    const [e1] = await outbox(store);
    expect(e1!.attempts).toBe(1);
    expect(e1!.next_attempt_at).toBe(clock.t + 1000); // base 2 s, jitter 0 → 1 s
    await engine.syncNow(); // aún no vence
    expect(server.pushCalls).toHaveLength(1);
    clock.t += 1000;
    await engine.syncNow();
    const [e2] = await outbox(store);
    expect(e2!.attempts).toBe(2);
    expect(e2!.next_attempt_at).toBe(clock.t + 2000);
  });

  it('lotes de ≤ 100 operaciones', async () => {
    const { store, server, engine, deps } = await setup();
    for (let i = 0; i < 250; i++) await createExpenseCommand(store, { occurred_on: '2026-11-20', category: 'transporte', amount_clp: 1000 + i, concept: 'Flete DEMO' }, deps);
    const r = await engine.syncNow();
    expect(r.state).toBe('ok');
    expect(server.pushCalls.map((b) => b.length)).toEqual([100, 100, 50]);
    expect(server.effects.create_expense).toBe(250);
  });

  it('lotes limitados por bytes', async () => {
    const { store, server, engine, deps } = await setup({ maxBatchBytes: 2_000 });
    for (let i = 0; i < 10; i++) await createSaleCommand(store, sale(), deps);
    await engine.syncNow();
    expect(server.pushCalls.length).toBeGreaterThan(1);
    for (const b of server.pushCalls) expect(JSON.stringify(b).length).toBeLessThanOrEqual(2_000);
    expect(server.effects.create_sale).toBe(10);
  });
});

describe('dependencias', () => {
  it('contacto → venta → abono: se envían en orden y con depends_on', async () => {
    const { store, server, engine, deps } = await setup();
    const c = await upsertContactCommand(store, { name: 'Feria DEMO Rengo', phone: '+56 9 1234 5678' }, deps);
    const v = await createSaleCommand(store, sale({ contact_id: c.record.id }), deps);
    const a = await createSettlementCommand(store, { document_id: v.record.id, occurred_on: '2026-11-26', amount_clp: 50000, method: 'cash' }, deps);
    expect(v.operation.depends_on).toEqual([c.operation.operation_id]);
    expect(a.operation.depends_on).toEqual([v.operation.operation_id]);
    expect(a.operation.payload).toMatchObject({ kind: 'receipt', amount_clp: 50000 });

    const r = await engine.syncNow();
    expect(r.state).toBe('ok');
    expect(server.pushCalls[0]!.map((o) => o.command)).toEqual(['upsert_contact', 'create_sale', 'create_settlement']);
    const s = await localSummary(store, PERIOD);
    expect(s).toMatchObject({ sales_clp: 120000, receipts_clp: 50000, receivable_clp: 70000 });
  });

  it('dependency_pending se reintenta luego; el abono nunca queda huérfano', async () => {
    const { store, server, engine, clock, deps } = await setup();
    const v = await createSaleCommand(store, sale(), deps);
    const a = await createSettlementCommand(store, { document_id: v.record.id, occurred_on: '2026-11-26', amount_clp: 20000, method: 'transfer' }, deps);
    server.dependencyPendingOnce.add(v.operation.operation_id);
    await engine.syncNow();
    // 1er lote: venta y abono juntos (en orden); la venta → dependency_pending y el abono,
    // cuyo documento no existe aún, también → dependency_pending. Nada huérfano en el servidor.
    expect(server.pushCalls).toHaveLength(1);
    expect(server.pushCalls[0]!.map((o) => o.operation_id)).toEqual([v.operation.operation_id, a.operation.operation_id]);
    expect((await outbox(store)).map((e) => e.status)).toEqual(['pending', 'pending']);
    expect(server.tables.settlements!.size).toBe(0);
    // Antes de vencer el reintento de la venta, el abono tampoco se envía solo.
    clock.t += 1;
    await engine.syncNow();
    expect(server.pushCalls).toHaveLength(1);
    clock.t += 10 * 60_000;
    const r = await engine.syncNow();
    expect(r.state).toBe('ok');
    expect(server.pushCalls[1]!.map((o) => o.operation_id)).toEqual([v.operation.operation_id, a.operation.operation_id]);
    expect((await outbox(store)).every((e) => e.status === 'confirmed')).toBe(true);
  });

  it('el abono no se envía solo mientras la venta espera su reintento', async () => {
    const { store, server, engine, clock, deps } = await setup();
    server.offline = true;
    const v = await createSaleCommand(store, sale(), deps);
    await engine.syncNow(); // venta con backoff
    server.offline = false;
    const a = await createSettlementCommand(store, { document_id: v.record.id, occurred_on: '2026-11-26', amount_clp: 20000, method: 'cash' }, deps);
    expect(a.operation.next_attempt_at).toBeNull();
    clock.t += 10; // la venta aún no vence
    await engine.syncNow();
    expect(server.pushCalls).toHaveLength(1); // solo el intento fallido inicial
    clock.t += 60_000;
    expect((await engine.syncNow()).state).toBe('ok');
    expect(server.pushCalls[1]!.map((o) => o.command)).toEqual(['create_sale', 'create_settlement']);
  });

  it('si la venta queda en revisión, el abono no se envía huérfano', async () => {
    const { store, server, engine, deps } = await setup();
    const v = await createSaleCommand(store, sale(), deps);
    await createSettlementCommand(store, { document_id: v.record.id, occurred_on: '2026-11-26', amount_clp: 20000, method: 'cash' }, deps);
    server.forbiddenCommands.add('create_sale');
    await engine.syncNow();
    const ob = await outbox(store);
    expect(ob.map((e) => e.status)).toEqual(['needs_review', 'needs_review']);
    expect(ob[1]!.last_error?.code).toBe('DEPENDENCY_FAILED');
    expect(server.tables.settlements!.size).toBe(0);
    // No se reintenta indefinidamente.
    await engine.syncNow();
    expect(server.pushCalls).toHaveLength(1);
  });
});

describe('errores HTTP', () => {
  it('401: pausa con auth_required sin perder la cola; reanuda tras iniciar sesión', async () => {
    const { store, server, engine, deps } = await setup();
    await createSaleCommand(store, sale(), deps);
    server.failNextPush({ kind: 'http', status: 401 });
    const r1 = await engine.syncNow();
    expect(r1.state).toBe('auth_required');
    let status = await engine.getStatus();
    expect(status).toMatchObject({ authRequired: true, pendingCount: 1, state: 'auth_required' });
    expect(status.message).toContain('Inicia sesión');
    // Mientras esté pausado no se envía nada.
    await engine.syncNow();
    expect(server.pushCalls).toHaveLength(1);
    await engine.resumeAfterAuth();
    const r2 = await engine.syncNow();
    expect(r2.state).toBe('ok');
    status = await engine.getStatus();
    expect(status).toMatchObject({ authRequired: false, pendingCount: 0 });
    expect(server.effects.create_sale).toBe(1);
  });

  it('403: detiene la operación (Requiere revisión) y no reintenta indefinidamente', async () => {
    const { store, server, engine, clock, deps } = await setup();
    const v = await createSaleCommand(store, sale(), deps);
    server.failNextPush({ kind: 'http', status: 403 });
    const r = await engine.syncNow();
    expect(r.state).toBe('error');
    const [e] = await outbox(store);
    expect(e).toMatchObject({ status: 'needs_review', last_error: { code: 'FORBIDDEN', http_status: 403 } });
    const rec = await store.transaction((tx) => tx.getRecord('financial_documents', v.record.id));
    expect(rec?.sync_status).toBe('needs_review');
    expect(LOCAL_STATUS_LABELS[rec!.sync_status]).toBe('Requiere revisión');
    expect(rec?.review?.message).toContain('permiso');
    clock.t += 24 * 3600_000;
    await engine.syncNow();
    await engine.syncNow();
    expect(server.pushCalls).toHaveLength(1);
    // La entrada original se conserva (payload en outbox, datos locales).
    expect(e!.payload).toMatchObject({ total_clp: 120000 });
    // Un registro que nunca se confirmó en revisión no suma en el resumen.
    const s = await localSummary(store, PERIOD);
    expect(s.sales_clp).toBe(0);
    expect(s.coverage.in_review_count).toBe(1);
  });

  it('429 con Retry-After: espera al menos lo indicado', async () => {
    const { store, server, engine, clock, deps } = await setup();
    await createSaleCommand(store, sale(), deps);
    server.failNextPush({ kind: 'http', status: 429, retryAfterMs: 60_000 });
    const r = await engine.syncNow();
    expect(r.state).toBe('retrying');
    const [e] = await outbox(store);
    expect(e!.next_attempt_at).toBe(clock.t + 60_000);
    expect(e!.last_error?.code).toBe('RATE_LIMITED');
    clock.t += 30_000;
    await engine.syncNow();
    expect(server.pushCalls).toHaveLength(1);
    clock.t += 31_000;
    expect((await engine.syncNow()).state).toBe('ok');
    expect(server.pushCalls).toHaveLength(2);
  });

  it('5xx: reintento con backoff y la cola persiste', async () => {
    const { store, server, engine, clock, deps } = await setup();
    await createSaleCommand(store, sale(), deps);
    server.failNextPush({ kind: 'http', status: 503 });
    expect((await engine.syncNow()).state).toBe('retrying');
    expect((await outbox(store))[0]!.status).toBe('pending');
    clock.t += 5_000;
    expect((await engine.syncNow()).state).toBe('ok');
  });
});

describe('conflictos y descarga', () => {
  let ctx: Ctx;
  let contactId: string;

  beforeEach(async () => {
    ctx = await setup();
    const c = await upsertContactCommand(ctx.store, { name: 'Contacto DEMO' }, ctx.deps);
    contactId = c.record.id;
    await ctx.engine.syncNow();
  });

  it('CA08: edición desde versión antigua → conflicto visible, se preservan ambas propuestas', async () => {
    const { store, server, engine, deps } = ctx;
    const before = await store.transaction((tx) => tx.getRecord('contacts', contactId));
    expect(before).toMatchObject({ sync_status: 'backed_up', server_version: 1 });
    // Otro dispositivo edita en el servidor (v2) mientras este sigue en v1.
    server.serverUpsertContact(contactId, { name: 'Contacto DEMO (web)' });
    const edit = await upsertContactCommand(store, { id: contactId, name: 'Contacto DEMO (teléfono)' }, deps);
    expect(edit.operation.base_version).toBe(1);
    await engine.syncNow();
    const rec = await store.transaction((tx) => tx.getRecord('contacts', contactId));
    expect(rec?.sync_status).toBe('needs_review');
    expect(rec?.review).toMatchObject({ code: 'VERSION_CONFLICT', message: 'Este contacto cambió en otro dispositivo. Revisa ambas versiones.' });
    // Propuesta local intacta; versión del servidor guardada aparte por la descarga.
    expect(rec?.data.name).toBe('Contacto DEMO (teléfono)');
    expect(rec?.server_data?.name).toBe('Contacto DEMO (web)');
    expect(rec?.server_version).toBe(2);
    // Resolver: nueva operación con nuevo ID y base_version actual.
    const retry = await upsertContactCommand(store, { id: contactId, name: 'Contacto DEMO (teléfono)' }, deps);
    expect(retry.operation.base_version).toBe(2);
    expect(retry.operation.operation_id).not.toBe(edit.operation.operation_id);
    await engine.syncNow();
    const done = await store.transaction((tx) => tx.getRecord('contacts', contactId));
    expect(done).toMatchObject({ sync_status: 'backed_up', server_version: 3 });
  });

  it('descartar cambios locales restaura la versión confirmada', async () => {
    const { store, server, engine, deps } = ctx;
    server.serverUpsertContact(contactId, { name: 'Contacto DEMO (web)' });
    await upsertContactCommand(store, { id: contactId, name: 'Local' }, deps);
    await engine.syncNow();
    await discardLocalChanges(store, 'contacts', contactId);
    const rec = await store.transaction((tx) => tx.getRecord('contacts', contactId));
    expect(rec).toMatchObject({ sync_status: 'backed_up', review: null });
    expect(rec?.data.name).toBe('Contacto DEMO (web)');
    expect((await outbox(store)).filter((e) => e.status === 'needs_review')).toHaveLength(0);
  });

  it('la descarga no sobrescribe registros con cambios pendientes (14.4)', async () => {
    const { store, server, engine, deps, clock } = ctx;
    server.offline = true;
    await upsertContactCommand(store, { id: contactId, name: 'Pendiente local' }, deps);
    await engine.syncNow();
    server.offline = false;
    server.serverUpsertContact(contactId, { name: 'Desde la web' });
    // Push falla (red) por el reintento aún no vencido; pull sí corre.
    clock.t += 100; // antes de next_attempt_at → la op no se envía, pero se descarga
    await engine.syncNow();
    const rec = await store.transaction((tx) => tx.getRecord('contacts', contactId));
    expect(rec?.data.name).toBe('Pendiente local');
    expect(rec?.server_data?.name).toBe('Desde la web');
    expect(rec?.pending_operation_ids).toHaveLength(1);
  });

  it('CA25: cursor vencido con operaciones pendientes → bootstrap conserva cola y no resucita borrados', async () => {
    const { store, server, engine, deps, clock } = ctx;
    // Venta offline (pendiente con backoff).
    server.offline = true;
    const v = await createSaleCommand(store, sale(), deps);
    await engine.syncNow();
    server.offline = false;
    // Mientras tanto, el contacto se borró en el servidor y el feed venció.
    server.serverDelete('contacts', contactId);
    server.expireCursors();
    clock.t += 100; // la venta aún no vence su reintento: queda en cola durante el bootstrap
    const r = await engine.syncNow();
    expect(r.resynced).toBe(true);
    expect(server.bootstrapCalls).toBe(2); // inicial + resync
    const ob = await outbox(store);
    const saleEntry = ob.find((e) => e.operation_id === v.operation.operation_id);
    expect(saleEntry?.status).toBe('pending');
    const saleRec = await store.transaction((tx) => tx.getRecord('financial_documents', v.record.id));
    expect(saleRec?.sync_status).toBe('pending');
    expect(await store.transaction((tx) => tx.getRecord('contacts', contactId))).toBeNull();
    // Luego se envía normalmente.
    clock.t += 60_000;
    expect((await engine.syncNow()).state).toBe('ok');
    expect(server.effects.create_sale).toBe(1);
  });

  it('applyBootstrap marca server_deleted en registros pendientes que el servidor ya no tiene', async () => {
    const { store, deps } = ctx;
    await upsertContactCommand(store, { id: contactId, name: 'Editado offline' }, deps);
    await store.transaction((tx) => applyBootstrap(tx, { snapshot: { contacts: [] }, cursor: '999' }));
    const rec = await store.transaction((tx) => tx.getRecord('contacts', contactId));
    expect(rec?.server_deleted).toBe(true);
    expect(rec?.data.name).toBe('Editado offline');
    expect((await store.transaction((tx) => tx.getMeta())).cursor).toBe('999');
  });
});

describe('selectores sin doble conteo', () => {
  it('CA05 + CA07 + CA09 locales, antes y después de sincronizar', async () => {
    const { store, engine, deps } = await setup();
    const v = await createSaleCommand(store, sale(), deps);
    await createSettlementCommand(store, { document_id: v.record.id, occurred_on: '2026-11-26', amount_clp: 50000, method: 'cash' }, deps);
    await createSettlementCommand(store, { document_id: v.record.id, occurred_on: '2026-11-26', amount_clp: 20000, method: 'cash' }, deps);
    const g = await createExpenseCommand(store, { occurred_on: '2026-11-26', category: 'fertilizantes', amount_clp: 35000, concept: 'Guano DEMO' }, deps);
    await createSettlementCommand(store, { document_id: g.record.id, occurred_on: '2026-11-26', amount_clp: 10000, method: 'cash' }, deps);
    const expected = { sales_clp: 120000, receipts_clp: 70000, receivable_clp: 50000, expenses_clp: 35000, payments_clp: 10000, payable_clp: 25000 };
    expect(await localSummary(store, PERIOD)).toMatchObject(expected);
    expect((await engine.syncNow()).state).toBe('ok');
    const after = await localSummary(store, PERIOD);
    expect(after).toMatchObject(expected);
    expect(after.coverage.unsynced_count).toBe(0);
  });

  it('abono que excede el saldo conocido se rechaza localmente', async () => {
    const { store, deps } = await setup();
    const v = await createSaleCommand(store, sale(), deps);
    await expect(createSettlementCommand(store, { document_id: v.record.id, occurred_on: '2026-11-26', amount_clp: 130000, method: 'cash' }, deps)).rejects.toMatchObject({
      code: 'AMOUNT_EXCEEDS_BALANCE',
    });
  });

  it('CA09 local: reversa sin duplicar efecto; exige revertir abonos primero', async () => {
    const { store, server, engine, deps } = await setup();
    const v = await createSaleCommand(store, sale(), deps);
    await engine.syncNow();
    const r = await reverseDocumentCommand(store, { document_id: v.record.id, reason: 'Error de cantidad (DEMO)' }, deps);
    expect(r.operation).toMatchObject({ command: 'reverse_document', entity_id: r.record.id, payload: { document_id: v.record.id } });
    expect((await localSummary(store, PERIOD)).sales_clp).toBe(0);
    await engine.syncNow();
    expect((await localSummary(store, PERIOD)).sales_clp).toBe(0);
    expect(server.tables.financial_documents!.get(v.record.id)?.status).toBe('reversed');
    const docs = await store.transaction((tx) => tx.listRecords('financial_documents'));
    expect(docs).toHaveLength(2); // original y reversa trazables

    const v2 = await createSaleCommand(store, sale(), deps);
    await createSettlementCommand(store, { document_id: v2.record.id, occurred_on: '2026-11-26', amount_clp: 1000, method: 'cash' }, deps);
    await expect(reverseDocumentCommand(store, { document_id: v2.record.id, reason: 'x' }, deps)).rejects.toMatchObject({ code: 'SETTLEMENTS_PENDING' });
  });

  it('cosecha local se envía y respalda', async () => {
    const { store, server, engine, deps } = await setup();
    const h = await recordHarvestCommand(store, { product_id: TOMATE, quantity: '500', unit: 'kg', occurred_on: '2026-11-25' }, deps);
    await engine.syncNow();
    expect(server.tables.harvest_lots!.has(h.record.id)).toBe(true);
    const rec = await store.transaction((tx) => tx.getRecord('harvest_lots', h.record.id));
    expect(rec?.sync_status).toBe('backed_up');
  });
});

describe('motor', () => {
  it('llamadas concurrentes a syncNow comparten ejecución', async () => {
    const { store, server, engine, deps } = await setup();
    await createSaleCommand(store, sale(), deps);
    const [a, b] = await Promise.all([engine.syncNow(), engine.syncNow()]);
    expect(a).toBe(b);
    expect(server.pushCalls).toHaveLength(1);
  });

  it('no permite cambiar de organización con pendientes', async () => {
    const { store, deps } = await setup();
    await createSaleCommand(store, sale(), deps);
    await expect(configureSyncContext(store, { organizationId: '00000000-0000-4000-8000-0000000000bb' })).rejects.toMatchObject({ code: 'ORG_CHANGE_WITH_PENDING' });
  });

  it('getStatus informa último sync OK', async () => {
    const { store, engine, deps } = await setup();
    await createSaleCommand(store, sale(), deps);
    await engine.syncNow();
    const s = await engine.getStatus();
    expect(s).toMatchObject({ pendingCount: 0, needsReviewCount: 0, message: 'Todo respaldado.' });
    expect(s.lastSyncOkAt).toBe('2026-11-26T12:00:00.000Z');
  });
});
