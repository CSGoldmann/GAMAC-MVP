/**
 * Revisión adversarial — exactitud de negocio del dominio TS (9.3, 9.4, 14.5, CA06, CA18).
 * Datos ficticios (DEMO).
 */
import { describe, expect, it } from 'vitest';
import {
  MemoryStore,
  SyncEngine,
  calculateTargetPrice,
  configureSyncContext,
  createSaleCommand,
  createSettlementCommand,
  discardLocalChanges,
  parseCLPInput,
  reverseDocumentCommand,
  reverseSettlementCommand,
  type Operation,
  type PushResult,
  type Transport,
} from '../src/index';

const ORG = '00000000-0000-4000-8000-0000000000aa';
const DEVICE = '00000000-0000-4000-8000-0000000000dd';
const TOMATE = '00000000-0000-4000-8000-000000000101';

describe('CA18 con entrada es-CL (punto como separador de miles)', () => {
  it('«300.000» pesos de costo y 600 kg dan $500/kg, recargo 20 % → $600, margen 20 % → $625', () => {
    // La misma cadena es $300.000 para parseCLPInput (entrada de montos de la app).
    const parsed = parseCLPInput('300.000');
    expect(parsed).toMatchObject({ ok: true, value: 300000 });
    const markup = calculateTargetPrice({ totalCostsClp: '300.000', estimatedQuantity: '600', mode: 'markup', ratePercent: '20' });
    const margin = calculateTargetPrice({ totalCostsClp: '300.000', estimatedQuantity: '600', mode: 'margin', ratePercent: '20' });
    expect(markup.ok && { cost: markup.costPerUnitClp, price: markup.targetPrice }).toEqual({ cost: 500, price: 600 });
    expect(margin.ok && { cost: margin.costPerUnitClp, price: margin.targetPrice }).toEqual({ cost: 500, price: 625 });
  });
});

/**
 * Transporte mínimo que imita lo que hace el SQL real ante CA06: el abono del teléfono excede el
 * saldo porque otro dispositivo ya cobró; el servidor lo GUARDA con status 'in_review' y responde
 * `conflict` SETTLEMENT_EXCEEDS_BALANCE. El pull posterior entrega la fila in_review.
 */
class Ca06Transport implements Transport {
  sent: Operation[] = [];
  private changes: any[] = [];
  async push(_org: string, _dev: string, ops: Operation[]) {
    const results: PushResult[] = [];
    for (const o of ops) {
      this.sent.push(o);
      if (o.command === 'create_sale') {
        results.push({ operation_id: o.operation_id, status: 'accepted', entity_id: o.entity_id, server_version: 1 });
        this.changes.push({ entity: 'financial_documents', entity_id: o.entity_id, op: 'upsert',
          data: { id: o.entity_id, kind: 'sale', status: 'confirmed', document_role: 'normal', occurred_on: '2026-11-20',
            total_clp: 120000, version: 1 } });
      } else if (o.command === 'create_settlement') {
        results.push({ operation_id: o.operation_id, status: 'conflict', code: 'SETTLEMENT_EXCEEDS_BALANCE',
          message: 'Quedó en revisión y no se suma a los saldos.', entity_id: o.entity_id, server_version: 1, retryable: false });
        const p = o.payload as any;
        this.changes.push({ entity: 'settlements', entity_id: o.entity_id, op: 'upsert',
          data: { id: o.entity_id, document_id: p.document_id, kind: 'receipt', occurred_on: p.occurred_on, amount_clp: p.amount_clp,
            status: 'in_review', settlement_role: 'normal', reverses_id: null, version: 1 } });
      } else {
        results.push({ operation_id: o.operation_id, status: 'accepted', entity_id: o.entity_id, server_version: 1 });
      }
    }
    return { results };
  }
  async pull() {
    const changes = this.changes;
    this.changes = [];
    return { changes, cursor: `c${Date.now()}`, has_more: false };
  }
  async bootstrap() {
    return { snapshot: {}, cursor: 'c0' };
  }
}

