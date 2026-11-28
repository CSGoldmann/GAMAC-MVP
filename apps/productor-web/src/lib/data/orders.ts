/**
 * Pedidos y entregas (RF12). «Entregado» no significa «cobrado».
 *   rpc('list_orders', { p_organization_id }) → { items: [pedido] }  (lado proveedor: + reservation_status, sale_document_id)
 *   rpc('get_order', { p_order_id }) → pedido (NOT_FOUND si no es de una organización del usuario)
 *   rpc('confirm_order', { p_order_id }) → pedido + stock_reserved
 *   rpc('record_delivery_event', { p_order_id, p: { kind, quantity_delivered?, quantity_accepted?, note? } })
 *   rpc('complete_order', { p_order_id }) → { order, document_id, duplicate }   (genera UNA venta)
 *   rpc('cancel_order', { p_order_id, p_reason })
 */
import type { DB } from '../supabase/types';
import { fail, ok, type Result } from '../errors';

export interface DeliveryEventJson {
  id: string;
  kind: 'delivered' | 'received' | 'discrepancy' | 'note';
  actor_organization_id: string;
  actor_side: 'supplier' | 'buyer';
  quantity_delivered: string | null;
  quantity_accepted: string | null;
  note: string | null;
  created_at: string;
}

export interface OrderJson {
  id: string;
  request_id: string;
  offer_id: string;
  buyer_organization_id: string;
  buyer_trade_name: string | null;
  supplier_organization_id: string;
  supplier_trade_name: string | null;
  product_id: string;
  product_name: string;
  quantity: string;
  unit_code: string;
  unit_price_clp: string;
  total_clp: number;
  terms_snapshot: Record<string, unknown> | null;
  status: 'awaiting_supplier' | 'confirmed' | 'delivered' | 'completed' | 'cancelled' | 'disputed';
  confirm_deadline: string | null;
  confirmed_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancelled_reason: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  delivery_events: DeliveryEventJson[];
  reservation_status?: 'active' | 'consumed' | 'released' | null;
  sale_document_id?: string | null;
  stock_reserved?: boolean;
}

export async function listOrders(sb: DB, orgId: string): Promise<Result<OrderJson[]>> {
  const { data, error } = await sb.rpc('list_orders', { p_organization_id: orgId });
  if (error) return fail(error);
  const items = (data as { items?: OrderJson[] })?.items;
  return ok(Array.isArray(items) ? items : []);
}

/**
 * Un pedido por id (rpc get_order). Devuelve null si no existe, si no es de las organizaciones del usuario o si
 * no es un pedido de `orgId` como proveedor (la página no muestra pedidos de otra organización activa).
 */
export async function getOrder(sb: DB, orgId: string, orderId: string): Promise<Result<OrderJson | null>> {
  const { data, error } = await sb.rpc('get_order', { p_order_id: orderId });
  if (error) {
    const r = fail<OrderJson | null>(error);
    return !r.ok && r.error.code === 'NOT_FOUND' ? ok(null) : r;
  }
  const o = data as OrderJson | null;
  return ok(o && o.supplier_organization_id === orgId ? o : null);
}

export async function confirmOrder(sb: DB, orderId: string): Promise<Result<OrderJson>> {
  const { data, error } = await sb.rpc('confirm_order', { p_order_id: orderId });
  if (error) return fail(error);
  return ok(data as OrderJson);
}

export interface DeliveryEventInput {
  kind: 'delivered' | 'discrepancy' | 'note';
  quantity_delivered?: string | null;
  note?: string | null;
}

export async function recordDeliveryEvent(sb: DB, orderId: string, input: DeliveryEventInput): Promise<Result<{ event_id: string; order: OrderJson }>> {
  const p: Record<string, unknown> = { kind: input.kind };
  if (input.quantity_delivered) p.quantity_delivered = input.quantity_delivered;
  if (input.note) p.note = input.note;
  const { data, error } = await sb.rpc('record_delivery_event', { p_order_id: orderId, p });
  if (error) return fail(error);
  return ok(data as { event_id: string; order: OrderJson });
}

export async function completeOrder(sb: DB, orderId: string): Promise<Result<{ order: OrderJson; document_id: string; duplicate: boolean }>> {
  const { data, error } = await sb.rpc('complete_order', { p_order_id: orderId });
  if (error) return fail(error);
  return ok(data as { order: OrderJson; document_id: string; duplicate: boolean });
}

export async function cancelOrder(sb: DB, orderId: string, reason: string): Promise<Result<OrderJson>> {
  const { data, error } = await sb.rpc('cancel_order', { p_order_id: orderId, p_reason: reason });
  if (error) return fail(error);
  return ok(data as OrderJson);
}
