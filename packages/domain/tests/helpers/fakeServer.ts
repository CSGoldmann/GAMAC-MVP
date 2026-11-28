/**
 * Servidor falso en memoria que imita sync_push / sync_pull / sync_bootstrap (D04, D05):
 * deduplicación por (organization_id, operation_id) + hash del payload, recálculo de totales,
 * dependencias, conflictos de versión, feed con cursor y retención (resync_required).
 * Solo para pruebas. Todos los datos son ficticios (DEMO).
 */

import { lineTotalClp } from '../../src/money';
import {
  TransportError,
  type BootstrapResponse,
  type Change,
  type Operation,
  type PullResponse,
  type PushResponse,
  type PushResult,
  type Transport,
  type TransportErrorInit,
} from '../../src/sync/index';

type Row = Record<string, unknown> & { id: string; version: number };

export interface PushFailure extends TransportErrorInit {
  /** Si es true, el servidor PROCESA el lote y luego se pierde la respuesta. */
  afterProcessing?: boolean;
}

export class FakeServer implements Transport {
  readonly tables: Record<string, Map<string, Row>> = {
    contacts: new Map(),
    financial_documents: new Map(),
    settlements: new Map(),
    harvest_lots: new Map(),
  };
  private processed = new Map<string, { hash: string; result: PushResult }>();
  private log: Array<{ seq: number; entity: string; entity_id: string; op: 'upsert' | 'delete' }> = [];
  private seq = 0;
  private minCursor = 0;
  private failures: PushFailure[] = [];
  readonly dependencyPendingOnce = new Set<string>();
  readonly forbiddenCommands = new Set<string>();
  /** Efectos financieros aplicados por comando (para verificar «un solo efecto»). */
  readonly effects: Record<string, number> = {};
  readonly pushCalls: Operation[][] = [];
  pullCalls = 0;
  bootstrapCalls = 0;
  offline = false;

  constructor(readonly organizationId = '00000000-0000-4000-8000-0000000000aa') {}

  failNextPush(...f: PushFailure[]): void {
    this.failures.push(...f);
  }

  /** Simula retención vencida: cursores anteriores al actual requieren resync. */
  expireCursors(): void {
    this.minCursor = this.seq;
  }

  private emit(entity: string, entity_id: string, op: 'upsert' | 'delete' = 'upsert'): void {
    this.log.push({ seq: ++this.seq, entity, entity_id, op });
  }

  private bump(name: string): void {
    this.effects[name] = (this.effects[name] ?? 0) + 1;
  }

  /** Edición hecha desde otro dispositivo / la web. */
  serverUpsertContact(id: string, fields: Record<string, unknown>): Row {
    const t = this.tables.contacts!;
    const prev = t.get(id);
    const row: Row = { ...(prev ?? { organization_id: this.organizationId }), ...fields, id, version: (prev?.version ?? 0) + 1 };
    t.set(id, row);
    this.emit('contacts', id);
    return row;
  }

  serverDelete(entity: string, id: string): void {
    this.tables[entity]!.delete(id);
    this.emit(entity, id, 'delete');
  }

  async push(organizationId: string, _deviceId: string, operations: Operation[]): Promise<PushResponse> {
    this.pushCalls.push(operations);
    if (this.offline) throw new TransportError({ kind: 'network' });
    const failure = this.failures.shift();
    if (failure && !failure.afterProcessing) throw new TransportError(failure);
    if (organizationId !== this.organizationId) throw new TransportError({ kind: 'http', status: 403 });
    if (operations.length > 100) throw new TransportError({ kind: 'http', status: 413 });
    const results = operations.map((op) => this.process(op));
    if (failure?.afterProcessing) throw new TransportError(failure);
    return { results, server_time: '2026-11-26T18:00:00Z' };
  }

  private process(op: Operation): PushResult {
    const hash = op.command + JSON.stringify(op.payload);
    const prev = this.processed.get(op.operation_id);
    if (prev) {
      if (prev.hash === hash) return { ...prev.result, status: 'duplicate' };
      return { operation_id: op.operation_id, status: 'rejected', code: 'IDEMPOTENCY_KEY_REUSED', message: 'Este identificador ya se usó con otro contenido.', retryable: false };
    }
    if (this.forbiddenCommands.has(op.command)) {
      return { operation_id: op.operation_id, status: 'rejected', code: 'FORBIDDEN', message: 'No tienes permiso para esta operación.', retryable: false };
    }
    if (this.dependencyPendingOnce.delete(op.operation_id)) {
      return { operation_id: op.operation_id, status: 'dependency_pending', code: 'DEPENDENCY_PENDING', message: 'Falta la operación anterior.', retryable: true };
    }
    const result = this.apply(op);
    if (result.status === 'accepted' || result.status === 'rejected') {
      this.processed.set(op.operation_id, { hash, result });
    }
    return result;
  }

