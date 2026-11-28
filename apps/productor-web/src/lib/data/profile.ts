/**
 * Perfil comercial del proveedor (RF19–RF21). Lectura propia por Data API con columnas NOMBRADAS
 * (supplier_profiles oculta created_by: no se puede usar select('*')).
 *   from('supplier_profiles').select(PROFILE_COLUMNS)
 *   from('supplier_products').select(SUPPLIER_PRODUCT_COLUMNS + products(name))
 *   from('availability_listings').select(LISTING_COLUMNS)
 * Escritura (RPC, P-esc):
 *   rpc('upsert_supplier_profile', { p: { organization_id, …campos, base_version } })
 *   rpc('publish_supplier_profile', { p_organization_id }) / rpc('withdraw_supplier_profile', { p_organization_id })
 *   rpc('upsert_supplier_product', { p: { organization_id, id, product_id, variety, unit_codes, formats, declared_quality, status } })
 *   rpc('upsert_availability_listing', { p: { organization_id, id, supplier_product_id, quantity, unit_code, kind, available_from, available_until, note } })
 *   rpc('close_availability_listing', { p_id })
 */
import type { DB } from '../supabase/types';
import { fail, ok, type Result } from '../errors';

export const PROFILE_COLUMNS =
  'id, organization_id, trade_name, description, region, comuna, offers_pickup, offers_delivery, delivery_notes, capacity_note, verification_note, status, published_at, withdrawn_at, created_at, updated_at, version';

export const SUPPLIER_PRODUCT_COLUMNS =
  'id, supplier_profile_id, product_id, variety, unit_codes, formats, declared_quality, status, created_at, updated_at';

export const LISTING_COLUMNS =
  'id, supplier_product_id, quantity, unit_code, kind, available_from, available_until, note, status, created_at, updated_at';

export interface SupplierProfileRow {
  id: string;
  organization_id: string;
  trade_name: string;
  description: string | null;
  region: string | null;
  comuna: string | null;
  offers_pickup: boolean;
  offers_delivery: boolean;
  delivery_notes: string | null;
  capacity_note: string | null;
  verification_note: string;
  status: 'draft' | 'published' | 'withdrawn';
  published_at: string | null;
  withdrawn_at: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

export interface SupplierProductRow {
  id: string;
  supplier_profile_id: string;
  product_id: string;
  variety: string | null;
  unit_codes: string[];
  formats: string | null;
  declared_quality: string | null;
  status: 'active' | 'inactive';
  created_at: string;
  updated_at: string;
  products?: { name: string } | null;
}

export interface ListingRow {
  id: string;
  supplier_product_id: string;
  quantity: number | string;
  unit_code: string;
  kind: 'in_stock' | 'expected';
  available_from: string;
  available_until: string | null;
  note: string | null;
  status: 'active' | 'closed';
  created_at: string;
  updated_at: string;
}

export interface OwnProfile {
  profile: SupplierProfileRow | null;
  products: SupplierProductRow[];
  listings: ListingRow[];
}

export async function getOwnProfile(sb: DB, orgId: string): Promise<Result<OwnProfile>> {
  const prof = await sb.from('supplier_profiles').select(PROFILE_COLUMNS).eq('organization_id', orgId).maybeSingle();
  if (prof.error) return fail(prof.error);
  const profile = (prof.data ?? null) as unknown as SupplierProfileRow | null;
  if (!profile) return ok({ profile: null, products: [], listings: [] });
  const [prods, lists] = await Promise.all([
    sb.from('supplier_products').select(`${SUPPLIER_PRODUCT_COLUMNS}, products(name)`).eq('organization_id', orgId).order('created_at'),
    sb.from('availability_listings').select(LISTING_COLUMNS).eq('organization_id', orgId).order('status').order('available_from', { ascending: false }),
  ]);
  if (prods.error) return fail(prods.error);
  if (lists.error) return fail(lists.error);
  return ok({
    profile,
    products: (prods.data ?? []) as unknown as SupplierProductRow[],
    listings: (lists.data ?? []) as unknown as ListingRow[],
  });
}

export interface ProfileInput {
  trade_name: string;
  description: string | null;
  region: string | null;
  comuna: string | null;
  offers_pickup: boolean;
  offers_delivery: boolean;
  delivery_notes: string | null;
  capacity_note: string | null;
}

export async function upsertSupplierProfile(sb: DB, orgId: string, input: ProfileInput, baseVersion: number | null): Promise<Result<unknown>> {
  const p: Record<string, unknown> = { organization_id: orgId, ...input };
  if (baseVersion !== null) p.base_version = baseVersion;
  const { data, error } = await sb.rpc('upsert_supplier_profile', { p });
  if (error) return fail(error);
  return ok(data);
}

export async function publishSupplierProfile(sb: DB, orgId: string): Promise<Result<unknown>> {
  const { data, error } = await sb.rpc('publish_supplier_profile', { p_organization_id: orgId });
  if (error) return fail(error);
  return ok(data);
}

export async function withdrawSupplierProfile(sb: DB, orgId: string): Promise<Result<unknown>> {
  const { data, error } = await sb.rpc('withdraw_supplier_profile', { p_organization_id: orgId });
  if (error) return fail(error);
  return ok(data);
}

export interface SupplierProductInput {
  id: string;
  product_id: string;
  variety: string | null;
  unit_codes: string[];
  formats: string | null;
  declared_quality: string | null;
  status: 'active' | 'inactive';
}

export async function upsertSupplierProduct(sb: DB, orgId: string, input: SupplierProductInput): Promise<Result<unknown>> {
  const { data, error } = await sb.rpc('upsert_supplier_product', { p: { organization_id: orgId, ...input } });
  if (error) return fail(error);
  return ok(data);
}

export interface ListingInput {
  id: string;
  supplier_product_id: string;
  quantity: string;
  unit_code: string;
  kind: 'in_stock' | 'expected';
  available_from: string | null;
  available_until: string | null;
  note: string | null;
}

export async function upsertAvailabilityListing(sb: DB, orgId: string, input: ListingInput): Promise<Result<unknown>> {
  const { data, error } = await sb.rpc('upsert_availability_listing', { p: { organization_id: orgId, ...input } });
  if (error) return fail(error);
  return ok(data);
}

export async function closeAvailabilityListing(sb: DB, listingId: string): Promise<Result<unknown>> {
  const { data, error } = await sb.rpc('close_availability_listing', { p_id: listingId });
  if (error) return fail(error);
  return ok(data);
}
