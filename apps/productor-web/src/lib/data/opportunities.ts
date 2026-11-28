/**
 * Oportunidades: solicitudes de compra visibles para el proveedor y sus ofertas (RF10–RF11).
 *   rpc('list_requests_for_supplier', { p_organization_id }) → { items: [solicitud + is_direct_to_me + my_offer] }
 *   rpc('get_purchase_request', { p_id }) → solicitud + viewer + my_offer
 *   rpc('submit_offer', { p: { id (cliente), supplier_organization_id, request_id, quantity, unit_code,
 *        unit_price_clp, includes_transport, tax_treatment, delivery_date, valid_until, quality, terms } })
 *   rpc('withdraw_offer', { p_offer_id })
 *   from('offers').select(OFFER_COLUMNS)   (columnas NOMBRADAS: offers oculta created_by)
 */
import type { DB } from '../supabase/types';
import { fail, ok, type Result } from '../errors';

export interface OfferJson {
  id: string;
  request_id: string;
  supplier_organization_id: string;
  supplier_trade_name: string | null;
  quantity: string;
  unit_code: string;
  unit_price_clp: string;
  total_clp: number;
  includes_transport: boolean;
  tax_treatment: 'included' | 'excluded' | 'not_specified';
  delivery_date: string | null;
  valid_until: string | null;
  quality: string | null;
  terms: string | null;
  status: 'draft' | 'submitted' | 'selected' | 'rejected' | 'withdrawn' | 'expired';
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
  duplicate?: boolean;
}

export interface RequestJson {
  id: string;
  buyer_organization_id: string;
  buyer_trade_name: string | null;
  product_id: string;
  product_name: string;
  variety: string | null;
  quantity: string;
  remaining_quantity: string;
  unit_code: string;
  quality: string | null;
  destination_region: string | null;
  destination_comuna: string | null;
  window_start: string | null;
  window_end: string | null;
  expires_at: string;
  payment_terms: string | null;
  logistics: 'pickup' | 'delivery' | 'either';
  notes: string | null;
  audience: 'open' | 'direct';
  target_supplier_organization_id: string | null;
  target_supplier_trade_name: string | null;
  status: 'draft' | 'published' | 'closed' | 'expired' | 'cancelled';
  published_at: string | null;
  created_at: string;
  updated_at: string;
  is_direct_to_me?: boolean;
  my_offer?: OfferJson | null;
  viewer?: 'buyer' | 'supplier';
}

export async function listRequestsForSupplier(sb: DB, orgId: string): Promise<Result<RequestJson[]>> {
  const { data, error } = await sb.rpc('list_requests_for_supplier', { p_organization_id: orgId });
  if (error) return fail(error);
  const items = (data as { items?: RequestJson[] })?.items;
  return ok(Array.isArray(items) ? items : []);
}

export async function getPurchaseRequest(sb: DB, requestId: string): Promise<Result<RequestJson>> {
  const { data, error } = await sb.rpc('get_purchase_request', { p_id: requestId });
  if (error) return fail(error);
  return ok(data as RequestJson);
}

export const OFFER_COLUMNS =
  'id, request_id, supplier_organization_id, quantity, unit_code, unit_price_clp, includes_transport, tax_treatment, delivery_date, valid_until, quality, terms, status, submitted_at, created_at, updated_at';

export interface OfferRow {
  id: string;
  request_id: string;
  supplier_organization_id: string;
  quantity: number | string;
  unit_code: string;
  unit_price_clp: number | string;
  includes_transport: boolean;
  tax_treatment: string;
  delivery_date: string | null;
  valid_until: string | null;
  quality: string | null;
  terms: string | null;
  status: OfferJson['status'];
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Estado efectivo (igual que offer_effective_status del servidor: enviada con vigencia vencida → vencida). */
export function effectiveOfferStatus(o: Pick<OfferRow, 'status' | 'valid_until'>, now = new Date()): OfferJson['status'] {
  if (o.status === 'submitted' && o.valid_until && new Date(o.valid_until).getTime() <= now.getTime()) return 'expired';
  return o.status;
}

export async function listMyOffers(sb: DB, orgId: string): Promise<Result<OfferRow[]>> {
  const { data, error } = await sb
    .from('offers')
    .select(OFFER_COLUMNS)
    .eq('supplier_organization_id', orgId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) return fail(error);
  return ok((data ?? []) as unknown as OfferRow[]);
}

export interface OfferInput {
  id: string;
  request_id: string;
  quantity: string;
  unit_code: string;
  unit_price_clp: string;
  includes_transport: boolean;
  tax_treatment: 'included' | 'excluded' | 'not_specified';
  delivery_date: string | null;
  valid_until: string | null;
  quality: string | null;
  terms: string | null;
}

export async function submitOffer(sb: DB, orgId: string, input: OfferInput): Promise<Result<OfferJson>> {
  const { data, error } = await sb.rpc('submit_offer', { p: { ...input, supplier_organization_id: orgId, status: 'submitted' } });
  if (error) return fail(error);
  return ok(data as OfferJson);
}

export async function withdrawOffer(sb: DB, offerId: string): Promise<Result<OfferJson>> {
  const { data, error } = await sb.rpc('withdraw_offer', { p_offer_id: offerId });
  if (error) return fail(error);
  return ok(data as OfferJson);
}
