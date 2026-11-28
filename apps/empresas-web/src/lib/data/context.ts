import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSupabase } from '../supabase/server';
import { RpcError } from '../errors';
import { callRpc } from './rpc';
import type { ContextOrganization, MyContext } from './types';

/** Cookie con la organización compradora activa (el servidor revalida la membresía en cada RPC). */
export const ACTIVE_ORG_COOKIE = 'hx_buyer_org';

export type BuyerContextResult =
  | { kind: 'buyer'; user: MyContext['user']; org: ContextOrganization; buyerOrgs: ContextOrganization[] }
  | { kind: 'producer_only'; user: MyContext['user'] }
  | { kind: 'no_org'; user: MyContext['user'] };

/** rpc('my_context') → { user, organizations[] }. */
export async function fetchMyContext(): Promise<MyContext> {
  const supabase = await getSupabase();
  return callRpc<MyContext>(supabase, 'my_context');
}

/** Contexto del comprador para la solicitud actual (memoizado por solicitud). */
export const getBuyerContext = cache(async (): Promise<BuyerContextResult> => {
  let ctx: MyContext;
  try {
    ctx = await fetchMyContext();
  } catch (e) {
    if (e instanceof RpcError && (e.isAuth || e.sqlstate === '42501')) redirect('/login');
    throw e;
  }
  const buyerOrgs = ctx.organizations.filter((o) => o.kind === 'buyer');
  if (buyerOrgs.length === 0) {
    return ctx.organizations.some((o) => o.kind === 'producer')
      ? { kind: 'producer_only', user: ctx.user }
      : { kind: 'no_org', user: ctx.user };
  }
  const cookieStore = await cookies();
  const wanted = cookieStore.get(ACTIVE_ORG_COOKIE)?.value;
  const org = buyerOrgs.find((o) => o.organization_id === wanted) ?? buyerOrgs[0]!;
  return { kind: 'buyer', user: ctx.user, org, buyerOrgs };
});

/** Para páginas privadas: garantiza organización compradora activa o redirige. */
export async function requireBuyer() {
  const ctx = await getBuyerContext();
  // La misma página explica ambos casos (cuenta productora o sin organización compradora).
  if (ctx.kind !== 'buyer') redirect('/cuenta-productor');
  return ctx;
}
