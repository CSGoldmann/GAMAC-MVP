/**
 * «Comprar y vender» en la app: oportunidades y pedidos descargados (copia local con fecha) y
 * publicación de ofertas SOLO en línea (CA13, CA16). Sin dependencias de React Native.
 *
 * RPC usadas (contracts/rpc.md §5–6):
 *  - list_requests_for_supplier(p_organization_id) → { items: [solicitud + is_direct_to_me + my_offer] }
 *  - submit_offer(p) → oferta (idempotente por p.id, generado en el teléfono)
 *  - list_orders(p_organization_id) → { items: [pedido] }
 */

import { lineTotalClp, formatCLP } from '../domain';
import type { KeyValueStore } from '../storage/types';
import { KV, type Cached, type Offer, type OfferDraft, type Order, type SupplierRequest } from '../state/types';
import { marketMessage, type PostgrestLikeError } from './rpcErrors';

interface RpcResult {
  data: unknown;
  error: PostgrestLikeError | null;
  status: number;
}

export interface MarketClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<RpcResult>;
}

export type MarketResult<T> = { ok: true; value: T } | { ok: false; message: string; code: string | null; status: number | null };

export const MARKET_TIMEOUT_MS = 15_000;

async function call<T>(client: MarketClient, fn: string, args: Record<string, unknown>, timeoutMs: number = MARKET_TIMEOUT_MS): Promise<MarketResult<T>> {
  let res: RpcResult;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error('timeout'));
      }, timeoutMs);
    });
    res = await Promise.race([Promise.resolve(client.rpc(fn, args)), timeout]);
  } catch {
    return timedOut
      ? { ok: false, message: 'El servidor no respondió a tiempo. Puedes reintentar: no se duplica.', code: 'TIMEOUT', status: 0 }
      : { ok: false, message: 'Sin conexión con el servidor. No se envió nada.', code: 'NETWORK', status: 0 };
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (res.error) {
    const head = (res.error.hint ?? res.error.message ?? '').split(':')[0]?.trim() ?? '';
    return { ok: false, message: marketMessage(res.error, res.status), code: /^[A-Z][A-Z0-9_]+$/.test(head) ? head : null, status: res.status ?? null };
  }
  return { ok: true, value: res.data as T };
}

/** Descarga oportunidades y las guarda con su fecha de descarga. */
export async function downloadOpportunities(client: MarketClient, kv: KeyValueStore, organizationId: string): Promise<MarketResult<Cached<SupplierRequest[]>>> {
  const r = await call<{ items?: SupplierRequest[] }>(client, 'list_requests_for_supplier', { p_organization_id: organizationId });
  if (!r.ok) return r;
  const cached: Cached<SupplierRequest[]> = { downloaded_at: new Date().toISOString(), organization_id: organizationId, data: Array.isArray(r.value?.items) ? r.value.items : [] };
  await kv.set(KV.opportunities, cached);
  return { ok: true, value: cached };
}

/** Descarga los pedidos del lado proveedor (solo lectura en la app). */
export async function downloadOrders(client: MarketClient, kv: KeyValueStore, organizationId: string): Promise<MarketResult<Cached<Order[]>>> {
  const r = await call<{ items?: Order[] }>(client, 'list_orders', { p_organization_id: organizationId });
  if (!r.ok) return r;
  const items = (Array.isArray(r.value?.items) ? r.value.items : []).filter((o) => o.supplier_organization_id === organizationId);
  const cached: Cached<Order[]> = { downloaded_at: new Date().toISOString(), organization_id: organizationId, data: items };
  await kv.set(KV.orders, cached);
  return { ok: true, value: cached };
}

export async function readCached<T>(kv: KeyValueStore, key: string, organizationId: string | null): Promise<Cached<T> | null> {
  const c = await kv.get<Cached<T>>(key);
  if (!c || (organizationId && c.organization_id && c.organization_id !== organizationId)) return null;
  return c;
}

// ───────────── Borradores de oferta (solo en este teléfono) ─────────────

export async function listOfferDrafts(kv: KeyValueStore): Promise<Record<string, OfferDraft>> {
  return (await kv.get<Record<string, OfferDraft>>(KV.offerDrafts)) ?? {};
}

export async function getOfferDraft(kv: KeyValueStore, requestId: string, organizationId: string): Promise<OfferDraft | null> {
  const all = await listOfferDrafts(kv);
  const d = all[requestId];
  return d && d.organization_id === organizationId ? d : null;
}

export async function saveOfferDraft(kv: KeyValueStore, draft: OfferDraft): Promise<void> {
  const all = await listOfferDrafts(kv);
  all[draft.request_id] = draft;
  await kv.set(KV.offerDrafts, all);
}

export async function removeOfferDraft(kv: KeyValueStore, requestId: string): Promise<void> {
  const all = await listOfferDrafts(kv);
  delete all[requestId];
  await kv.set(KV.offerDrafts, all);
}

export function isRequestExpired(req: Pick<SupplierRequest, 'expires_at'>, nowMs: number = Date.now()): boolean {
  const t = Date.parse(req.expires_at);
  return Number.isFinite(t) && t <= nowMs;
}

/** Total informativo de una oferta (el servidor lo recalcula). */
export function offerTotalText(quantity: string, unitPrice: string): string | null {
  try {
    return formatCLP(lineTotalClp(quantity, unitPrice));
  } catch {
    return null;
  }
}

export interface SubmitOfferArgs {
  draft: OfferDraft;
  /** Cantidad y precio ya validados (cadenas decimales). */
  quantity: string;
  unitPrice: string;
  /** Vigencia como instante ISO (o null). */
  validUntilIso: string | null;
  /** Fecha comercial 'AAAA-MM-DD' (o null). */
  deliveryDate: string | null;
}

/**
 * Publica la oferta (status 'submitted'). Requiere conexión: quien llama debe haber comprobado
 * el alcance real del servidor. Idempotente por draft.id: reintentar no duplica.
 */
export function submitOffer(client: MarketClient, a: SubmitOfferArgs): Promise<MarketResult<Offer & { duplicate?: boolean }>> {
  const p: Record<string, unknown> = {
    id: a.draft.id,
    supplier_organization_id: a.draft.organization_id,
    request_id: a.draft.request_id,
    quantity: a.quantity,
    unit_code: a.draft.unit_code,
    unit_price_clp: a.unitPrice,
    includes_transport: a.draft.includes_transport,
    tax_treatment: a.draft.tax_treatment,
    status: 'submitted',
  };
  if (a.deliveryDate) p.delivery_date = a.deliveryDate;
  if (a.validUntilIso) p.valid_until = a.validUntilIso;
  if (a.draft.quality.trim()) p.quality = a.draft.quality.trim().slice(0, 120);
  if (a.draft.terms.trim()) p.terms = a.draft.terms.trim().slice(0, 1000);
  return call(client, 'submit_offer', { p });
}

/** Tras publicar: actualiza la copia descargada para reflejar la oferta enviada. */
export async function rememberSubmittedOffer(kv: KeyValueStore, offer: Offer): Promise<void> {
  const c = await kv.get<Cached<SupplierRequest[]>>(KV.opportunities);
  if (!c) return;
  c.data = c.data.map((r) => (r.id === offer.request_id ? { ...r, my_offer: offer } : r));
  await kv.set(KV.opportunities, c);
}
