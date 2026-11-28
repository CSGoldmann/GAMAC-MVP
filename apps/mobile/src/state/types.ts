/** Tipos de datos descargados (respuestas de RPC tal como las documenta contracts/rpc.md). */

export interface MyContextOrg {
  organization_id: string;
  name: string;
  kind: 'producer' | 'buyer';
  role: string;
  region: string | null;
  comuna: string | null;
  timezone: string | null;
  inventory_enabled: boolean;
  is_demo: boolean;
  supplier_profile_id: string | null;
  supplier_profile_status: string | null;
}

export interface MyContext {
  user: { id: string; email: string | null; full_name: string | null };
  organizations: MyContextOrg[];
}

export interface Cached<T> {
  downloaded_at: string;
  organization_id: string | null;
  data: T;
}

/** Solicitud vista por el proveedor (list_requests_for_supplier). */
export interface SupplierRequest {
  id: string;
  buyer_organization_id: string;
  buyer_trade_name: string | null;
  product_id: string;
  product_name: string | null;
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
  logistics: 'pickup' | 'delivery' | 'either' | null;
  notes: string | null;
  audience: 'open' | 'direct';
  status: string;
  is_direct_to_me?: boolean;
  my_offer?: Offer | null;
}

export interface Offer {
  id: string;
  request_id: string;
  quantity: string;
  unit_code: string;
  unit_price_clp: string;
  total_clp: number | null;
  includes_transport: boolean;
  tax_treatment: string;
  delivery_date: string | null;
  valid_until: string | null;
  quality: string | null;
  terms: string | null;
  status: string;
  submitted_at?: string | null;
  updated_at?: string | null;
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
  product_name: string | null;
  quantity: string;
  unit_code: string;
  unit_price_clp: string;
  total_clp: number;
  status: string;
  confirm_deadline: string | null;
  confirmed_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancelled_reason: string | null;
  created_at: string;
  updated_at: string | null;
  reservation_status?: string | null;
  sale_document_id?: string | null;
}

/** Borrador local de oferta (14.5 / CA13 / CA16). Nunca se considera enviado. */
export interface OfferDraft {
  id: string;
  request_id: string;
  organization_id: string;
  quantity: string;
  unit_code: string;
  unit_price_text: string;
  includes_transport: boolean;
  tax_treatment: 'included' | 'excluded' | 'not_specified';
  delivery_date: string;
  valid_until: string;
  quality: string;
  terms: string;
  saved_at: string;
  /** Último intento de publicación (texto legible). */
  last_attempt?: { at: string; ok: boolean; message: string } | null;
  /** Estado en el servidor cuando ya se publicó. */
  server_status?: string | null;
}

export const KV = {
  owner: 'session_owner',
  lastValidation: 'last_online_validation_at',
  context: 'my_context',
  orgInfo: 'org_info',
  catalogAt: 'catalog_downloaded_at',
  opportunities: 'opportunities',
  orders: 'orders',
  offerDrafts: 'offer_drafts',
  formDraft: (name: string) => `form_draft:${name}`,
} as const;
