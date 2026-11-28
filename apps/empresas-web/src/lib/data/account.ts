import { getSupabase } from '../supabase/server';
import { toRpcError } from '../errors';
import { callRpc } from './rpc';
import type { BuyerDashboard, BuyerProfile } from './types';

const BUYER_PROFILE_COLUMNS =
  'organization_id, trade_name, business_type, region, comuna, contact_person, delivery_preferences, updated_at';

/** from('buyer_profiles').select(<columnas>).eq('organization_id', org) — RLS: miembros de la org. */
export async function getBuyerProfile(buyerOrgId: string): Promise<BuyerProfile | null> {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('buyer_profiles')
    .select(BUYER_PROFILE_COLUMNS)
    .eq('organization_id', buyerOrgId)
    .maybeSingle();
  if (error) throw toRpcError(error);
  return (data as BuyerProfile | null) ?? null;
}

export interface BuyerProfileInput {
  organization_id: string;
  trade_name: string;
  business_type: string | null;
  region: string | null;
  comuna: string | null;
  contact_person: string | null;
  delivery_preferences: string | null;
}

/** rpc('upsert_buyer_profile', { p }) — solo buyer_admin. RUT no se solicita (sin finalidad documentada). */
export async function upsertBuyerProfile(input: BuyerProfileInput): Promise<BuyerProfile> {
  const supabase = await getSupabase();
  return callRpc<BuyerProfile>(supabase, 'upsert_buyer_profile', { p: input });
}

/** rpc('buyer_dashboard', { p_buyer_organization_id }) — también es la lista de solicitudes propias. */
export async function getBuyerDashboard(buyerOrgId: string): Promise<BuyerDashboard> {
  const supabase = await getSupabase();
  return callRpc<BuyerDashboard>(supabase, 'buyer_dashboard', { p_buyer_organization_id: buyerOrgId });
}
