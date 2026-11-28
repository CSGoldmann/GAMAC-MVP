/**
 * Identidad y organización activa.
 * Backend: rpc('my_context') → { user, organizations[] } (contracts/rpc.md §1).
 */
import type { DB } from '../supabase/types';
import { fail, ok, type Result } from '../errors';

export interface OrgMembership {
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
  supplier_profile_status: 'draft' | 'published' | 'withdrawn' | null;
}

export interface MyContext {
  user: { id: string; email?: string | null; full_name?: string | null };
  organizations: OrgMembership[];
}

export async function getMyContext(sb: DB): Promise<Result<MyContext>> {
  const { data, error } = await sb.rpc('my_context');
  if (error) return fail(error);
  const ctx = data as MyContext;
  return ok({ user: ctx.user, organizations: Array.isArray(ctx.organizations) ? ctx.organizations : [] });
}

export const ACTIVE_ORG_COOKIE = 'hx_productor_org';

/** Solo organizaciones productoras: la web del productor no muestra datos de compradoras. */
export function producerOrgs(ctx: MyContext): OrgMembership[] {
  return ctx.organizations.filter((o) => o.kind === 'producer');
}

export function pickActiveOrg(ctx: MyContext, cookieValue: string | undefined): OrgMembership | null {
  const orgs = producerOrgs(ctx);
  return orgs.find((o) => o.organization_id === cookieValue) ?? orgs[0] ?? null;
}
