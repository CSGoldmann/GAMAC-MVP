/**
 * Contactos privados (RF03). Nunca se publican.
 * Lectura: from('contacts').select(CONTACT_COLUMNS).is('deleted_at', null)  |  .in('id', ids) (incluye eliminados, para conflictos)
 * Escritura: sync_push comando upsert_contact { name, phone?, notes? } con base_version (0 = crear).
 */
import type { DB } from '../supabase/types';
import { fail, ok, type Result } from '../errors';

export const CONTACT_COLUMNS = 'id, name, phone, notes, version, deleted_at, created_at_server, updated_at_server';

export interface ContactRow {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  version: number;
  deleted_at: string | null;
  created_at_server: string;
  updated_at_server: string | null;
}

export async function listContacts(sb: DB, orgId: string): Promise<Result<ContactRow[]>> {
  const { data, error } = await sb
    .from('contacts')
    .select(CONTACT_COLUMNS)
    .eq('organization_id', orgId)
    .is('deleted_at', null)
    .order('name')
    .limit(1000);
  if (error) return fail(error);
  return ok((data ?? []) as unknown as ContactRow[]);
}

/** Contactos por id, incluidos los eliminados (para resolver conflictos de versión). */
export async function getContactsByIds(sb: DB, orgId: string, ids: string[]): Promise<Result<Map<string, ContactRow>>> {
  if (ids.length === 0) return ok(new Map());
  const { data, error } = await sb.from('contacts').select(CONTACT_COLUMNS).eq('organization_id', orgId).in('id', ids);
  if (error) return fail(error);
  return ok(new Map(((data ?? []) as unknown as ContactRow[]).map((c) => [c.id, c])));
}
