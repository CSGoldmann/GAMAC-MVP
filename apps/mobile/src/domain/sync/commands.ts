// GENERADO — no editar; fuente: packages/domain
/**
 * Constructores de comandos locales (spec 14.2, 15.3).
 *
 * Cada constructor, en UNA transacción del LocalStore:
 *   1. valida campos y reglas locales;
 *   2. crea/actualiza la proyección local con ID persistente;
 *   3. agrega la operación al outbox (operation_id, entity_id, base_version, schema_version,
 *      depends_on, payload).
 * Solo si la transacción confirma se devuelve `message: 'Guardado en este teléfono'`.
 * Si falla el almacenamiento, la promesa rechaza y no queda nada a medias (CA10).
 */

import { isExpenseCategory, type ExpenseCategory } from '../assist';
import { effectiveSettlements, isIsoDate, type FinanceSettlement } from '../finance';
import { clpToNumber, lineTotalClp, normalizeDecimal, parseDecimal, toClpBigint } from '../money';
import { isUnitCode, validateQuantityForUnit } from '../units';
import type { LocalTx, LocalStore } from './store';
import {
  SCHEMA_VERSION,
  type CommandName,
  type EntityName,
  type LocalRecord,
  type OutboxEntry,
  type SyncMeta,
} from './types';

export const SAVED_LOCAL_MESSAGE = 'Guardado en este teléfono' as const;

export interface CommandDeps {
  /** Generador de UUID v4 (por defecto crypto.randomUUID). */
  uuid?: () => string;
  /** Reloj (por defecto new Date()). */
  now?: () => Date;
}

export class CommandValidationError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = 'CommandValidationError';
  }
}

export interface CommandResult<T extends Record<string, unknown> = Record<string, unknown>> {
  record: LocalRecord<T>;
  operation: OutboxEntry;
  message: typeof SAVED_LOCAL_MESSAGE;
}

interface CryptoLike {
  randomUUID?: () => string;
  getRandomValues?: (arr: Uint8Array) => Uint8Array;
}

