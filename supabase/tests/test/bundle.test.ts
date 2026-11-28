/**
 * El SQL combinado (scripts/bundle-sql.mjs) se aplica como UN solo script, como en el SQL Editor
 * de Supabase, sobre un proyecto nuevo sin usuarios demo: el seed omite las organizaciones con NOTICE.
 */
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describe, expect, it } from 'vitest';
// @ts-ignore módulo JS sin declaraciones de tipos
import { buildBundle, bundlePath } from '../../../scripts/bundle-sql.mjs';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { MIGRATIONS_DIR } from '../src/harness';
import { SUPABASE_STUB } from '../src/harness';

describe('Bundle para SQL Editor', () => {
  it('aplica migraciones + seed en un único script; sin usuarios demo, demo_reset no crea organizaciones', async () => {
    const { sql, files } = buildBundle();
    expect(files.length).toBeGreaterThanOrEqual(7);
    const db = await PGlite.create({ extensions: { pgcrypto } });
    try {
      await db.exec(SUPABASE_STUB);
      await db.exec(sql);
      const orgs = await db.query<{ n: number }>('select count(*)::int as n from public.organizations');
      expect(orgs.rows[0].n).toBe(0);
      const products = await db.query<{ n: number }>('select count(*)::int as n from public.products');
      expect(products.rows[0].n).toBeGreaterThanOrEqual(20);
      const cats = await db.query<{ n: number }>('select count(*)::int as n from public.expense_categories');
      expect(cats.rows[0].n).toBe(8);
      // Endurecimiento de privilegios incluido en el bundle (PG17+: sin MAINTAIN para authenticated).
      const maint = await db.query<{ n: number }>(`select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, 'MAINTAIN')`);
      expect(maint.rows[0].n).toBe(0);
      expect((await db.query<{ ok: boolean }>(`select has_column_privilege('authenticated', 'public.offers', 'created_by', 'SELECT') as ok`)).rows[0].ok).toBe(false);
      // Migración de integración (20261127000200) incluida y con su patrón de privilegios.
      const fns = await db.query<{ fn: string; anon: boolean; auth: boolean }>(`select p.proname as fn,
          has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('get_order', 'export_notebook', 'odepa_markets') order by 1`);
      expect(fns.rows).toEqual([
        { fn: 'export_notebook', anon: false, auth: true },
        { fn: 'get_order', anon: false, auth: true },
        { fn: 'odepa_markets', anon: false, auth: true },
      ]);
      expect((await db.query<{ ok: boolean }>(`select has_table_privilege('authenticated', 'public.import_attempts', 'SELECT') as ok`)).rows[0].ok).toBe(false);
    } finally {
      await db.close();
    }
  });

  it('incluye TODAS las migraciones en orden; supabase/dist/hortinexo_all.sql (si existe) está al día', () => {
    const { sql, files } = buildBundle();
    const onDisk = readdirSync(MIGRATIONS_DIR).filter((f: string) => f.endsWith('.sql')).sort();
    expect(files).toEqual(onDisk);
    expect(files).toContain('20261127000200_integration.sql');
    let last = -1;
    for (const f of files) {
      const at = sql.indexOf(`-- >>> ${f}`);
      expect(at, f).toBeGreaterThan(last);
      last = at;
    }
    if (existsSync(bundlePath)) {
      expect(readFileSync(bundlePath, 'utf8'), 'supabase/dist/hortinexo_all.sql desactualizado: ejecute pnpm db:bundle').toBe(sql);
    }
  });
});
