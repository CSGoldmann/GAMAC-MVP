/**
 * Contexto de sesión del lado servidor: usuario + organización productora activa (cookie).
 * Memoizado por solicitud con React cache().
 */
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';
import type { DB } from './supabase/types';
import { ACTIVE_ORG_COOKIE, getMyContext, pickActiveOrg, producerOrgs, type MyContext, type OrgMembership } from './data/context';
import { canWrite, isOwner } from './labels';
import type { AppError } from './errors';

export type SessionState =
  | { kind: 'ready'; sb: DB; ctx: MyContext; org: OrgMembership; orgs: OrgMembership[]; canWrite: boolean; isOwner: boolean }
  | { kind: 'buyer_only'; sb: DB; ctx: MyContext }
  | { kind: 'no_org'; sb: DB; ctx: MyContext }
  | { kind: 'error'; sb: DB; error: AppError };

export const getSession = cache(async (): Promise<SessionState> => {
  const sb = await createClient();
  const { data: claims } = await sb.auth.getClaims();
  if (!claims?.claims?.sub) redirect('/login');
  const r = await getMyContext(sb);
  if (!r.ok) {
    if (r.error.code === 'UNAUTHENTICATED' || r.error.code === 'PGRST301') redirect('/login');
    return { kind: 'error', sb, error: r.error };
  }
  const ctx = r.data;
  const orgs = producerOrgs(ctx);
  if (orgs.length === 0) {
    return ctx.organizations.some((o) => o.kind === 'buyer') ? { kind: 'buyer_only', sb, ctx } : { kind: 'no_org', sb, ctx };
  }
  const cookieStore = await cookies();
  const org = pickActiveOrg(ctx, cookieStore.get(ACTIVE_ORG_COOKIE)?.value)!;
  return { kind: 'ready', sb, ctx, org, orgs, canWrite: canWrite(org.role), isOwner: isOwner(org.role) };
});

export type ReadySession = Extract<SessionState, { kind: 'ready' }>;

/** Para páginas privadas: exige organización productora; si no, /sin-acceso explica por qué. */
export async function requireProducer(): Promise<ReadySession> {
  const s = await getSession();
  if (s.kind !== 'ready') redirect('/sin-acceso');
  return s;
}
