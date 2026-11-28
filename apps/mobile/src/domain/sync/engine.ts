// GENERADO — no editar; fuente: packages/domain
/**
 * Motor de sincronización Offline-First (spec 14; IMPLEMENTACION §5).
 *
 * syncNow():
 *  1. PUSH: ordena el outbox por dependencias (contacto → venta → abono), arma lotes de
 *     ≤ 100 operaciones y ≤ 512 KB, y llama Transport.push. Por cada resultado, en UNA
 *     transacción local, persiste el acuse antes de dar por confirmado:
 *       accepted | duplicate → confirmado («Respaldado»);
 *       conflict | rejected (no reintentable) → «Requiere revisión» con mensaje;
 *       dependency_pending, sin resultado, rejected reintentable → reintento con backoff.
 *     Errores de transporte: red / 408 / 429 / 5xx → backoff exponencial con jitter y respeto de
 *     Retry-After (la cola persiste); 401 → pausa con estado 'auth_required' sin perder la cola;
 *     403 → detiene esas operaciones («Requiere revisión», sin reintento infinito);
 *     otro 4xx → «Requiere revisión».
 *  2. PULL: aplica cada página y su cursor en UNA transacción. `resync_required` (o sin cursor)
 *     → bootstrap preservando outbox y registros con cambios locales. La descarga nunca
 *     sobrescribe un registro con operaciones pendientes o en revisión (14.4): guarda la versión
 *     del servidor en `server_data`.
 */

import type { LocalStore, LocalTx } from './store';
import { isTransportError, type Transport } from './transport';
import type { BootstrapResponse, Change, EntityName, LocalRecord, Operation, OutboxEntry, OutboxError, PullPage, PushResult, SyncMeta } from './types';

export type SyncState = 'idle' | 'syncing' | 'ok' | 'offline' | 'retrying' | 'auth_required' | 'error' | 'not_configured';

export interface SyncEngineOptions {
  store: LocalStore;
  transport: Transport;
  /** Reloj en epoch ms (inyectable para pruebas). */
  now?: () => number;
  /** Fuente aleatoria [0,1) para el jitter (inyectable). */
  random?: () => number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  /** Espera antes de reintentar una operación con dependency_pending. */
  dependencyRetryMs?: number;
  maxBatchOps?: number;
  maxBatchBytes?: number;
  pullLimit?: number;
  maxPullPages?: number;
  maxPushRounds?: number;
}

export interface SyncReport {
  state: SyncState;
  sent: number;
  confirmed: number;
  needsReview: number;
  retryLater: number;
  pulled: number;
  resynced: boolean;
  message: string;
}

export interface SyncStatus {
  state: SyncState;
  pendingCount: number;
  needsReviewCount: number;
  lastSyncOkAt: string | null;
  nextAttemptAt: number | null;
  authRequired: boolean;
  lastError: OutboxError | null;
  /** Texto legible para la UI, en español. */
  message: string;
}

export const SYNC_MESSAGES = {
  network: 'Sin conexión con el servidor. Los registros siguen guardados en este teléfono y se enviarán después.',
  server: 'El servidor tuvo un problema. Se reintentará automáticamente; los registros siguen guardados en este teléfono.',
  rateLimited: 'El servidor pidió esperar antes de reintentar. Los registros siguen guardados en este teléfono.',
  auth: 'Tu sesión expiró. Inicia sesión para enviar los registros pendientes; siguen guardados en este teléfono.',
  forbidden: 'No tienes permiso para registrar esto en esta organización. Quedó guardado en este teléfono para revisión.',
  conflict: 'Este registro cambió en otro dispositivo. Revisa ambas versiones.',
  rejected: 'El servidor no aceptó esta operación. Revísala; la entrada original se conserva.',
  dependencyFailed: 'No se envió porque la operación de la que depende requiere revisión.',
  tooLarge: 'La operación es demasiado grande para enviarse. Revísala.',
  notConfigured: 'Este teléfono aún no está vinculado a una organización. Inicia sesión con conexión una vez.',
  resyncLoop: 'No se pudo completar la descarga inicial. Intenta de nuevo más tarde.',
} as const;

