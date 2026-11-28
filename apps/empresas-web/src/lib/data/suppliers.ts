import { getSupabase } from '../supabase/server';
import { callRpc } from './rpc';
import type { FavoriteItem, SearchFilters, SearchResult, SupplierCard } from './types';
import type { DirectoryZone } from '../zones';

/**
 * Directorio (RF20). rpc('search_suppliers', { p_filters }) — solo fichas publicadas y su
 * proyección comercial. Nunca consulta tablas del cuaderno, inventario ni contactos.
 */
export async function searchSuppliers(filters: SearchFilters): Promise<SearchResult> {
  const supabase = await getSupabase();
  const p_filters: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(filters)) {
    if (v === undefined || v === '' || v === false) continue;
    p_filters[k] = v;
  }
  return callRpc<SearchResult>(supabase, 'search_suppliers', { p_filters });
}

/** Ficha (RF21). rpc('get_supplier', { p_supplier_profile_id }) → NOT_FOUND si no está publicada. */
export async function getSupplier(supplierProfileId: string): Promise<SupplierCard> {
  const supabase = await getSupabase();
  return callRpc<SupplierCard>(supabase, 'get_supplier', { p_supplier_profile_id: supplierProfileId });
}

/** Favoritos (RF22). rpc('set_supplier_favorite', …) idempotente. */
export async function setSupplierFavorite(buyerOrgId: string, supplierProfileId: string, favorite: boolean) {
  const supabase = await getSupabase();
  return callRpc<{ supplier_profile_id: string; favorite: boolean }>(supabase, 'set_supplier_favorite', {
    p_buyer_organization_id: buyerOrgId,
    p_supplier_profile_id: supplierProfileId,
    p_favorite: favorite,
  });
}

/** rpc('list_supplier_favorites', { p_buyer_organization_id }) — retirados llegan como available:false. */
export async function listSupplierFavorites(buyerOrgId: string): Promise<FavoriteItem[]> {
  const supabase = await getSupabase();
  const r = await callRpc<{ items: FavoriteItem[] }>(supabase, 'list_supplier_favorites', {
    p_buyer_organization_id: buyerOrgId,
  });
  return r.items ?? [];
}

/**
 * Región/comuna de las fichas publicadas, para ofrecer sugerencias y normalizar el filtro de comuna
 * (EW-01). Se recorre search_suppliers sin filtros, de a 50 y con tope de páginas (escala de
 * demostración); si una comuna no alcanza a listarse, el servidor igual la compara normalizada.
 * Solo usa campos ya públicos del directorio.
 */
export async function listDirectoryZones(maxPages = 4): Promise<DirectoryZone[]> {
  const supabase = await getSupabase();
  const zones: DirectoryZone[] = [];
  let offset: number | null = 0;
  for (let page = 0; page < maxPages && offset !== null; page++) {
    const p_filters: Record<string, unknown> = { limit: 50 };
    if (offset) p_filters.offset = offset;
    const res: SearchResult = await callRpc<SearchResult>(supabase, 'search_suppliers', { p_filters });
    for (const it of res.items) if (it.comuna) zones.push({ region: it.region ?? null, comuna: it.comuna });
    offset = res.next_offset;
  }
  return zones;
}
