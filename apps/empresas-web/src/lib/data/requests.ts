import { getSupabase } from '../supabase/server';
import { callRpc } from './rpc';
import type { OffersForRequest, Order, PurchaseRequest } from './types';

export interface CreateRequestInput {
  buyer_organization_id: string;
  id: string;
  product_id: string;
  variety?: string | null;
  quantity: string;
  unit_code: string;
  quality?: string | null;
  destination_region?: string | null;
  destination_comuna?: string | null;
  window_start?: string | null;
  window_end?: string | null;
  expires_at: string;
  payment_terms?: string | null;
  logistics: 'pickup' | 'delivery' | 'either';
  notes?: string | null;
  audience: 'open' | 'direct';
  target_supplier_profile_id?: string | null;
  status: 'published' | 'draft';
}

/** rpc('create_purchase_request', { p }) — id generado en cliente: reenviar devuelve duplicate:true. */
export async function createPurchaseRequest(input: CreateRequestInput): Promise<PurchaseRequest> {
  const supabase = await getSupabase();
  const p: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) if (v !== undefined && v !== null && v !== '') p[k] = v;
  return callRpc<PurchaseRequest>(supabase, 'create_purchase_request', { p });
}

/** rpc('get_purchase_request', { p_id }) → solicitud + viewer. */
export async function getPurchaseRequest(id: string): Promise<PurchaseRequest & { viewer: string }> {
  const supabase = await getSupabase();
  return callRpc(supabase, 'get_purchase_request', { p_id: id });
}

/** rpc('publish_purchase_request', { p_id }) — borrador → enviada. */
export async function publishPurchaseRequest(id: string): Promise<PurchaseRequest> {
  const supabase = await getSupabase();
  return callRpc(supabase, 'publish_purchase_request', { p_id: id });
}

/** rpc('cancel_purchase_request', { p_id }) — rechaza ofertas pendientes. */
export async function cancelPurchaseRequest(id: string): Promise<PurchaseRequest> {
  const supabase = await getSupabase();
  return callRpc(supabase, 'cancel_purchase_request', { p_id: id });
}

/** rpc('list_offers_for_request', { p_request_id }) — comprador titular ve todas las ofertas no borrador. */
export async function listOffersForRequest(requestId: string): Promise<OffersForRequest> {
  const supabase = await getSupabase();
  return callRpc<OffersForRequest>(supabase, 'list_offers_for_request', { p_request_id: requestId });
}

/** rpc('select_offer', { p_offer_id, p_confirm_hours }) → pedido awaiting_supplier (idempotente). */
export async function selectOffer(offerId: string, confirmHours: number): Promise<Order> {
  const supabase = await getSupabase();
  return callRpc<Order>(supabase, 'select_offer', { p_offer_id: offerId, p_confirm_hours: confirmHours });
}