  private apply(op: Operation): PushResult {
    const p = op.payload as Record<string, any>;
    const ok = (version: number): PushResult => ({ operation_id: op.operation_id, status: 'accepted', entity_id: op.entity_id, server_version: version });
    switch (op.command) {
      case 'create_sale':
      case 'create_expense': {
        if (p.contact_id && !this.tables.contacts!.has(p.contact_id)) {
          return op.depends_on.length
            ? { operation_id: op.operation_id, status: 'dependency_pending', code: 'DEPENDENCY_PENDING', retryable: true }
            : { operation_id: op.operation_id, status: 'rejected', code: 'CONTACT_NOT_FOUND', message: 'Contacto inexistente.', retryable: false };
        }
        // El servidor recalcula totales (no confía en el cliente).
        const total = (p.lines as any[]).reduce((acc, l) => acc + lineTotalClp(l.quantity, l.unit_price_clp), 0n);
        const row: Row = {
          id: op.entity_id,
          organization_id: this.organizationId,
          kind: op.command === 'create_sale' ? 'sale' : 'expense',
          occurred_on: p.occurred_on,
          due_on: p.due_on ?? null,
          contact_id: p.contact_id ?? null,
          total_clp: Number(total),
          status: 'confirmed',
          document_role: 'normal',
          reverses_id: null,
          category: p.category ?? null,
          version: 1,
        };
        this.tables.financial_documents!.set(row.id, row);
        this.bump(op.command);
        this.emit('financial_documents', row.id);
        return ok(1);
      }
      case 'create_settlement': {
        const doc = this.tables.financial_documents!.get(p.document_id);
        if (!doc) {
          return op.depends_on.length
            ? { operation_id: op.operation_id, status: 'dependency_pending', code: 'DEPENDENCY_PENDING', retryable: true }
            : { operation_id: op.operation_id, status: 'rejected', code: 'DOCUMENT_NOT_FOUND', message: 'Documento inexistente.', retryable: false };
        }
        const row: Row = {
          id: op.entity_id,
          organization_id: this.organizationId,
          document_id: p.document_id,
          kind: p.kind,
          occurred_on: p.occurred_on,
          amount_clp: p.amount_clp,
          method: p.method,
          status: 'applied',
          reverses_id: null,
          version: 1,
        };
        this.tables.settlements!.set(row.id, row);
        this.bump(op.command);
        this.emit('settlements', row.id);
        return ok(1);
      }
      case 'reverse_document': {
        const original = this.tables.financial_documents!.get(p.document_id);
        if (!original) return { operation_id: op.operation_id, status: 'rejected', code: 'DOCUMENT_NOT_FOUND', retryable: false };
        original.status = 'reversed';
        original.version += 1;
        const reversal: Row = { ...original, id: op.entity_id, status: 'confirmed', document_role: 'reversal', reverses_id: original.id, version: 1 };
        this.tables.financial_documents!.set(reversal.id, reversal);
        this.bump(op.command);
        this.emit('financial_documents', original.id);
        this.emit('financial_documents', reversal.id);
        return ok(1);
      }
      case 'upsert_contact': {
        const t = this.tables.contacts!;
        const existing = t.get(op.entity_id);
        const current = existing?.version ?? 0;
        if (op.base_version !== current) {
          return {
            operation_id: op.operation_id,
            status: 'conflict',
            code: 'VERSION_CONFLICT',
            message: 'Este contacto cambió en otro dispositivo. Revisa ambas versiones.',
            base_version: op.base_version,
            server_version: current,
            retryable: false,
          };
        }
        const row = this.serverUpsertContact(op.entity_id, { name: p.name, phone: p.phone ?? null, notes: p.notes ?? null });
        return ok(row.version);
      }
      case 'record_harvest': {
        const row: Row = { id: op.entity_id, organization_id: this.organizationId, product_id: p.product_id, quantity: p.quantity, unit_code: p.unit, harvested_on: p.occurred_on, version: 1 };
        this.tables.harvest_lots!.set(row.id, row);
        this.emit('harvest_lots', row.id);
        return ok(1);
      }
      default:
        return { operation_id: op.operation_id, status: 'rejected', code: 'UNKNOWN_COMMAND', message: 'Comando desconocido.', retryable: false };
    }
  }

  async pull(organizationId: string, cursor: string | null, limit: number): Promise<PullResponse> {
    this.pullCalls++;
    if (this.offline) throw new TransportError({ kind: 'network' });
    if (organizationId !== this.organizationId) throw new TransportError({ kind: 'http', status: 403 });
    const from = cursor ? Number(cursor) : 0;
    if (from < this.minCursor) return { resync_required: true };
    const entries = this.log.filter((e) => e.seq > from).slice(0, limit);
    const changes: Change[] = entries.map((e) => {
      const row = this.tables[e.entity]?.get(e.entity_id);
      return row && e.op === 'upsert'
        ? { entity: e.entity, entity_id: e.entity_id, op: 'upsert', data: { ...row } }
        : { entity: e.entity, entity_id: e.entity_id, op: 'delete' };
    });
    const last = entries.length ? entries[entries.length - 1]!.seq : from;
    return { changes, cursor: String(last), has_more: this.log.some((e) => e.seq > last) };
  }

  async bootstrap(organizationId: string): Promise<BootstrapResponse> {
    this.bootstrapCalls++;
    if (this.offline) throw new TransportError({ kind: 'network' });
    if (organizationId !== this.organizationId) throw new TransportError({ kind: 'http', status: 403 });
    const snapshot: Record<string, Array<Record<string, unknown>>> = {};
    for (const [name, t] of Object.entries(this.tables)) snapshot[name] = [...t.values()].map((r) => ({ ...r }));
    return { snapshot, cursor: String(this.seq) };
  }
}
