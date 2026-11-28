/**
 * Formas de respuesta de las RPC usadas por el portal de empresas (contracts/rpc.md y
 * supabase/migrations/20261126000400_marketplace.sql). Solo campos comerciales autorizados.
 * Decimales (cantidades, precios unitarios) como cadena; importes CLP como número entero.
 */

export interface ContextOrganization {
  organization_id: string;
  name: string;
  kind: 'producer' | 'buyer';
  role: string;
  region: string | null;
  comuna: string | null;
  timezone: string;
  inventory_enabled: boolean;
  is_demo: boolean;
  supplier_profile_id: string | null;
  supplier_profile_status: string | null;
}

export interface MyContext {
  user: { id: string; email?: string | null; full_name?: string | null };
  organizations: ContextOrganization[];
}

export interface Product {
  id: string;
  name: string;
  synonyms: string[] | null;
  category: string | null;
}

export interface SupplierProduct {
  supplier_product_id: string;
  product_id: string;
  product_name: string;
  variety: string | null;
  unit_codes: string[];
  formats: string | null;
  declared_quality: string | null;
  status: string;
  updated_at: string;
}

export interface AvailabilityListing {
  listing_id: string;
  supplier_product_id: string;
  product_id: string;
  product_name: string;
  variety: string | null;
  quantity: string;
  unit_code: string;
  unit_name: string;
  kind: 'in_stock' | 'expected';
  kind_label: string;
  is_estimate: boolean;
  available_from: string | null;
  available_until: string | null;
  note: string | null;
  status: string;
  updated_at: string;
}

export interface SupplierProfile {
  supplier_profile_id: string;
  organization_id: string;
  trade_name: string;
  description: string | null;
  region: string | null;
  comuna: string | null;
  offers_pickup: boolean;
  offers_delivery: boolean;
  delivery_notes: string | null;
  capacity_note: string | null;
  verification_note: string | null;
  status: string;
  published_at: string | null;
  updated_at: string;
  version: number;
}

export interface SupplierCard extends SupplierProfile {
  products: SupplierProduct[];
  availability: AvailabilityListing[];
  has_availability: boolean;
  has_in_stock: boolean;
  is_favorite: boolean;
}

export interface SearchResult {
  items: SupplierCard[];
  next_offset: number | null;
}

export interface SearchFilters {
  q?: string;
  product_id?: string;
  region?: string;
  comuna?: string;
  available_from?: string;
  available_to?: string;
  unit_code?: string;
  min_quantity?: string;
  logistics?: 'pickup' | 'delivery';
  only_available?: boolean;
  limit?: number;
  offset?: number;
}

export type FavoriteItem =
  | (SupplierProfile & { available: true; has_availability: boolean; favorited_at: string })
  | { supplier_profile_id: string; available: false; message: string; favorited_at: string };

export type RequestStatus = 'draft' | 'published' | 'closed' | 'expired' | 'cancelled';

export interface PurchaseRequest {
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
  status: RequestStatus;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  offers_count?: number;
  orders_count?: number;
  duplicate?: boolean;
}

export interface Offer {
  id: string;
  request_id: string;
  supplier_organization_id: string;
  supplier_profile_id: string | null;
  /** Estado de la ficha del proveedor; supplier_available=false → ficha retirada (no enlazar). */
  supplier_profile_status?: 'draft' | 'published' | 'withdrawn' | null;
  supplier_available?: boolean;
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
}

export interface OffersForRequest {
  viewer: 'buyer';
  request: PurchaseRequest;
  items: Offer[];
  comparison_note: string;
}

export type OrderStatus = 'awaiting_supplier' | 'confirmed' | 'delivered' | 'completed' | 'cancelled' | 'disputed';

export interface DeliveryEvent {
  id: string;
  kind: 'delivered' | 'received' | 'discrepancy' | 'note';
  actor_organization_id: string;
  actor_side: 'supplier' | 'buyer';
  quantity_delivered: string | null;
  quantity_accepted: string | null;
  note: string | null;
  created_at: string;
}

export interface TermsSnapshot {
  captured_at?: string;
  product_name?: string;
  variety?: string | null;
  quantity?: string;
  unit_code?: string;
  unit_price_clp?: string;
  includes_transport?: boolean;
  tax_treatment?: string;
  delivery_date?: string | null;
  offer_quality?: string | null;
  offer_terms?: string | null;
  request_quality?: string | null;
  payment_terms?: string | null;
  logistics?: string;
  destination_region?: string | null;
  destination_comuna?: string | null;
  window_start?: string | null;
  window_end?: string | null;
}

export interface Order {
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
  terms_snapshot: TermsSnapshot | null;
  status: OrderStatus;
  confirm_deadline: string | null;
  confirmed_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancelled_reason: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  delivery_events: DeliveryEvent[];
  duplicate?: boolean;
}

export interface BuyerDashboard {
  organization_id: string;
  trade_name: string | null;
  requests: PurchaseRequest[];
  open_requests_count: number;
  /** Ofertas vigentes de solicitudes vigentes (estado efectivo). */
  offers_received_count: number;
  orders_by_status: Partial<Record<OrderStatus, number>>;
  /** Pedidos awaiting_supplier con plazo de confirmación vencido. */
  awaiting_supplier_overdue_count?: number;
  recent_orders: Order[];
  favorites_count: number;
}

export interface BuyerProfile {
  organization_id: string;
  trade_name: string;
  business_type: string | null;
  region: string | null;
  comuna: string | null;
  contact_person: string | null;
  delivery_preferences: string | null;
  updated_at: string;
}
