/**
 * Escrituras del cuaderno desde la web (D01): TODAS por rpc('sync_push', { p_organization_id,
 * p_device_id, p_operations }) con operation_id generado en el navegador.
 * - El dispositivo se registra solo en el primer push (contracts/rpc.md §2); la web usa un
 *   device_id estable por usuario guardado en localStorage.
 * - Resultados por operación: accepted | duplicate | conflict | rejected | dependency_pending.
 * Comandos usados: create_sale, create_expense, create_settlement, reverse_document,
 * reverse_settlement, upsert_contact, delete_contact, record_harvest, record_stock_movement.
 */
import { SCHEMA_VERSION, defaultUuid, type CommandName, type PushResult } from '@hortinexo/domain';
import type { DB } from '../supabase/types';
import { toAppError, type AppError } from '../errors';

const DEVICE_KEY_PREFIX = 'hortinexo.productor-web.device.';

/** device_id estable para este navegador y usuario (un dispositivo pertenece a un solo usuario). */
export function getWebDeviceId(userId: string): string {
  const key = DEVICE_KEY_PREFIX + userId;
  try {
    const existing = window.localStorage.getItem(key);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
    const id = defaultUuid();
    window.localStorage.setItem(key, id);
    return id;
  } catch {
    // Almacenamiento bloqueado (modo privado estricto): id de la pestaña.
    const w = window as unknown as { __hxDevice?: string };
    w.__hxDevice ??= defaultUuid();
    return w.__hxDevice;
  }
}

/** Descarta el device_id (p. ej., si el servidor lo informa de otro usuario). */
export function resetWebDeviceId(userId: string): void {
  try {
    window.localStorage.removeItem(DEVICE_KEY_PREFIX + userId);
  } catch {
    /* sin almacenamiento */
  }
}

/** Comandos que la web envía (CommandName del dominio, que incluye `delete_contact`). */
export type WebCommand = CommandName;

export interface WebOperation {
  operation_id: string;
  schema_version: typeof SCHEMA_VERSION;
  command: WebCommand;
  entity_id: string;
  base_version: number;
  depends_on: string[];
  payload: Record<string, unknown>;
}

export function buildOperation(
  command: WebCommand,
  payload: Record<string, unknown>,
  opts: { entityId?: string; baseVersion?: number } = {},
): WebOperation {
  return {
    operation_id: defaultUuid(),
    schema_version: SCHEMA_VERSION,
    command,
    entity_id: opts.entityId ?? defaultUuid(),
    base_version: opts.baseVersion ?? 0,
    depends_on: [],
    payload,
  };
}

export type PushOutcome = { ok: true; results: PushResult[]; serverTime?: string } | { ok: false; error: AppError };

export async function pushOperations(sb: DB, orgId: string, deviceId: string, operations: WebOperation[]): Promise<PushOutcome> {
  try {
    const { data, error } = await sb.rpc('sync_push', {
      p_organization_id: orgId,
      p_device_id: deviceId,
      p_operations: operations,
    });
    if (error) return { ok: false, error: toAppError(error) };
    const res = data as { results?: PushResult[]; server_time?: string };
    return { ok: true, results: Array.isArray(res?.results) ? res.results : [], serverTime: res?.server_time };
  } catch (e) {
    return { ok: false, error: toAppError(e) };
  }
}

export type ResultTone = 'success' | 'warning' | 'error' | 'info';

export interface ResultView {
  tone: ResultTone;
  title: string;
  detail?: string;
  /** El resultado es definitivo (no reintentar con el mismo operation_id). */
  final: boolean;
}

/** Texto claro para cada resultado por operación (contracts/errors.md §1). */
export function describePushResult(r: PushResult): ResultView {
  const msg = r.message ?? undefined;
  switch (r.status) {
    case 'accepted':
      return { tone: 'success', title: 'Guardado y respaldado en el servidor.', final: true };
    case 'duplicate':
      return { tone: 'success', title: 'Ya estaba registrado: no se creó un duplicado.', final: true };
    case 'conflict':
      if (r.code === 'SETTLEMENT_EXCEEDS_BALANCE') {
        return {
          tone: 'warning',
          title: 'Requiere revisión: el abono supera el saldo pendiente.',
          detail: `${msg ?? ''} Revísalo en «Requiere revisión»: puedes descartarlo si fue un error.`.trim(),
          final: true,
        };
      }
      if (r.code === 'VERSION_CONFLICT') {
        return {
          tone: 'warning',
          title: 'Requiere revisión: el registro cambió en otro dispositivo.',
          detail: `${msg ?? ''} Tu versión se conservó para que elijas cuál mantener en «Requiere revisión».`.trim(),
          final: true,
        };
      }
      return { tone: 'warning', title: 'Requiere revisión.', detail: msg, final: true };
    case 'rejected':
      if (r.code === 'SETTLEMENTS_PENDING') {
        return {
          tone: 'error',
          title: 'No se revirtió: el documento tiene cobros o pagos vigentes o en revisión.',
          detail: 'Primero reversa cada abono (en la lista de abonos de este documento) y luego vuelve a reversar el documento.',
          final: true,
        };
      }
      if (r.code === 'IDEMPOTENCY_KEY_REUSED') {
        return { tone: 'error', title: 'No se guardó: el envío anterior tenía otro contenido.', detail: 'Vuelve a enviar; se generará un identificador nuevo.', final: true };
      }
      return { tone: 'error', title: 'No se guardó.', detail: msg ?? r.code ?? undefined, final: !r.retryable };
    case 'dependency_pending':
      return {
        tone: 'info',
        title: 'Pendiente: falta un registro previo en el servidor.',
        detail: 'Reintenta en unos segundos; el envío es seguro (no se duplica).',
        final: false,
      };
    default:
      return { tone: 'error', title: 'Respuesta desconocida del servidor.', detail: msg, final: false };
  }
}

/** Errores de LOTE (toda la llamada): sesión, permisos, dispositivo. */
export function describeBatchError(e: AppError): ResultView {
  switch (e.code) {
    case 'NETWORK':
      return { tone: 'error', title: 'Sin conexión con el servidor: no se guardó.', detail: 'Puedes reintentar: se usará el mismo identificador y no habrá duplicados.', final: false };
    case 'UNAUTHENTICATED':
      return { tone: 'error', title: 'Tu sesión terminó.', detail: 'Inicia sesión de nuevo y reintenta.', final: false };
    case 'FORBIDDEN':
      return { tone: 'error', title: 'Tu rol no permite registrar en esta organización.', detail: e.message, final: true };
    case 'DEVICE_REVOKED':
      return { tone: 'error', title: 'Este navegador fue revocado como dispositivo.', detail: 'Pide a la persona titular que revise los dispositivos autorizados.', final: true };
    case 'DEVICE_MISMATCH':
      return { tone: 'error', title: 'Este navegador está registrado para otra persona.', detail: 'Se generó un identificador nuevo: vuelve a intentar.', final: false };
    default:
      return { tone: 'error', title: 'No se pudo enviar.', detail: e.message, final: false };
  }
}