const DEFAULTS = {
  backoffBaseMs: 2_000,
  backoffMaxMs: 5 * 60_000,
  dependencyRetryMs: 5_000,
  maxBatchOps: 100,
  maxBatchBytes: 512 * 1024,
  pullLimit: 200,
  maxPullPages: 50,
  maxPushRounds: 100,
};

/** Bytes UTF-8 de una cadena (sin depender de TextEncoder). */
export function utf8Length(s: string): number {
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

export function toOperation(e: OutboxEntry): Operation {
  return {
    operation_id: e.operation_id,
    schema_version: e.schema_version,
    command: e.command,
    entity_id: e.entity_id,
    base_version: e.base_version,
    depends_on: e.depends_on,
    payload: e.payload,
  };
}

/**
 * ¿La entidad de una operación no aplicada existe igual en el servidor? Sí cuando era una edición
 * (base_version > 0) o cuando el servidor respondió `conflict` informando su versión (el registro
 * quedó guardado, p. ej. SETTLEMENT_EXCEEDS_BALANCE). Mismo criterio que process_operation en SQL.
 */
export function dependencyEntityExists(d: Pick<OutboxEntry, 'base_version' | 'result'>): boolean {
  if (d.base_version > 0) return true;
  return d.result?.status === 'conflict' && typeof d.result.server_version === 'number';
}

function isLocallyModified(r: LocalRecord): boolean {
  return r.pending_operation_ids.length > 0 || Boolean(r.review);
}

function versionOf(data: Record<string, unknown> | null | undefined): number | null {
  const v = data?.version;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

interface BatchPlan {
  batch: OutboxEntry[];
}

type PushOutcome = { stop: false } | { stop: true; state: SyncState; message: string };

export class SyncEngine {
  private readonly store: LocalStore;
  private readonly transport: Transport;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly cfg: typeof DEFAULTS;
  private running: Promise<SyncReport> | null = null;
  private state: SyncState = 'idle';

  constructor(opts: SyncEngineOptions) {
    this.store = opts.store;
    this.transport = opts.transport;
    this.now = opts.now ?? (() => Date.now());
    this.random = opts.random ?? Math.random;
    this.cfg = {
      backoffBaseMs: opts.backoffBaseMs ?? DEFAULTS.backoffBaseMs,
      backoffMaxMs: opts.backoffMaxMs ?? DEFAULTS.backoffMaxMs,
      dependencyRetryMs: opts.dependencyRetryMs ?? DEFAULTS.dependencyRetryMs,
      maxBatchOps: Math.min(opts.maxBatchOps ?? DEFAULTS.maxBatchOps, 100),
      maxBatchBytes: opts.maxBatchBytes ?? DEFAULTS.maxBatchBytes,
      pullLimit: opts.pullLimit ?? DEFAULTS.pullLimit,
      maxPullPages: opts.maxPullPages ?? DEFAULTS.maxPullPages,
      maxPushRounds: opts.maxPushRounds ?? DEFAULTS.maxPushRounds,
    };
  }

  /** Backoff exponencial con jitter "igual": [d/2, d), d = min(max, base·2^(n−1)). */
  backoffDelay(attempt: number): number {
    const exp = Math.min(this.cfg.backoffMaxMs, this.cfg.backoffBaseMs * 2 ** Math.max(0, attempt - 1));
    return Math.round(exp / 2 + this.random() * (exp / 2));
  }

  /** Ejecuta una sincronización completa. Llamadas concurrentes comparten la misma ejecución. */
  syncNow(): Promise<SyncReport> {
    if (this.running) return this.running;
    this.running = this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** Tras iniciar sesión nuevamente: quita la pausa por 401 (la cola sigue intacta). */
  async resumeAfterAuth(): Promise<void> {
    await this.store.transaction((tx) => tx.setMeta({ authState: 'ok', lastError: null }));
    if (this.state === 'auth_required') this.state = 'idle';
  }

  async getStatus(): Promise<SyncStatus> {
    return this.store.transaction(async (tx) => {
      const meta = await tx.getMeta();
      const outbox = await tx.listOutbox();
      const pending = outbox.filter((e) => e.status === 'pending');
      const review = outbox.filter((e) => e.status === 'needs_review');
      const next = pending.map((e) => e.next_attempt_at).filter((x): x is number => typeof x === 'number');
      const authRequired = meta.authState === 'auth_required';
      let state: SyncState = this.state;
      if (!meta.organizationId || !meta.deviceId) state = 'not_configured';
      else if (authRequired) state = 'auth_required';
      let message: string;
      if (state === 'not_configured') message = SYNC_MESSAGES.notConfigured;
      else if (authRequired) message = `Inicia sesión para enviar ${pending.length} ${pending.length === 1 ? 'registro pendiente' : 'registros pendientes'}. Siguen guardados en este teléfono.`;
      else if (review.length > 0) message = `${review.length} ${review.length === 1 ? 'registro requiere' : 'registros requieren'} revisión.`;
      else if (meta.lastError && pending.length > 0) message = meta.lastError.message;
      else if (pending.length > 0) message = `${pending.length} ${pending.length === 1 ? 'registro pendiente' : 'registros pendientes'} de enviar.`;
      else if (meta.lastSyncOkAt) message = 'Todo respaldado.';
      else message = 'Aún no se ha sincronizado.';
      return {
        state,
        pendingCount: pending.length,
        needsReviewCount: review.length,
        lastSyncOkAt: meta.lastSyncOkAt,
        nextAttemptAt: next.length ? Math.min(...next) : null,
        authRequired,
        lastError: meta.lastError,
        message,
      };
    });
  }

  private async run(): Promise<SyncReport> {
    const report: SyncReport = { state: 'syncing', sent: 0, confirmed: 0, needsReview: 0, retryLater: 0, pulled: 0, resynced: false, message: '' };
    const meta = await this.store.transaction((tx) => tx.getMeta());
    if (!meta.organizationId || !meta.deviceId) return this.finish(report, 'not_configured', SYNC_MESSAGES.notConfigured);
    if (meta.authState === 'auth_required') return this.finish(report, 'auth_required', SYNC_MESSAGES.auth);
    this.state = 'syncing';

    const pushOutcome = await this.pushPhase(meta.organizationId, meta.deviceId, report);
    if (pushOutcome.stop) return this.finish(report, pushOutcome.state, pushOutcome.message);

    const pullOutcome = await this.pullPhase(meta.organizationId, report);
    if (pullOutcome.stop) return this.finish(report, pullOutcome.state, pullOutcome.message);

    await this.store.transaction((tx) => tx.setMeta({ lastSyncOkAt: new Date(this.now()).toISOString(), lastError: null }));
    const status = await this.getStatus();
    const message = report.needsReview > 0 || status.needsReviewCount > 0 ? status.message : status.pendingCount > 0 ? status.message : 'Todo respaldado.';
    return this.finish(report, 'ok', message);
  }

  private finish(report: SyncReport, state: SyncState, message: string): SyncReport {
    this.state = state;
    report.state = state;
    report.message = message;
    return report;
  }

  // ───────────────────────────── PUSH ─────────────────────────────

  private async pushPhase(orgId: string, deviceId: string, report: SyncReport): Promise<PushOutcome> {
    for (let round = 0; round < this.cfg.maxPushRounds; round++) {
      const now = this.now();
      const plan = await this.store.transaction((tx) => this.planBatch(tx, now, report));
      if (plan.batch.length === 0) return { stop: false };
      report.sent += plan.batch.length;
      let results: PushResult[];
      try {
        const resp = await this.transport.push(orgId, deviceId, plan.batch.map(toOperation));
        results = Array.isArray(resp?.results) ? resp.results : [];
      } catch (e) {
        return this.handlePushError(plan.batch, e, report);
      }
      await this.store.transaction((tx) => this.applyResults(tx, plan.batch, results, report));
    }
    return { stop: false };
  }

  private async planBatch(tx: LocalTx, now: number, report: SyncReport): Promise<BatchPlan> {
    const all = await tx.listOutbox();
    const byId = new Map(all.map((e) => [e.operation_id, e] as const));
    const inBatch = new Set<string>();
    const batch: OutboxEntry[] = [];
    let bytes = 64; // sobre del lote ({"device_id":…,"operations":[]})
    for (const entry of all) {
      if (entry.status !== 'pending') continue;
      // Dependencias
      let blocked = false;
      let failed = false;
      for (const dep of entry.depends_on) {
        const d = byId.get(dep);
        if (!d || d.status === 'confirmed') continue;
        if (d.status === 'discarded' || d.status === 'needs_review') {
          // La dependencia no se aplicará. Si la entidad igual existe en el servidor (edición sobre
          // algo ya confirmado, o un conflicto que la guardó, p. ej. abono en revisión), la
          // dependiente se envía y el servidor valida la referencia; si no existe, falla aquí.
          if (dependencyEntityExists(d)) continue;
          failed = true;
          break;
        }
        if (!inBatch.has(dep)) blocked = true;
      }
      if (failed) {
        const updated = await this.markReview(tx, entry, { code: 'DEPENDENCY_FAILED', message: SYNC_MESSAGES.dependencyFailed });
        byId.set(entry.operation_id, updated);
        report.needsReview++;
        continue;
      }
      if (blocked) continue;
      if (entry.next_attempt_at !== null && entry.next_attempt_at > now) continue;
      const opBytes = utf8Length(JSON.stringify(toOperation(entry))) + 1;
      if (opBytes + 64 > this.cfg.maxBatchBytes) {
        const updated = await this.markReview(tx, entry, { code: 'OPERATION_TOO_LARGE', message: SYNC_MESSAGES.tooLarge });
        byId.set(entry.operation_id, updated);
        report.needsReview++;
        continue;
      }
      if (batch.length >= this.cfg.maxBatchOps || bytes + opBytes > this.cfg.maxBatchBytes) break;
      batch.push(entry);
      inBatch.add(entry.operation_id);
      bytes += opBytes;
    }
    return { batch };
  }

  private async applyResults(tx: LocalTx, batch: OutboxEntry[], results: PushResult[], report: SyncReport): Promise<void> {
    const byOp = new Map(results.filter((r) => r && typeof r.operation_id === 'string').map((r) => [r.operation_id, r] as const));
    const now = this.now();
    for (const sent of batch) {
      const entry = (await tx.getOutboxEntry(sent.operation_id)) ?? sent;
      if (entry.status !== 'pending') continue;
      const r = byOp.get(entry.operation_id);
      if (!r) {
        await this.markRetry(tx, entry, { code: 'NO_RESULT', message: 'El servidor no informó el resultado; se reintentará.' }, this.backoffDelay(entry.attempts + 1), now);
        report.retryLater++;
        continue;
      }
      switch (r.status) {
        case 'accepted':
        case 'duplicate':
          await this.markConfirmed(tx, entry, r, now);
          report.confirmed++;
          break;
        case 'conflict':
          await this.markReview(tx, entry, { code: r.code ?? 'VERSION_CONFLICT', message: r.message ?? SYNC_MESSAGES.conflict }, r);
          report.needsReview++;
          break;
        case 'rejected':
          if (r.retryable) {
            await this.markRetry(tx, entry, { code: r.code ?? 'REJECTED_RETRYABLE', message: r.message ?? SYNC_MESSAGES.server }, this.backoffDelay(entry.attempts + 1), now);
            report.retryLater++;
          } else {
            await this.markReview(tx, entry, { code: r.code ?? 'REJECTED', message: r.message ?? SYNC_MESSAGES.rejected }, r);
            report.needsReview++;
          }
          break;
        case 'dependency_pending':
          await this.markRetry(
            tx,
            entry,
            { code: r.code ?? 'DEPENDENCY_PENDING', message: r.message ?? 'Esperando que se confirme la operación anterior.' },
            Math.max(this.cfg.dependencyRetryMs, this.backoffDelay(entry.attempts + 1)),
            now,
          );
          report.retryLater++;
          break;
        default:
          await this.markRetry(tx, entry, { code: 'UNKNOWN_RESULT', message: 'Resultado desconocido del servidor; se reintentará.' }, this.backoffDelay(entry.attempts + 1), now);
          report.retryLater++;
      }
    }
  }

  private async handlePushError(batch: OutboxEntry[], e: unknown, report: SyncReport): Promise<PushOutcome> {
    const now = this.now();
    const status = isTransportError(e) && e.kind === 'http' ? e.status ?? 0 : 0;
    const retryAfterMs = isTransportError(e) ? e.retryAfterMs : undefined;

    if (status === 401) {
      const err: OutboxError = { code: 'AUTH_REQUIRED', message: SYNC_MESSAGES.auth, http_status: 401 };
      await this.store.transaction(async (tx) => {
        await tx.setMeta({ authState: 'auth_required', lastError: err });
        for (const entry of batch) await this.touchPending(tx, entry);
      });
      return { stop: true, state: 'auth_required', message: SYNC_MESSAGES.auth };
    }
    if (status === 403) {
      const err: OutboxError = { code: 'FORBIDDEN', message: SYNC_MESSAGES.forbidden, http_status: 403 };
      await this.store.transaction(async (tx) => {
        for (const entry of batch) await this.markReview(tx, entry, err);
        await tx.setMeta({ lastError: err });
      });
      report.needsReview += batch.length;
      return { stop: true, state: 'error', message: SYNC_MESSAGES.forbidden };
    }
    const transient = status === 0 || status === 408 || status === 429 || status >= 500;
    if (transient) {
      const isNetwork = status === 0;
      const message = status === 429 ? SYNC_MESSAGES.rateLimited : isNetwork ? SYNC_MESSAGES.network : SYNC_MESSAGES.server;
      const err: OutboxError = { code: status === 429 ? 'RATE_LIMITED' : isNetwork ? 'NETWORK' : 'SERVER_ERROR', message, ...(status ? { http_status: status } : {}) };
      await this.store.transaction(async (tx) => {
        for (const entry of batch) {
          const delay = Math.max(this.backoffDelay(entry.attempts + 1), retryAfterMs ?? 0);
          await this.markRetry(tx, entry, err, delay, now);
        }
        await tx.setMeta({ lastError: err });
      });
      report.retryLater += batch.length;
      return { stop: true, state: isNetwork ? 'offline' : 'retrying', message };
    }
    // Otros 4xx: error de formato del lote → revisión (sin reintento infinito).
    const err: OutboxError = {
      code: `HTTP_${status}`,
      message: (isTransportError(e) && e.message) || `El servidor rechazó el envío (HTTP ${status}).`,
      http_status: status,
    };
    await this.store.transaction(async (tx) => {
      for (const entry of batch) await this.markReview(tx, entry, err);
      await tx.setMeta({ lastError: err });
    });
    report.needsReview += batch.length;
    return { stop: true, state: 'error', message: err.message };
  }

  private async forEachAffected(tx: LocalTx, entry: OutboxEntry, fn: (r: LocalRecord, isPrimary: boolean) => LocalRecord | null): Promise<void> {
    const affects = entry.affects?.length ? entry.affects : [{ entity: entry.entity, id: entry.entity_id }];
    for (const a of affects) {
      const r = await tx.getRecord(a.entity, a.id);
      if (!r) continue;
      const next = fn(r, a.entity === entry.entity && a.id === entry.entity_id);
      if (next) await tx.putRecord(next);
    }
  }

  private async markConfirmed(tx: LocalTx, entry: OutboxEntry, r: PushResult, now: number): Promise<void> {
    await tx.putOutboxEntry({ ...entry, status: 'confirmed', result: r, last_error: null, next_attempt_at: null, confirmed_at: new Date(now).toISOString() });
    await this.forEachAffected(tx, entry, (rec, primary) => {
      const pendingIds = rec.pending_operation_ids.filter((x) => x !== entry.operation_id);
      const clean = pendingIds.length === 0 && !rec.review;
      const serverVersion = primary && typeof r.server_version === 'number' ? r.server_version : rec.server_version;
      return {
        ...rec,
        pending_operation_ids: pendingIds,
        server_version: serverVersion,
        sync_status: rec.review ? 'needs_review' : clean ? 'backed_up' : rec.sync_status,
        server_data: clean ? null : rec.server_data ?? null,
      };
    });
  }

  private async markReview(tx: LocalTx, entry: OutboxEntry, err: OutboxError, r?: PushResult): Promise<OutboxEntry> {
    const updated: OutboxEntry = { ...entry, status: 'needs_review', last_error: err, result: r ?? entry.result, next_attempt_at: null };
    await tx.putOutboxEntry(updated);
    // Un `conflict` con versión significa que la entidad existe en el servidor: se registra esa
    // versión para que la corrección (nueva edición o reversa) use la base correcta.
    const conflictVersion = r?.status === 'conflict' && typeof r.server_version === 'number' ? r.server_version : null;
    await this.forEachAffected(tx, entry, (rec, primary) => ({
      ...rec,
      pending_operation_ids: rec.pending_operation_ids.filter((x) => x !== entry.operation_id),
      sync_status: 'needs_review',
      server_version: primary && conflictVersion !== null ? conflictVersion : rec.server_version,
      review: { operation_id: entry.operation_id, code: err.code, message: err.message, server_version: r?.server_version ?? null },
    }));
    return updated;
  }

  private async markRetry(tx: LocalTx, entry: OutboxEntry, err: OutboxError, delayMs: number, now: number): Promise<void> {
    await tx.putOutboxEntry({ ...entry, attempts: entry.attempts + 1, next_attempt_at: now + Math.max(1, delayMs), last_error: err });
    await this.touchPending(tx, entry);
  }

  /** «Guardado en este teléfono» → «Pendiente de enviar» tras un intento sin confirmar. */
  private async touchPending(tx: LocalTx, entry: OutboxEntry): Promise<void> {
    await this.forEachAffected(tx, entry, (rec) => (rec.sync_status === 'saved_local' ? { ...rec, sync_status: 'pending' } : null));
  }

  // ───────────────────────────── PULL ─────────────────────────────

  private async pullPhase(orgId: string, report: SyncReport): Promise<PushOutcome> {
    let meta: SyncMeta = await this.store.transaction((tx) => tx.getMeta());
    if (!meta.cursor) {
      const out = await this.doBootstrap(orgId, report);
      if (out.stop) return out;
    }
    let resyncs = report.resynced ? 1 : 0;
    for (let page = 0; page < this.cfg.maxPullPages; page++) {
      meta = await this.store.transaction((tx) => tx.getMeta());
      let resp;
      try {
        resp = await this.transport.pull(orgId, meta.cursor, this.cfg.pullLimit);
      } catch (e) {
        return this.handleReadError(e);
      }
      if ('resync_required' in resp && resp.resync_required) {
        if (resyncs >= 1) return { stop: true, state: 'error', message: SYNC_MESSAGES.resyncLoop };
        resyncs++;
        const out = await this.doBootstrap(orgId, report);
        if (out.stop) return out;
        continue;
      }
      const pageData = resp as PullPage;
      const changes = Array.isArray(pageData.changes) ? pageData.changes : [];
      await this.store.transaction(async (tx) => {
        for (const c of changes) await applyChange(tx, c);
        await tx.setMeta({ cursor: pageData.cursor });
      });
      report.pulled += changes.length;
      if (!pageData.has_more) break;
    }
    return { stop: false };
  }

  private async doBootstrap(orgId: string, report: SyncReport): Promise<PushOutcome> {
    let snap: BootstrapResponse;
    try {
      snap = await this.transport.bootstrap(orgId);
    } catch (e) {
      return this.handleReadError(e);
    }
    await this.store.transaction((tx) => applyBootstrap(tx, snap));
    report.resynced = true;
    return { stop: false };
  }

  private async handleReadError(e: unknown): Promise<PushOutcome> {
    const status = isTransportError(e) && e.kind === 'http' ? e.status ?? 0 : 0;
    if (status === 401) {
      const err: OutboxError = { code: 'AUTH_REQUIRED', message: SYNC_MESSAGES.auth, http_status: 401 };
      await this.store.transaction((tx) => tx.setMeta({ authState: 'auth_required', lastError: err }));
      return { stop: true, state: 'auth_required', message: SYNC_MESSAGES.auth };
    }
    if (status === 403) {
      const err: OutboxError = { code: 'FORBIDDEN', message: 'No tienes acceso a los datos de esta organización.', http_status: 403 };
      await this.store.transaction((tx) => tx.setMeta({ lastError: err }));
      return { stop: true, state: 'error', message: err.message };
    }
    const isNetwork = status === 0;
    const err: OutboxError = { code: isNetwork ? 'NETWORK' : 'SERVER_ERROR', message: isNetwork ? SYNC_MESSAGES.network : SYNC_MESSAGES.server, ...(status ? { http_status: status } : {}) };
    await this.store.transaction((tx) => tx.setMeta({ lastError: err }));
    return { stop: true, state: isNetwork ? 'offline' : 'retrying', message: err.message };
  }
}

/** Aplica un cambio del feed sin pisar registros con cambios locales (14.4). */
export async function applyChange(tx: LocalTx, change: Change): Promise<void> {
  const existing = await tx.getRecord(change.entity, change.entity_id);
  if (change.op === 'delete') {
    if (!existing) return;
    if (isLocallyModified(existing)) {
      await tx.putRecord({ ...existing, server_deleted: true, server_data: null });
    } else {
      await tx.deleteRecord(change.entity, change.entity_id);
    }
    return;
  }
  const data = (change.data ?? {}) as Record<string, unknown>;
  await upsertServerRow(tx, change.entity, change.entity_id, data, existing);
}

async function upsertServerRow(tx: LocalTx, entity: EntityName, id: string, data: Record<string, unknown>, existing: LocalRecord | null): Promise<void> {
  const version = versionOf(data);
  if (existing && isLocallyModified(existing)) {
    await tx.putRecord({ ...existing, server_data: data, server_version: version ?? existing.server_version, server_deleted: false });
    return;
  }
  // Conservar líneas embebidas de un documento creado localmente si el servidor no las incluye.
  const merged = existing && Array.isArray(existing.data.lines) && !('lines' in data) ? { ...data, lines: existing.data.lines } : data;
  await tx.putRecord({
    entity,
    id,
    data: merged,
    sync_status: 'backed_up',
    server_version: version ?? existing?.server_version ?? null,
    server_data: null,
    server_deleted: false,
    pending_operation_ids: [],
    review: null,
    updated_at_local: existing?.updated_at_local ?? new Date(0).toISOString(),
  });
}

function rowId(row: Record<string, unknown>): string | null {
  const id = row.id ?? row.code;
  return typeof id === 'string' && id ? id : null;
}

/**
 * Reemplaza la proyección confirmada por la instantánea (14.7) preservando outbox y registros con
 * cambios locales. Lo que el servidor ya no entrega no se resucita: los registros confirmados
 * ausentes se eliminan; los que tienen cambios locales se marcan `server_deleted` si alguna vez
 * existieron en el servidor.
 */
export async function applyBootstrap(tx: LocalTx, snap: BootstrapResponse): Promise<void> {
  const incoming = new Map<string, Map<string, Record<string, unknown>>>();
  for (const [entity, rows] of Object.entries(snap.snapshot ?? {})) {
    const m = new Map<string, Record<string, unknown>>();
    for (const row of Array.isArray(rows) ? rows : []) {
      const id = rowId(row);
      if (id) m.set(id, row);
    }
    incoming.set(entity, m);
  }
  for (const entity of await tx.listEntities()) {
    for (const rec of await tx.listRecords(entity)) {
      const fromServer = incoming.get(entity)?.get(rec.id);
      if (isLocallyModified(rec)) {
        if (!fromServer && rec.server_version !== null) await tx.putRecord({ ...rec, server_deleted: true, server_data: null });
      } else if (!fromServer) {
        await tx.deleteRecord(entity, rec.id);
      }
    }
  }
  for (const [entity, rows] of incoming) {
    for (const [id, row] of rows) {
      const existing = await tx.getRecord(entity, id);
      await upsertServerRow(tx, entity, id, row, existing);
    }
  }
  await tx.setMeta({ cursor: snap.cursor });
}
