// GENERADO — no editar; fuente: packages/domain
/**
 * Tipos del protocolo Offline-First (spec 14, 15.3, 15.4; IMPLEMENTACION §5).
 * Todo lo que se persiste localmente es JSON serializable (sin bigint ni Date).
 */

export const SCHEMA_VERSION = 1 as const;

export type CommandName =
  | 'create_sale'
  | 'create_expense'
  | 'create_settlement'
  | 'reverse_document'
  | 'reverse_settlement'
  | 'upsert_contact'
  /** Elimina (tombstone) un contacto con `base_version`; payload `{}` (contracts/rpc.md §2). Lo usa la web. */
  | 'delete_contact'
  | 'record_harvest'
  | 'record_stock_movement';

/** Entidades de la proyección local (coinciden con las tablas/entidades del feed del servidor). */
export type EntityName =
  | 'contacts'
  | 'financial_documents'
  | 'document_lines'
  | 'settlements'
  | 'harvest_lots'
  | 'stock_movements'
  | 'products'
  | 'units'
  | (string & {});

/** Operación en el formato de 15.3. */
export interface Operation<P = Record<string, unknown>> {
  operation_id: string;
  schema_version: typeof SCHEMA_VERSION;
  command: CommandName;
  entity_id: string;
  base_version: number;
  depends_on: string[];
  payload: P;
}

export type PushStatus = 'accepted' | 'duplicate' | 'conflict' | 'rejected' | 'dependency_pending';

/** Resultado por operación (15.3/15.4). */
export interface PushResult {
  operation_id: string;
  status: PushStatus;
  entity_id?: string;
  server_version?: number | null;
  base_version?: number | null;
  code?: string | null;
  message?: string | null;
  retryable?: boolean | null;
}

export interface PushResponse {
  results: PushResult[];
  server_time?: string;
}

export interface Change {
  entity: EntityName;
  entity_id: string;
  op: 'upsert' | 'delete';
  data?: Record<string, unknown> | null;
}

export interface PullPage {
  changes: Change[];
  cursor: string;
  has_more: boolean;
}

export interface ResyncRequired {
  resync_required: true;
}

export type PullResponse = PullPage | ResyncRequired;

export interface BootstrapResponse {
  snapshot: Record<string, Array<Record<string, unknown>>>;
  cursor: string;
}

/** Estado de sincronización de un registro local (texto + icono en la UI). */
export type LocalRecordStatus = 'saved_local' | 'pending' | 'backed_up' | 'needs_review';

export const LOCAL_STATUS_LABELS: Readonly<Record<LocalRecordStatus, string>> = {
  saved_local: 'Guardado en este teléfono',
  pending: 'Pendiente de enviar',
  backed_up: 'Respaldado',
  needs_review: 'Requiere revisión',
};

/** Explicación breve para la UI (14.1: lo no sincronizado no tiene respaldo remoto). */
export const LOCAL_STATUS_DESCRIPTIONS: Readonly<Record<LocalRecordStatus, string>> = {
  saved_local: 'Quedó guardado en este teléfono. Aún no tiene respaldo en el servidor.',
  pending: 'Se intentará enviar cuando haya conexión con el servidor. Mientras tanto no tiene respaldo remoto.',
  backed_up: 'El servidor confirmó este registro.',
  needs_review: 'El servidor no aceptó este cambio tal como está. Revísalo; la entrada original se conserva.',
};

/** Nombre de ícono sugerido (genérico, para cualquier set de íconos). */
export const LOCAL_STATUS_ICONS: Readonly<Record<LocalRecordStatus, string>> = {
  saved_local: 'phone',
  pending: 'clock',
  backed_up: 'cloud-check',
  needs_review: 'alert',
};

export function localStatusLabel(status: LocalRecordStatus): string {
  return LOCAL_STATUS_LABELS[status];
}

export interface ReviewInfo {
  operation_id: string;
  code: string;
  message: string;
  server_version?: number | null;
}

export interface LocalRecord<T extends Record<string, unknown> = Record<string, unknown>> {
  entity: EntityName;
  id: string;
  /** Proyección visible (local si hay pendientes; servidor si está respaldado). */
  data: T;
  sync_status: LocalRecordStatus;
  /** Última versión confirmada por el servidor (null si nunca se confirmó). */
  server_version: number | null;
  /** Última proyección confirmada del servidor mientras existen cambios locales pendientes. */
  server_data?: T | null;
  /** El servidor informó borrado mientras había cambios locales: no se resucita ni se borra solo. */
  server_deleted?: boolean;
  /** Operaciones de outbox aún no confirmadas que afectan este registro. */
  pending_operation_ids: string[];
  review?: ReviewInfo | null;
  updated_at_local: string;
}

export type OutboxStatus = 'pending' | 'confirmed' | 'needs_review' | 'discarded';

export interface OutboxError {
  code: string;
  message: string;
  http_status?: number;
}

export interface OutboxEntry<P = Record<string, unknown>> extends Operation<P> {
  /** Orden de creación (monótono por dispositivo). */
  seq: number;
  entity: EntityName;
  /** Registros locales cuya proyección depende de esta operación. */
  affects: Array<{ entity: EntityName; id: string }>;
  status: OutboxStatus;
  attempts: number;
  /** Epoch ms; null = enviar en cuanto se pueda. */
  next_attempt_at: number | null;
  last_error: OutboxError | null;
  result: PushResult | null;
  created_at: string;
  confirmed_at: string | null;
}

export type AuthState = 'ok' | 'auth_required';

export interface SyncMeta {
  cursor: string | null;
  deviceId: string | null;
  organizationId: string | null;
  lastSyncOkAt: string | null;
  lastError: OutboxError | null;
  authState: AuthState;
  nextSeq: number;
}

export const DEFAULT_META: SyncMeta = {
  cursor: null,
  deviceId: null,
  organizationId: null,
  lastSyncOkAt: null,
  lastError: null,
  authState: 'ok',
  nextSeq: 1,
};