async function ca06Setup() {
  const store = new MemoryStore();
  const transport = new Ca06Transport();
  await configureSyncContext(store, { organizationId: ORG, deviceId: DEVICE });
  const engine = new SyncEngine({ store, transport, random: () => 0 });
  const sale = await createSaleCommand(store, { occurred_on: '2026-11-20', lines: [{ product_id: TOMATE, quantity: '200', unit: 'kg', unit_price_clp: '600' }] });
  const settle = await createSettlementCommand(store, { document_id: sale.record.id, occurred_on: '2026-11-21', amount_clp: 100000, method: 'cash' });
  await engine.syncNow();
  return { store, transport, engine, sale, settle };
}

describe('CA06 / 9.3 — el abono en revisión debe poder corregirse desde el teléfono', () => {
  it('revertir el abono en revisión (sin descartar) llega al servidor y no queda DEPENDENCY_FAILED', async () => {
    const { store, transport, engine, settle } = await ca06Setup();
    const rec = await store.transaction((tx) => tx.getRecord('settlements', settle.record.id));
    expect(rec?.sync_status).toBe('needs_review');
    expect((rec?.server_data as any)?.status).toBe('in_review'); // el servidor sí tiene la fila

    const rev = await reverseSettlementCommand(store, { settlement_id: settle.record.id, reason: 'DEMO cobro duplicado' });
    await engine.syncNow();
    const entry = await store.transaction((tx) => tx.getOutboxEntry(rev.operation.operation_id));
    expect({
      sentToServer: transport.sent.some((o) => o.operation_id === rev.operation.operation_id),
      status: entry?.status,
      code: entry?.last_error?.code ?? null,
    }).toEqual({ sentToServer: true, status: 'confirmed', code: null });
  });

  it('tras descartar la propuesta local, revertir el abono in_review del servidor está permitido', async () => {
    const { store, settle } = await ca06Setup();
    await discardLocalChanges(store, 'settlements', settle.record.id);
    const rec = await store.transaction((tx) => tx.getRecord('settlements', settle.record.id));
    expect((rec?.data as any).status).toBe('in_review');
    await expect(
      reverseSettlementCommand(store, { settlement_id: settle.record.id, reason: 'DEMO cobro duplicado' }),
    ).resolves.toMatchObject({ message: 'Guardado en este teléfono' });
  });

  it('con un abono in_review confirmado por el servidor, la reversa del documento se rechaza localmente como en el SQL (SETTLEMENTS_PENDING)', async () => {
    const { store, sale, settle } = await ca06Setup();
    await discardLocalChanges(store, 'settlements', settle.record.id);
    await expect(
      reverseDocumentCommand(store, { document_id: sale.record.id, reason: 'DEMO corrección' }),
    ).rejects.toMatchObject({ code: 'SETTLEMENTS_PENDING' });
  });
});

describe('CA18/CA19 — números ambiguos en la calculadora', () => {
  it('«$300.000» y «300 mil» son trescientos mil pesos; «1.234.567,5» usa coma decimal', () => {
    for (const costs of ['$300.000', '300 mil', '300000', 300000]) {
      const r = calculateTargetPrice({ totalCostsClp: costs as any, estimatedQuantity: '600', mode: 'markup', ratePercent: '20' });
      expect(r.ok && r.targetPrice, String(costs)).toBe(600);
    }
    const dec = calculateTargetPrice({ totalCostsClp: '1.200,5', estimatedQuantity: '1', mode: 'markup', ratePercent: '0' });
    expect(dec.ok && dec.rawTargetPrice).toBe('1200.5000');
  });

  it('una cantidad «1.200» es ambigua (miles o decimal) y no se adivina', () => {
    const r = calculateTargetPrice({ totalCostsClp: '300.000', estimatedQuantity: '1.200', mode: 'markup', ratePercent: '20' });
    expect(r).toMatchObject({ ok: false, code: 'AMBIGUOUS_NUMBER', field: 'estimatedQuantity' });
    const comma = calculateTargetPrice({ totalCostsClp: '300.000', estimatedQuantity: '1,2', mode: 'markup', ratePercent: '20' });
    expect(comma.ok && comma.sellableQuantity).toBe('1.2000');
    const plain = calculateTargetPrice({ totalCostsClp: '300.000', estimatedQuantity: '1200', mode: 'markup', ratePercent: '20' });
    expect(plain.ok && plain.targetPrice).toBe(300);
  });
});

