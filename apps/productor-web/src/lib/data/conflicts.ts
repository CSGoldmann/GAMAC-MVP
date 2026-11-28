/**
 * «Requiere revisión»: conflictos de sincronización (spec 14).
 * Lectura: from('sync_conflicts').select(CONFLICT_COLUMNS)   (RLS: miembros)
 * Resolución: rpc('resolve_sync_conflict', { p_conflict_id, p_resolution })
 *   p_resolution ∈ kept_server | kept_local | merged | discarded | corrected (solo marca el conflicto;
 *   conservar la versión local exige un upsert_contact NUEVO con base_version = server_version).
 * Un abono en revisión se descarta con sync_push reverse_settlement (resuelve su conflicto en el servidor).
 */
import type { DB } from '../supabase/types';
import { fail, ok, type Result } from '../errors';

export const CONFLICT_COLUMNS =
  'id, operation_id, conflict_kind, entity, entity_id, base_version, server_version, local_payload, server_payload, status, resolution, resolved_at, created_at';

export type Resolution = 'kept_server' | 'kept_local' | 'merged' | 'discarded' | 'corrected';

export interface ConflictRow {
  id: string;
  operation_id: string | null;
  conflict_kind: 'version_conflict' | 'settlement_exceeds_balance';
  entity: string;
  entity_id: string;
  base_version: number | null;
  server_version: number | null;
  local_payload: Record<string, unknown> | null;
  server_payload: Record<string, unknown> | null;
  status: 'open' | 'resolved';
  resolution: string | null;
  resolved_at: string | null;
  created_at: string;
}

export async function listConflicts(sb: DB, orgId: string, status: 'open' | 'resolved'): Promise<Result<ConflictRow[]>> {
  const { data, error } = await sb
    .from('sync_conflicts')
    .select(CONFLICT_COLUMNS)
    .eq('organization_id', orgId)
    .eq('status', status)
    .order('created_at', { ascending: false })
    .limit(status === 'open' ? 200 : 20);
  if (error) return fail(error);
  return ok((data ?? []) as unknown as ConflictRow[]);
}

export async function countOpenConflicts(sb: DB, orgId: string): Promise<number> {
  const { count, error } = await sb
    .from('sync_conflicts')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', orgId)
    .eq('status', 'open');
  return error ? 0 : (count ?? 0);
}

export async function resolveConflict(sb: DB, conflictId: string, resolution: Resolution): Promise<Result<unknown>> {
  const { data, error } = await sb.rpc('resolve_sync_conflict', { p_conflict_id: conflictId, p_resolution: resolution });
  if (error) return fail(error);
  return ok(data);
}
