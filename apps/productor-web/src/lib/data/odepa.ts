/**
 * Referencias de precios mayoristas ODEPA (spec 10.3, D10). Solo datos importados con linaje;
 * si no hay lotes publicados: «Sin referencias importadas». Nunca se generan precios.
 *   rpc('odepa_status')                                             → { has_data, latest_batch, latest_observed_on, rejected_imports_since_latest, … }
 *   from('import_batches').select(BATCH_COLUMNS)                    (RLS: solo lotes 'published')
 *   from('price_observations').select(OBS_COLUMNS + import_batches(BATCH_EMBED))
 *   rpc('odepa_markets')                                            → { items: [{ market, observations, last_observed_on }] }
 */
import type { DB } from '../supabase/types';
import { fail, ok, type Result } from '../errors';

export const BATCH_COLUMNS =
  'id, source, source_url, resource_id, file_name, license, license_url, downloaded_at, imported_at, published_at, observed_from, observed_to, status, rows_valid';
const BATCH_EMBED = 'source, source_url, license, license_url, downloaded_at, imported_at, file_name';
export const OBS_COLUMNS =
  'id, batch_id, observed_on, region, market, product_raw, product_id, variety, quality, unit_raw, origin, volume, price_min, price_max, price_avg';

export interface BatchRow {
  id: string;
  source: string;
  source_url: string;
  resource_id: string | null;
  file_name: string;
  license: string;
  license_url: string | null;
  downloaded_at: string;
  imported_at: string;
  published_at: string | null;
  observed_from: string | null;
  observed_to: string | null;
  status: string;
  rows_valid: number;
}

export interface ObservationRow {
  id: number;
  batch_id: string;
  observed_on: string;
  region: string | null;
  market: string;
  product_raw: string;
  product_id: string | null;
  variety: string | null;
  quality: string | null;
  unit_raw: string;
  origin: string | null;
  volume: number | string | null;
  price_min: number | string | null;
  price_max: number | string | null;
  price_avg: number | string | null;
  import_batches?: Pick<BatchRow, 'source' | 'source_url' | 'license' | 'license_url' | 'downloaded_at' | 'imported_at' | 'file_name'> | null;
}

export async function listBatches(sb: DB): Promise<Result<BatchRow[]>> {
  const { data, error } = await sb.from('import_batches').select(BATCH_COLUMNS).order('imported_at', { ascending: false }).limit(20);
  if (error) return fail(error);
  return ok((data ?? []) as unknown as BatchRow[]);
}

export interface ObservationFilters {
  productId?: string;
  market?: string;
  from?: string;
  to?: string;
}

export async function listObservations(sb: DB, f: ObservationFilters): Promise<Result<ObservationRow[]>> {
  let q = sb.from('price_observations').select(`${OBS_COLUMNS}, import_batches(${BATCH_EMBED})`);
  if (f.productId) q = q.eq('product_id', f.productId);
  if (f.market) q = q.ilike('market', `%${f.market.replace(/[%_,()]/g, ' ').trim()}%`);
  if (f.from) q = q.gte('observed_on', f.from);
  if (f.to) q = q.lte('observed_on', f.to);
  const { data, error } = await q.order('observed_on', { ascending: false }).order('market').limit(200);
  if (error) return fail(error);
  return ok((data ?? []) as unknown as ObservationRow[]);
}

export interface OdepaStatus {
  has_data: boolean;
  latest_batch: (Pick<BatchRow, 'id' | 'source' | 'source_url' | 'resource_id' | 'file_name' | 'license' | 'license_url' | 'downloaded_at' | 'published_at' | 'observed_from' | 'observed_to'> & { source_last_modified: string | null }) | null;
  latest_observed_on: string | null;
  last_import_at: string | null;
  last_import_outcome: string | null;
  rejected_imports_since_latest: number;
  /** Lote que se está importando por partes (aún no visible). */
  import_in_progress?: { parts_done: number; parts: number; started_at: string } | null;
  /** Última revisión/descarga registrada (scripts/odepa/fetch.mjs --attempt-sql). */
  last_check_at?: string | null;
  last_check_outcome?: 'downloaded' | 'unchanged' | 'download_failed' | 'checksum_mismatch' | null;
  last_check_message?: string | null;
  server_time: string;
}

export async function getOdepaStatus(sb: DB): Promise<Result<OdepaStatus>> {
  const { data, error } = await sb.rpc('odepa_status');
  if (error) return fail(error);
  return ok(data as OdepaStatus);
}

/**
 * Mercados distintos de las observaciones publicadas (filtro «Mercado»), en una sola llamada:
 * rpc('odepa_markets') agrupa en el servidor, así que no depende de max-rows de la Data API.
 */
export async function listMarkets(sb: DB): Promise<Result<string[]>> {
  const { data, error } = await sb.rpc('odepa_markets');
  if (error) return fail(error);
  const items = (data as { items?: Array<{ market: string | null }> } | null)?.items ?? [];
  return ok(items.map((i) => i.market).filter((m): m is string => typeof m === 'string' && m.length > 0));
}
