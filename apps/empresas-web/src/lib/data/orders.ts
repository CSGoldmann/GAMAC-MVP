import { getSupabase } from '../supabase/server';
import { RpcError, callRpc } from './rpc';
import type { Order } from './types';

/** rpc('list_orders', { p_organization_id }) — pedidos del lado comprador. */
export async function listOrders(buyerOrgId: string): Promise<Order[]> {
  const supabase = await getSupabase();
  const r = await callRpc<{ items: Order[] }>(supabase, 'list_orders', { p_organization_id: buyerOrgId });
  return r.items ?? [];
}

/**
 * Un pedido: rpc('get_order', { p_order_id }). NOT_FOUND (no existe o no es de una organización del usuario)
 * → null. Además se exige que sea un pedido de la organización compradora activa.
 */
export async function getOrder(buyerOrgId: string, orderId: string): Promise<Order | null> {
  const supabase = await getSupabase();
  try {
    const o = await callRpc<Order & { buyer_organization_id?: string }>(supabase, 'get_order', { p_order_id: orderId });
    return o && o.buyer_organization_id === buyerOrgId ? o : null;
  } catch (e) {
    if (e instanceof RpcError && e.code === 'NOT_FOUND') return null;
    throw e;
  }
}

export interface DeliveryEventInput {
  kind: 'received' | 'discrepancy' | 'note';
  quantity_delivered?: string;
  quantity_accepted?: string;
  note?: string;
}

/** rpc('record_delivery_event', { p_order_id, p }) — el comprador registra recepción, discrepancia o nota. */
export async function recordDeliveryEvent(orderId: string, input: DeliveryEventInput) {
  const supabase = await getSupabase();
  const p: Record<string, unknown> = { kind: input.kind };
  if (input.quantity_delivered) p.quantity_delivered = input.quantity_delivered;
  if (input.quantity_accepted) p.quantity_accepted = input.quantity_accepted;
  if (input.note) p.note = input.note;
  return callRpc<{ event_id: string; order: Order }>(supabase, 'record_delivery_event', { p_order_id: orderId, p });
}

/** rpc('cancel_order', { p_order_id, p_reason }) — conserva autor y motivo. */
export async function cancelOrder(orderId: string, reason: string): Promise<Order> {
  const supabase = await getSupabase();
  return callRpc<Order>(supabase, 'cancel_order', { p_order_id: orderId, p_reason: reason });
}
