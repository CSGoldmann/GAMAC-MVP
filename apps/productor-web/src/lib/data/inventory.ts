/**
 * Inventario P1 mínimo (D08, spec 9.5). Solo si organizations.inventory_enabled.
 * Lectura: rpc('inventory_balance', { p_organization_id }) → { inventory_enabled, items[] }
 *          from('stock_movements').select(MOVEMENT_COLUMNS + products(name))
 * Escritura: sync_push record_harvest / record_stock_movement.
 */
import type { DB } from '../supabase/types';
import { fail, ok, type Result } from '../errors';

export interface InventoryItem {
  product_id: string;
  product_name: string;
  unit_code: string;
  on_hand: string;
  reserved: string;
  available: string;
  discrepancy: boolean;
}

export interface InventoryBalance {
  organization_id: string;
  inventory_enabled: boolean;
  items: InventoryItem[];
}

export const MOVEMENT_COLUMNS = 'id, product_id, lot_id, kind, quantity, unit_code, source_type, source_id, occurred_on, note, created_at_server';

export interface MovementRow {
  id: string;
  product_id: string;
  lot_id: string | null;
  kind: string;
  quantity: number | string;
  unit_code: string;
  source_type: string;
  source_id: string | null;
  occurred_on: string;
  note: string | null;
  created_at_server: string;
  products?: { name: string } | null;
}

export async function getInventoryBalance(sb: DB, orgId: string): Promise<Result<InventoryBalance>> {
  const { data, error } = await sb.rpc('inventory_balance', { p_organization_id: orgId });
  if (error) return fail(error);
  const r = data as InventoryBalance;
  return ok({ ...r, items: Array.isArray(r.items) ? r.items : [] });
}

export async function recentMovements(sb: DB, orgId: string, limit = 30): Promise<Result<MovementRow[]>> {
  const { data, error } = await sb
    .from('stock_movements')
    .select(`${MOVEMENT_COLUMNS}, products(name)`)
    .eq('organization_id', orgId)
    .order('occurred_on', { ascending: false })
    .order('created_at_server', { ascending: false })
    .limit(limit);
  if (error) return fail(error);
  return ok((data ?? []) as unknown as MovementRow[]);
}