/** UUID v4 con crypto.randomUUID o crypto.getRandomValues. Sin fuente segura: error (inyecta uno). */
export function defaultUuid(): string {
  const c = (globalThis as { crypto?: CryptoLike }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  if (c?.getRandomValues) {
    const b = c.getRandomValues(new Uint8Array(16));
    b[6] = (b[6]! & 0x0f) | 0x40;
    b[8] = (b[8]! & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  throw new Error('No hay generador seguro de UUID disponible; inyecta `uuid` (p. ej., expo-crypto).');
}

/** Forma canónica 8-4-4-4-12 (se aceptan IDs de catálogo no v4 generados por el servidor). */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveDeps(deps?: CommandDeps): Required<CommandDeps> {
  return { uuid: deps?.uuid ?? defaultUuid, now: deps?.now ?? (() => new Date()) };
}

/** Vincula el dispositivo a una organización. No permite cambiar de organización con pendientes (14.8). */
export async function configureSyncContext(
  store: LocalStore,
  ctx: { organizationId: string; deviceId?: string },
  deps?: CommandDeps,
): Promise<SyncMeta> {
  const { uuid } = resolveDeps(deps);
  return store.transaction(async (tx) => {
    const meta = await tx.getMeta();
    if (meta.organizationId && meta.organizationId !== ctx.organizationId) {
      const pending = (await tx.listOutbox()).filter((e) => e.status === 'pending' || e.status === 'needs_review');
      if (pending.length > 0) {
        throw new CommandValidationError(
          'ORG_CHANGE_WITH_PENDING',
          'Hay registros sin respaldar de otra organización en este teléfono. Sincronízalos antes de cambiar de organización.',
        );
      }
    }
    return tx.setMeta({
      organizationId: ctx.organizationId,
      deviceId: ctx.deviceId ?? meta.deviceId ?? uuid(),
      ...(meta.organizationId && meta.organizationId !== ctx.organizationId ? { cursor: null } : {}),
    });
  });
}

async function requireContext(tx: LocalTx): Promise<SyncMeta & { organizationId: string; deviceId: string }> {
  const meta = await tx.getMeta();
  if (!meta.organizationId || !meta.deviceId) {
    throw new CommandValidationError('NOT_CONFIGURED', 'Este teléfono aún no está vinculado a una organización. Inicia sesión con conexión una vez.');
  }
  return meta as SyncMeta & { organizationId: string; deviceId: string };
}

interface EnqueueArgs {
  command: CommandName;
  entity: EntityName;
  entityId: string;
  baseVersion: number;
  dependsOn: string[];
  payload: Record<string, unknown>;
  /** Registros adicionales afectados (además de entity/entityId). */
  alsoAffects?: Array<{ entity: EntityName; id: string }>;
}

async function enqueue(tx: LocalTx, args: EnqueueArgs, d: Required<CommandDeps>): Promise<OutboxEntry> {
  const meta = await tx.getMeta();
  const entry: OutboxEntry = {
    operation_id: d.uuid(),
    schema_version: SCHEMA_VERSION,
    command: args.command,
    entity_id: args.entityId,
    base_version: args.baseVersion,
    depends_on: [...new Set(args.dependsOn)],
    payload: args.payload,
    seq: meta.nextSeq,
    entity: args.entity,
    affects: [{ entity: args.entity, id: args.entityId }, ...(args.alsoAffects ?? [])],
    status: 'pending',
    attempts: 0,
    next_attempt_at: null,
    last_error: null,
    result: null,
    created_at: d.now().toISOString(),
    confirmed_at: null,
  };
  await tx.setMeta({ nextSeq: meta.nextSeq + 1 });
  await tx.putOutboxEntry(entry);
  return entry;
}

/** ¿El registro existe en el servidor? (confirmado alguna vez, o un conflicto informó su versión). */
export function existsOnServer(rec: Pick<LocalRecord, 'server_version' | 'review'>): boolean {
  return rec.server_version !== null || (rec.review?.server_version ?? null) !== null;
}

/**
 * Operaciones de las que debe depender un comando nuevo sobre un registro (depends_on).
 *
 * - Las pendientes de envío, siempre.
 * - La operación en revisión SOLO si el registro nunca llegó al servidor (p. ej., un alta rechazada):
 *   así el motor marca la dependiente como DEPENDENCY_FAILED en vez de enviar una referencia
 *   inexistente. Si el registro sí existe en el servidor (edición en conflicto, abono guardado
 *   en revisión), no se declara: esa operación no se aceptará nunca y bloquearía para siempre la
 *   corrección (CA06, CA08).
 */
async function unconfirmedOps(tx: LocalTx, entity: EntityName, id: string | null | undefined): Promise<string[]> {
  if (!id) return [];
  const rec = await tx.getRecord(entity, id);
  if (!rec) return [];
  const ids = [...rec.pending_operation_ids];
  if (rec.review?.operation_id && !existsOnServer(rec)) ids.push(rec.review.operation_id);
  return ids;
}

/** Escribe la proyección local de un registro afectado por una operación. */
async function writeLocal<T extends Record<string, unknown>>(
  tx: LocalTx,
  entity: EntityName,
  id: string,
  data: T,
  operationId: string,
  now: Date,
): Promise<LocalRecord<T>> {
  const existing = await tx.getRecord<T>(entity, id);
  const hadPending = existing ? existing.pending_operation_ids.length > 0 || Boolean(existing.review) : false;
  // Un comando nuevo sobre un registro en revisión es la corrección del usuario (14.5): la operación
  // en revisión queda descartada (se conserva en el outbox como copia de la entrada original).
  if (existing?.review?.operation_id && existing.review.operation_id !== operationId) {
    const prev = await tx.getOutboxEntry(existing.review.operation_id);
    if (prev && prev.status === 'needs_review') await tx.putOutboxEntry({ ...prev, status: 'discarded', next_attempt_at: null });
  }
  const record: LocalRecord<T> = {
    entity,
    id,
    data,
    sync_status: 'saved_local',
    server_version: existing?.server_version ?? null,
    // Conservar la última proyección confirmada para poder descartar o comparar (14.5).
    server_data: existing ? (hadPending ? existing.server_data ?? null : existing.server_version !== null ? existing.data : null) : null,
    server_deleted: existing?.server_deleted ?? false,
    pending_operation_ids: [...(existing?.pending_operation_ids ?? []), operationId],
    review: null,
    updated_at_local: now.toISOString(),
  };
  await tx.putRecord(record as unknown as LocalRecord);
  return record;
}

function requireDate(value: unknown, field: string, label: string): string {
  if (!isIsoDate(value)) throw new CommandValidationError('INVALID_DATE', `${label}: usa una fecha válida (AAAA-MM-DD).`, field);
  return value;
}

function optionalText(value: unknown, field: string, max = 500): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new CommandValidationError('INVALID_FIELD', 'Texto inválido.', field);
  const t = value.trim();
  if (t.length > max) throw new CommandValidationError('TOO_LONG', `Máximo ${max} caracteres.`, field);
  return t || null;
}

function requireId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw new CommandValidationError('INVALID_ID', 'Identificador inválido.', field);
  return value;
}

export type TaxTreatment = 'included' | 'excluded' | 'not_specified';
/** Origen de un documento creado por sync_push. 'order' lo asigna solo el servidor (complete_order). */
export type DocumentSource = 'manual' | 'mobile' | 'web';
export const DOCUMENT_SOURCES: readonly DocumentSource[] = ['manual', 'mobile', 'web'];

/** Límites de texto compartidos con el SQL (cmd_create_document / cmd_contact / …). */
export const TEXT_LIMITS = {
  counterparty_name: 160,
  notes: 1000,
  line_concept: 200,
  contact_name: 120,
  contact_phone: 30,
  contact_notes: 500,
  settlement_notes: 500,
  reason: 500,
  harvest_quality: 60,
  lot_code: 60,
  movement_note: 500,
} as const;

export interface LineInput {
  product_id?: string | null;
  concept?: string | null;
  quantity: string | number;
  unit: string;
  unit_price_clp: string | number;
  category?: string | null;
}

export interface DocumentLinePayload {
  product_id: string | null;
  concept: string | null;
  quantity: string;
  unit: string;
  unit_price_clp: string;
  line_total_clp: number;
  category?: string | null;
}

export interface DocumentInputBase {
  id?: string;
  occurred_on: string;
  due_on?: string | null;
  contact_id?: string | null;
  counterparty_name?: string | null;
  tax_treatment?: TaxTreatment;
  source?: DocumentSource;
  notes?: string | null;
  crop_cycle_id?: string | null;
}

export interface SaleInput extends DocumentInputBase {
  lines: LineInput[];
}

export interface ExpenseInput extends DocumentInputBase {
  category: ExpenseCategory | null;
  /** Líneas detalladas, o bien `amount_clp` + `concept` para un gasto simple. */
  lines?: LineInput[];
  amount_clp?: number;
  concept?: string | null;
}

export interface FinancialDocumentData extends Record<string, unknown> {
  id: string;
  organization_id: string;
  kind: 'sale' | 'expense';
  occurred_on: string;
  due_on: string | null;
  contact_id: string | null;
  counterparty_name: string | null;
  currency: 'CLP';
  total_clp: number;
  status: 'confirmed' | 'reversed';
  document_role: 'normal' | 'reversal' | 'replacement';
  reverses_id: string | null;
  replaces_id: string | null;
  tax_treatment: TaxTreatment;
  category: string | null;
  notes: string | null;
  /** 'order' solo llega del servidor (venta generada por complete_order). */
  source: DocumentSource | 'order';
  crop_cycle_id: string | null;
  device_id: string;
  client_recorded_at: string;
  lines: DocumentLinePayload[];
}

function buildLines(lines: LineInput[] | undefined): { lines: DocumentLinePayload[]; total: number } {
  if (!Array.isArray(lines) || lines.length === 0) throw new CommandValidationError('LINES_REQUIRED', 'Agrega al menos una línea.', 'lines');
  if (lines.length > 100) throw new CommandValidationError('TOO_MANY_LINES', 'Máximo 100 líneas por documento.', 'lines');
  let total = 0n;
  const out = lines.map((l, i) => {
    const field = `lines.${i}`;
    const productId = l.product_id ? requireId(l.product_id, `${field}.product_id`) : null;
    const concept = optionalText(l.concept, `${field}.concept`, TEXT_LIMITS.line_concept);
    if (!productId && !concept) throw new CommandValidationError('LINE_DESCRIPTION_REQUIRED', 'Indica el producto o el concepto de la línea.', field);
    if (!isUnitCode(l.unit)) throw new CommandValidationError('UNKNOWN_UNIT', `Unidad desconocida: «${String(l.unit)}».`, `${field}.unit`);
    const qv = validateQuantityForUnit(l.quantity, l.unit);
    if (!qv.ok) throw new CommandValidationError('INVALID_QUANTITY', qv.message, `${field}.quantity`);
    let price: bigint;
    try {
      price = parseDecimal(l.unit_price_clp);
    } catch {
      throw new CommandValidationError('INVALID_PRICE', 'Precio unitario inválido (máximo 4 decimales).', `${field}.unit_price_clp`);
    }
    if (price < 0n) throw new CommandValidationError('INVALID_PRICE', 'El precio no puede ser negativo.', `${field}.unit_price_clp`);
    const lineTotal = lineTotalClp(l.quantity, l.unit_price_clp);
    total += lineTotal;
    const line: DocumentLinePayload = {
      product_id: productId,
      concept,
      quantity: normalizeDecimal(l.quantity),
      unit: l.unit,
      unit_price_clp: normalizeDecimal(l.unit_price_clp),
      line_total_clp: clpToNumber(lineTotal),
    };
    if (l.category !== undefined) line.category = l.category ?? null;
    return line;
  });
  if (total <= 0n) throw new CommandValidationError('TOTAL_NOT_POSITIVE', 'El total debe ser mayor que cero.', 'lines');
  return { lines: out, total: clpToNumber(total) };
}

async function createDocument(
  store: LocalStore,
  kind: 'sale' | 'expense',
  input: SaleInput | ExpenseInput,
  deps?: CommandDeps,
): Promise<CommandResult<FinancialDocumentData>> {
  const d = resolveDeps(deps);
  const occurredOn = requireDate(input.occurred_on, 'occurred_on', 'Fecha');
  const dueOn = input.due_on ? requireDate(input.due_on, 'due_on', 'Vencimiento') : null;
  if (dueOn && dueOn < occurredOn) throw new CommandValidationError('INVALID_DUE_DATE', 'El vencimiento no puede ser anterior a la fecha.', 'due_on');
  const tax = input.tax_treatment ?? 'not_specified';
  if (!['included', 'excluded', 'not_specified'].includes(tax)) throw new CommandValidationError('INVALID_FIELD', 'Tratamiento de impuestos inválido.', 'tax_treatment');

  let category: string | null = null;
  let lineInputs: LineInput[] | undefined;
  if (kind === 'expense') {
    const e = input as ExpenseInput;
    if (!isExpenseCategory(e.category)) throw new CommandValidationError('CATEGORY_REQUIRED', 'Elige una categoría de gasto.', 'category');
    category = e.category;
    if (e.lines && e.lines.length > 0) lineInputs = e.lines;
    else {
      if (typeof e.amount_clp !== 'number' || !Number.isSafeInteger(e.amount_clp) || e.amount_clp <= 0) {
        throw new CommandValidationError('INVALID_AMOUNT', 'Ingresa un monto en pesos mayor que cero.', 'amount_clp');
      }
      lineInputs = [{ concept: e.concept?.trim() || 'Gasto', quantity: '1', unit: 'unidad', unit_price_clp: String(e.amount_clp), category }];
    }
  } else {
    lineInputs = (input as SaleInput).lines;
  }
  const { lines, total } = buildLines(lineInputs);
  const notes = optionalText(input.notes, 'notes', TEXT_LIMITS.notes);
  const counterparty = optionalText(input.counterparty_name, 'counterparty_name', TEXT_LIMITS.counterparty_name);
  const cropCycle = input.crop_cycle_id ? requireId(input.crop_cycle_id, 'crop_cycle_id') : null;
  const source = input.source ?? 'mobile';
  if (!DOCUMENT_SOURCES.includes(source)) {
    throw new CommandValidationError('INVALID_FIELD', 'Origen inválido: usa manual, mobile o web.', 'source');
  }

  return store.transaction(async (tx) => {
    const meta = await requireContext(tx);
    const now = d.now();
    const id = input.id ? requireId(input.id, 'id') : d.uuid();
    if (await tx.getRecord('financial_documents', id)) throw new CommandValidationError('ALREADY_EXISTS', 'El documento ya existe.', 'id');
    let contactId: string | null = null;
    const dependsOn: string[] = [];
    if (input.contact_id) {
      contactId = requireId(input.contact_id, 'contact_id');
      const contact = await tx.getRecord('contacts', contactId);
      if (!contact || contact.server_deleted) throw new CommandValidationError('CONTACT_NOT_FOUND', 'El contacto no existe en este teléfono.', 'contact_id');
      dependsOn.push(...(await unconfirmedOps(tx, 'contacts', contactId)));
    }
    const payload: Record<string, unknown> = {
      occurred_on: occurredOn,
      currency: 'CLP',
      lines,
      total_clp: total,
      tax_treatment: tax,
      source,
      // Hora de registro en el teléfono (técnica, UTC). Se fija una sola vez: el payload es estable (D04).
      client_recorded_at: now.toISOString(),
    };
    if (dueOn) payload.due_on = dueOn;
    if (contactId) payload.contact_id = contactId;
    if (counterparty) payload.counterparty_name = counterparty;
    if (category) payload.category = category;
    if (notes) payload.notes = notes;
    if (cropCycle) payload.crop_cycle_id = cropCycle;

    const op = await enqueue(
      tx,
      { command: kind === 'sale' ? 'create_sale' : 'create_expense', entity: 'financial_documents', entityId: id, baseVersion: 0, dependsOn, payload },
      d,
    );
    const data: FinancialDocumentData = {
      id,
      organization_id: meta.organizationId,
      kind,
      occurred_on: occurredOn,
      due_on: dueOn,
      contact_id: contactId,
      counterparty_name: counterparty,
      currency: 'CLP',
      total_clp: total,
      status: 'confirmed',
      document_role: 'normal',
      reverses_id: null,
      replaces_id: null,
      tax_treatment: tax,
      category,
      notes,
      source,
      crop_cycle_id: cropCycle,
      device_id: meta.deviceId,
      client_recorded_at: now.toISOString(),
      lines,
    };
    const record = await writeLocal(tx, 'financial_documents', id, data, op.operation_id, now);
    return { record, operation: op, message: SAVED_LOCAL_MESSAGE };
  });
}

export function createSaleCommand(store: LocalStore, input: SaleInput, deps?: CommandDeps): Promise<CommandResult<FinancialDocumentData>> {
  return createDocument(store, 'sale', input, deps);
}

export function createExpenseCommand(store: LocalStore, input: ExpenseInput, deps?: CommandDeps): Promise<CommandResult<FinancialDocumentData>> {
  return createDocument(store, 'expense', input, deps);
}

export interface SettlementInput {
  id?: string;
  document_id: string;
  kind?: 'receipt' | 'payment';
  occurred_on: string;
  amount_clp: number;
  method: 'cash' | 'transfer' | 'other';
  notes?: string | null;
}

export interface SettlementData extends Record<string, unknown> {
  id: string;
  organization_id: string;
  document_id: string;
  kind: 'receipt' | 'payment';
  occurred_on: string;
  amount_clp: number;
  method: 'cash' | 'transfer' | 'other';
  status: 'applied' | 'in_review' | 'reversed';
  reverses_id: string | null;
  review_reason: string | null;
  device_id: string;
  client_recorded_at: string;
}

/** Abonos locales de un documento (para validar saldo conocido). */
async function settlementsOf(tx: LocalTx, documentId: string): Promise<SettlementData[]> {
  return (await tx.listRecords<SettlementData>('settlements')).filter((r) => r.data.document_id === documentId).map((r) => r.data);
}

export function createSettlementCommand(store: LocalStore, input: SettlementInput, deps?: CommandDeps): Promise<CommandResult<SettlementData>> {
  const d = resolveDeps(deps);
  const documentId = requireId(input.document_id, 'document_id');
  const occurredOn = requireDate(input.occurred_on, 'occurred_on', 'Fecha');
  if (typeof input.amount_clp !== 'number' || !Number.isSafeInteger(input.amount_clp) || input.amount_clp <= 0) {
    throw new CommandValidationError('INVALID_AMOUNT', 'Ingresa un monto en pesos mayor que cero.', 'amount_clp');
  }
  if (!['cash', 'transfer', 'other'].includes(input.method)) throw new CommandValidationError('INVALID_FIELD', 'Medio de pago inválido.', 'method');
  return store.transaction(async (tx) => {
    const meta = await requireContext(tx);
    const now = d.now();
    const doc = await tx.getRecord<FinancialDocumentData>('financial_documents', documentId);
    if (!doc || doc.server_deleted) throw new CommandValidationError('DOCUMENT_NOT_FOUND', 'El documento no existe en este teléfono.', 'document_id');
    if (doc.data.status !== 'confirmed' || doc.data.document_role === 'reversal') {
      throw new CommandValidationError('DOCUMENT_NOT_ACTIVE', 'No se pueden registrar abonos sobre un documento revertido.', 'document_id');
    }
    const expected = doc.data.kind === 'sale' ? 'receipt' : 'payment';
    const kind = input.kind ?? expected;
    if (kind !== expected) {
      throw new CommandValidationError('KIND_MISMATCH', expected === 'receipt' ? 'A una venta solo se le registran cobros.' : 'A un gasto solo se le registran pagos.', 'kind');
    }
    const applied = effectiveSettlements((await settlementsOf(tx, documentId)) as unknown as FinanceSettlement[]).reduce(
      (acc, s) => acc + toClpBigint(s.amount_clp),
      0n,
    );
    const balance = toClpBigint(doc.data.total_clp) - applied;
    if (BigInt(input.amount_clp) > balance) {
      throw new CommandValidationError(
        'AMOUNT_EXCEEDS_BALANCE',
        `El abono supera el saldo pendiente conocido en este teléfono (${clpToNumber(balance < 0n ? 0n : balance)} pesos).`,
        'amount_clp',
      );
    }
    const id = input.id ? requireId(input.id, 'id') : d.uuid();
    if (await tx.getRecord('settlements', id)) throw new CommandValidationError('ALREADY_EXISTS', 'El abono ya existe.', 'id');
    const payload: Record<string, unknown> = {
      document_id: documentId,
      kind,
      occurred_on: occurredOn,
      amount_clp: input.amount_clp,
      method: input.method,
      client_recorded_at: now.toISOString(),
    };
    const notes = optionalText(input.notes, 'notes', TEXT_LIMITS.settlement_notes);
    if (notes) payload.notes = notes;
    const op = await enqueue(
      tx,
      { command: 'create_settlement', entity: 'settlements', entityId: id, baseVersion: 0, dependsOn: await unconfirmedOps(tx, 'financial_documents', documentId), payload },
      d,
    );
    const data: SettlementData = {
      id,
      organization_id: meta.organizationId,
      document_id: documentId,
      kind,
      occurred_on: occurredOn,
      amount_clp: input.amount_clp,
      method: input.method,
      status: 'applied',
      reverses_id: null,
      review_reason: null,
      device_id: meta.deviceId,
      client_recorded_at: now.toISOString(),
    };
    const record = await writeLocal(tx, 'settlements', id, data, op.operation_id, now);
    return { record, operation: op, message: SAVED_LOCAL_MESSAGE };
  });
}

export interface ReverseDocumentInput {
  document_id: string;
  reason: string;
  /** ID del documento de reversa (entity_id de la operación). */
  reversal_id?: string;
}

/**
 * Reversa de un documento confirmado (9.3). entity_id de la operación = ID del documento de
 * reversa generado en el cliente; payload {document_id, reason}. El original queda `reversed`
 * localmente. Si tiene abonos aplicados no revertidos → SETTLEMENTS_PENDING.
 */
export function reverseDocumentCommand(store: LocalStore, input: ReverseDocumentInput, deps?: CommandDeps): Promise<CommandResult<FinancialDocumentData>> {
  const d = resolveDeps(deps);
  const documentId = requireId(input.document_id, 'document_id');
  const reason = optionalText(input.reason, 'reason', TEXT_LIMITS.reason);
  if (!reason) throw new CommandValidationError('REASON_REQUIRED', 'Indica el motivo de la corrección.', 'reason');
  return store.transaction(async (tx) => {
    const meta = await requireContext(tx);
    const now = d.now();
    const original = await tx.getRecord<FinancialDocumentData>('financial_documents', documentId);
    if (!original || original.server_deleted) throw new CommandValidationError('DOCUMENT_NOT_FOUND', 'El documento no existe en este teléfono.', 'document_id');
    if (original.data.status !== 'confirmed' || original.data.document_role === 'reversal') {
      throw new CommandValidationError('ALREADY_REVERSED', 'Este documento ya fue revertido o es una reversa.', 'document_id');
    }
    // Igual que cmd_reverse_document: bloquean los abonos aplicados y también los en revisión (9.3).
    const settlements = await settlementsOf(tx, documentId);
    const applied = effectiveSettlements(settlements as unknown as FinanceSettlement[]);
    const inReview = settlements.filter((s) => s.status === 'in_review' && !s.reverses_id);
    if (applied.length > 0 || inReview.length > 0) {
      throw new CommandValidationError(
        'SETTLEMENTS_PENDING',
        inReview.length > 0 && applied.length === 0
          ? 'El documento tiene abonos en revisión. Revierte esos abonos antes de corregirlo.'
          : 'El documento tiene cobros o pagos aplicados o en revisión. Revierte esos abonos antes de corregirlo.',
        'document_id',
      );
    }
    const reversalId = input.reversal_id ? requireId(input.reversal_id, 'reversal_id') : d.uuid();
    const op = await enqueue(
      tx,
      {
        command: 'reverse_document',
        entity: 'financial_documents',
        entityId: reversalId,
        baseVersion: original.server_version ?? 0,
        dependsOn: await unconfirmedOps(tx, 'financial_documents', documentId),
        payload: { document_id: documentId, reason },
        alsoAffects: [{ entity: 'financial_documents', id: documentId }],
      },
      d,
    );
    await writeLocal(tx, 'financial_documents', documentId, { ...original.data, status: 'reversed' }, op.operation_id, now);
    const reversal: FinancialDocumentData = {
      ...original.data,
      id: reversalId,
      status: 'confirmed',
      document_role: 'reversal',
      reverses_id: documentId,
      replaces_id: null,
      notes: reason,
      device_id: meta.deviceId,
      client_recorded_at: now.toISOString(),
    };
    const record = await writeLocal(tx, 'financial_documents', reversalId, reversal, op.operation_id, now);
    return { record, operation: op, message: SAVED_LOCAL_MESSAGE };
  });
}

export interface ReverseSettlementInput {
  settlement_id: string;
  reason: string;
  reversal_id?: string;
}

export function reverseSettlementCommand(store: LocalStore, input: ReverseSettlementInput, deps?: CommandDeps): Promise<CommandResult<SettlementData>> {
  const d = resolveDeps(deps);
  const settlementId = requireId(input.settlement_id, 'settlement_id');
  const reason = optionalText(input.reason, 'reason', TEXT_LIMITS.reason);
  if (!reason) throw new CommandValidationError('REASON_REQUIRED', 'Indica el motivo de la reversa.', 'reason');
  return store.transaction(async (tx) => {
    const meta = await requireContext(tx);
    const now = d.now();
    const original = await tx.getRecord<SettlementData>('settlements', settlementId);
    if (!original || original.server_deleted) throw new CommandValidationError('SETTLEMENT_NOT_FOUND', 'El abono no existe en este teléfono.', 'settlement_id');
    // Se revierten abonos aplicados y también los que el servidor dejó en revisión (CA06, 9.3:
    // «el usuario puede corregir un duplicado»), igual que cmd_reverse_settlement.
    const reversible = original.data.status === 'applied' || original.data.status === 'in_review';
    if (!reversible || original.data.reverses_id) {
      throw new CommandValidationError('SETTLEMENT_NOT_APPLIED', 'Solo se pueden revertir abonos aplicados o en revisión.', 'settlement_id');
    }
    const reversalId = input.reversal_id ? requireId(input.reversal_id, 'reversal_id') : d.uuid();
    const op = await enqueue(
      tx,
      {
        command: 'reverse_settlement',
        entity: 'settlements',
        entityId: reversalId,
        baseVersion: original.server_version ?? 0,
        dependsOn: await unconfirmedOps(tx, 'settlements', settlementId),
        payload: { settlement_id: settlementId, reason },
        alsoAffects: [{ entity: 'settlements', id: settlementId }],
      },
      d,
    );
    await writeLocal(tx, 'settlements', settlementId, { ...original.data, status: 'reversed' }, op.operation_id, now);
    const reversal: SettlementData = {
      ...original.data,
      id: reversalId,
      status: 'applied',
      reverses_id: settlementId,
      review_reason: reason,
      device_id: meta.deviceId,
      client_recorded_at: now.toISOString(),
    };
    const record = await writeLocal(tx, 'settlements', reversalId, reversal, op.operation_id, now);
    return { record, operation: op, message: SAVED_LOCAL_MESSAGE };
  });
}

export interface ContactInput {
  id?: string;
  name: string;
  phone?: string | null;
  notes?: string | null;
}

export interface ContactData extends Record<string, unknown> {
  id: string;
  organization_id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  version?: number;
}

/** Crea (base_version 0) o edita (base_version = última versión confirmada) un contacto. */
export function upsertContactCommand(store: LocalStore, input: ContactInput, deps?: CommandDeps): Promise<CommandResult<ContactData>> {
  const d = resolveDeps(deps);
  const name = optionalText(input.name, 'name', TEXT_LIMITS.contact_name);
  if (!name) throw new CommandValidationError('NAME_REQUIRED', 'Escribe el nombre del contacto.', 'name');
  const phone = optionalText(input.phone, 'phone', TEXT_LIMITS.contact_phone);
  if (phone && !/^[+\d][\d\s-]{5,}$/.test(phone)) throw new CommandValidationError('INVALID_PHONE', 'Teléfono inválido.', 'phone');
  const notes = optionalText(input.notes, 'notes', TEXT_LIMITS.contact_notes);
  return store.transaction(async (tx) => {
    const meta = await requireContext(tx);
    const now = d.now();
    const id = input.id ? requireId(input.id, 'id') : d.uuid();
    const existing = await tx.getRecord<ContactData>('contacts', id);
    if (input.id && !existing) throw new CommandValidationError('CONTACT_NOT_FOUND', 'El contacto no existe en este teléfono.', 'id');
    const baseVersion = existing?.server_version ?? 0;
    const payload: Record<string, unknown> = { name };
    if (phone) payload.phone = phone;
    if (notes) payload.notes = notes;
    const op = await enqueue(
      tx,
      { command: 'upsert_contact', entity: 'contacts', entityId: id, baseVersion, dependsOn: await unconfirmedOps(tx, 'contacts', id), payload },
      d,
    );
    const data: ContactData = { ...(existing?.data ?? {}), id, organization_id: meta.organizationId, name, phone, notes };
    const record = await writeLocal(tx, 'contacts', id, data, op.operation_id, now);
    return { record, operation: op, message: SAVED_LOCAL_MESSAGE };
  });
}

export interface HarvestInput {
  id?: string;
  product_id: string;
  quantity: string | number;
  unit: string;
  occurred_on: string;
  quality?: string | null;
  lot_code?: string | null;
  crop_cycle_id?: string | null;
}

export function recordHarvestCommand(store: LocalStore, input: HarvestInput, deps?: CommandDeps): Promise<CommandResult> {
  const d = resolveDeps(deps);
  const productId = requireId(input.product_id, 'product_id');
  const occurredOn = requireDate(input.occurred_on, 'occurred_on', 'Fecha de cosecha');
  if (!isUnitCode(input.unit)) throw new CommandValidationError('UNKNOWN_UNIT', `Unidad desconocida: «${String(input.unit)}».`, 'unit');
  const qv = validateQuantityForUnit(input.quantity, input.unit);
  if (!qv.ok) throw new CommandValidationError('INVALID_QUANTITY', qv.message, 'quantity');
  const quality = optionalText(input.quality, 'quality', TEXT_LIMITS.harvest_quality);
  const lotCode = optionalText(input.lot_code, 'lot_code', TEXT_LIMITS.lot_code);
  const cropCycle = input.crop_cycle_id ? requireId(input.crop_cycle_id, 'crop_cycle_id') : null;
  return store.transaction(async (tx) => {
    const meta = await requireContext(tx);
    const now = d.now();
    const id = input.id ? requireId(input.id, 'id') : d.uuid();
    if (await tx.getRecord('harvest_lots', id)) throw new CommandValidationError('ALREADY_EXISTS', 'La cosecha ya existe.', 'id');
    const payload: Record<string, unknown> = { product_id: productId, quantity: normalizeDecimal(input.quantity), unit: input.unit, occurred_on: occurredOn };
    if (quality) payload.quality = quality;
    if (lotCode) payload.lot_code = lotCode;
    if (cropCycle) payload.crop_cycle_id = cropCycle;
    const op = await enqueue(tx, { command: 'record_harvest', entity: 'harvest_lots', entityId: id, baseVersion: 0, dependsOn: [], payload }, d);
    const data = {
      id,
      organization_id: meta.organizationId,
      product_id: productId,
      harvested_on: occurredOn,
      quantity: normalizeDecimal(input.quantity),
      unit_code: input.unit,
      quality,
      lot_code: lotCode,
      crop_cycle_id: cropCycle,
    };
    const record = await writeLocal(tx, 'harvest_lots', id, data, op.operation_id, now);
    return { record, operation: op, message: SAVED_LOCAL_MESSAGE };
  });
}

export interface StockMovementInput {
  id?: string;
  product_id: string;
  kind: 'loss' | 'adjustment_in' | 'adjustment_out' | 'return';
  quantity: string | number;
  unit: string;
  occurred_on: string;
  note?: string | null;
}

export function recordStockMovementCommand(store: LocalStore, input: StockMovementInput, deps?: CommandDeps): Promise<CommandResult> {
  const d = resolveDeps(deps);
  const productId = requireId(input.product_id, 'product_id');
  if (!['loss', 'adjustment_in', 'adjustment_out', 'return'].includes(input.kind)) throw new CommandValidationError('INVALID_FIELD', 'Tipo de movimiento inválido.', 'kind');
  const occurredOn = requireDate(input.occurred_on, 'occurred_on', 'Fecha');
  if (!isUnitCode(input.unit)) throw new CommandValidationError('UNKNOWN_UNIT', `Unidad desconocida: «${String(input.unit)}».`, 'unit');
  const qv = validateQuantityForUnit(input.quantity, input.unit);
  if (!qv.ok) throw new CommandValidationError('INVALID_QUANTITY', qv.message, 'quantity');
  const note = optionalText(input.note, 'note', TEXT_LIMITS.movement_note);
  return store.transaction(async (tx) => {
    const meta = await requireContext(tx);
    const now = d.now();
    const id = input.id ? requireId(input.id, 'id') : d.uuid();
    const payload: Record<string, unknown> = { product_id: productId, kind: input.kind, quantity: normalizeDecimal(input.quantity), unit: input.unit, occurred_on: occurredOn };
    if (note) payload.note = note;
    const op = await enqueue(tx, { command: 'record_stock_movement', entity: 'stock_movements', entityId: id, baseVersion: 0, dependsOn: [], payload }, d);
    const data = { id, organization_id: meta.organizationId, product_id: productId, kind: input.kind, quantity: normalizeDecimal(input.quantity), unit_code: input.unit, occurred_on: occurredOn, note };
    const record = await writeLocal(tx, 'stock_movements', id, data, op.operation_id, now);
    return { record, operation: op, message: SAVED_LOCAL_MESSAGE };
  });
}

/**
 * Descarta cambios locales de un registro (p. ej., tras un conflicto): restaura la última
 * proyección confirmada o elimina el registro si nunca se confirmó. Las operaciones afectadas
 * quedan `discarded` en el outbox (se conserva su payload como copia de la entrada local) y se
 * limpian también los demás registros que dependían de ellas (p. ej., el par de una reversa).
 */
export function discardLocalChanges(store: LocalStore, entity: EntityName, id: string): Promise<void> {
  return store.transaction(async (tx) => {
    const rec = await tx.getRecord(entity, id);
    if (!rec) return;
    const opIds = new Set([...rec.pending_operation_ids, ...(rec.review?.operation_id ? [rec.review.operation_id] : [])]);
    const touched = new Map<string, { entity: EntityName; id: string }>([[`${entity}:${id}`, { entity, id }]]);
    for (const opId of opIds) {
      const e = await tx.getOutboxEntry(opId);
      if (!e || e.status === 'confirmed') continue;
      await tx.putOutboxEntry({ ...e, status: 'discarded', next_attempt_at: null });
      for (const a of e.affects ?? []) touched.set(`${a.entity}:${a.id}`, a);
    }
    for (const t of touched.values()) {
      const r = await tx.getRecord(t.entity, t.id);
      if (!r) continue;
      const remaining = r.pending_operation_ids.filter((x) => !opIds.has(x));
      const review = r.review && opIds.has(r.review.operation_id) ? null : r.review ?? null;
      if (remaining.length === 0 && !review && r.server_version === null && !r.server_data) {
        await tx.deleteRecord(t.entity, t.id);
        continue;
      }
      const clean = remaining.length === 0 && !review;
      await tx.putRecord({
        ...r,
        data: clean ? r.server_data ?? r.data : r.data,
        server_data: clean ? null : r.server_data ?? null,
        pending_operation_ids: remaining,
        review,
        sync_status: review ? 'needs_review' : clean ? 'backed_up' : r.sync_status,
      });
    }
  });
}
