import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, IDS, TestDb } from '../src/harness';

let t: TestDb;
beforeAll(async () => {
  t = await TestDb.create();
});
afterAll(async () => t?.close());

describe('Migraciones y datos DEMO', () => {
  it('aplica migraciones, catálogo y demo_reset con las 4 organizaciones DEMO', async () => {
    const orgs = await t.admin<{ name: string; is_demo: boolean }>('select name, is_demo from public.organizations order by name');
    expect(orgs.map((o) => o.name)).toEqual([
      'Distribuidora Demo Andes Verde',
      'Hortalizas Demo El Peumo',
      'Huerta Demo Los Aromos',
      'Restaurante Demo Cocina de Barrio',
    ]);
    expect(orgs.every((o) => o.is_demo)).toBe(true);
    const products = await t.admin<{ n: number }>('select count(*)::int as n from public.products');
    expect(products[0].n).toBeGreaterThanOrEqual(20);
  });

  it('RLS habilitado en TODAS las tablas de public', async () => {
    const rows = await t.admin<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(rows).toEqual([]);
  });

  it('ninguna función de public es ejecutable por anon ni por PUBLIC', async () => {
    const rows = await t.admin<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private')
         and (has_function_privilege('anon', p.oid, 'execute'))`,
    );
    expect(rows).toEqual([]);
  });

  it('todas las funciones SECURITY DEFINER fijan search_path', async () => {
    const rows = await t.admin<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and p.prosecdef
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`,
    );
    expect(rows).toEqual([]);
  });

  it('demo_reset es idempotente y queda reservado a service_role', async () => {
    const r = await t.asService().rpc('demo_reset');
    expect(r.created).toHaveLength(4);
    await expect(t.asUser(EMAILS.p1).rpc('demo_reset')).rejects.toMatchObject({ code: '42501' });
    const inv = await t.asUser(EMAILS.p1).rpc('inventory_balance', { p_organization_id: IDS.orgP1 });
    const tomate = inv.items.find((i: any) => i.product_id === IDS.tomate);
    expect(tomate.on_hand).toBe('500.0000');
  });

  it('demo_reset omite con NOTICE la organización cuyo usuario no existe', async () => {
    const t2 = await TestDb.create({ users: [EMAILS.p1, EMAILS.b1] });
    try {
      const r = await t2.asService().rpc('demo_reset');
      expect(r.created).toEqual(['Huerta Demo Los Aromos', 'Distribuidora Demo Andes Verde']);
      expect(r.skipped_users).toEqual([EMAILS.p2, EMAILS.b2]);
    } finally {
      await t2.close();
    }
  });

  it('my_context devuelve organizaciones y roles del usuario', async () => {
    const ctx = await t.asUser(EMAILS.p1).rpc('my_context');
    expect(ctx.user.email).toBe(EMAILS.p1);
    expect(ctx.organizations).toHaveLength(1);
    expect(ctx.organizations[0]).toMatchObject({ organization_id: IDS.orgP1, role: 'owner', kind: 'producer', is_demo: true });
    const none = await t.asUser(EMAILS.none).rpc('my_context');
    expect(none.organizations).toEqual([]);
  });
});