describe('contrato de dependencias con el SQL (SYNC-E2E-01, BIZ-04)', () => {
  it('tras corregir un abono en revisión, la operación en conflicto queda descartada y no hay revisiones pendientes', async () => {
    const { store, engine, settle } = await ca06Setup();
    expect((await engine.getStatus()).needsReviewCount).toBe(1);
    await reverseSettlementCommand(store, { settlement_id: settle.record.id, reason: 'DEMO duplicado' });
    const old = await store.transaction((tx) => tx.getOutboxEntry(settle.operation.operation_id));
    expect(old?.status).toBe('discarded');
    await engine.syncNow();
    const st = await engine.getStatus();
    expect({ pending: st.pendingCount, review: st.needsReviewCount }).toEqual({ pending: 0, review: 0 });
  });

  it('un alta RECHAZADA sigue bloqueando a sus dependientes (DEPENDENCY_FAILED local, sin enviar)', async () => {
    const store = new MemoryStore();
    const sent: Operation[] = [];
    const transport: Transport = {
      async push(_o, _d, ops) {
        sent.push(...ops);
        return {
          results: ops.map((o) =>
            o.command === 'create_sale'
              ? { operation_id: o.operation_id, status: 'rejected', code: 'VALIDATION_ERROR', message: 'DEMO', retryable: false }
              : { operation_id: o.operation_id, status: 'accepted', entity_id: o.entity_id, server_version: 1 },
          ) as PushResult[],
        };
      },
      async pull() {
        return { changes: [], cursor: 'c1', has_more: false };
      },
      async bootstrap() {
        return { snapshot: {}, cursor: 'c0' };
      },
    };
    await configureSyncContext(store, { organizationId: ORG, deviceId: DEVICE });
    const engine = new SyncEngine({ store, transport, random: () => 0 });
    const sale = await createSaleCommand(store, { occurred_on: '2026-11-20', lines: [{ product_id: TOMATE, quantity: '1', unit: 'kg', unit_price_clp: '600' }] });
    await engine.syncNow();
    const settle = await createSettlementCommand(store, { document_id: sale.record.id, occurred_on: '2026-11-21', amount_clp: 100, method: 'cash' });
    expect(settle.operation.depends_on).toEqual([sale.operation.operation_id]);
    await engine.syncNow();
    const entry = await store.transaction((tx) => tx.getOutboxEntry(settle.operation.operation_id));
    expect({ status: entry?.status, code: entry?.last_error?.code, sent: sent.some((o) => o.operation_id === settle.operation.operation_id) })
      .toEqual({ status: 'needs_review', code: 'DEPENDENCY_FAILED', sent: false });
  });

  it('client_recorded_at viaja en el payload (venta, gasto y abono) y source se valida', async () => {
    const store = new MemoryStore();
    await configureSyncContext(store, { organizationId: ORG, deviceId: DEVICE });
    const now = () => new Date('2026-11-20T15:00:00.000Z');
    const sale = await createSaleCommand(store, { occurred_on: '2026-11-20', lines: [{ product_id: TOMATE, quantity: '1', unit: 'kg', unit_price_clp: '600' }] }, { now });
    expect(sale.operation.payload.client_recorded_at).toBe('2026-11-20T15:00:00.000Z');
    const s = await createSettlementCommand(store, { document_id: sale.record.id, occurred_on: '2026-11-20', amount_clp: 600, method: 'cash' }, { now });
    expect(s.operation.payload.client_recorded_at).toBe('2026-11-20T15:00:00.000Z');
    await expect(
      createSaleCommand(store, { occurred_on: '2026-11-20', source: 'order' as any, lines: [{ product_id: TOMATE, quantity: '1', unit: 'kg', unit_price_clp: '600' }] }),
    ).rejects.toMatchObject({ code: 'INVALID_FIELD', field: 'source' });
  });
});
