/**
 * Harness de pruebas de base de datos de HortiNexo (nombre provisional) sobre PGlite.
 *
 * Crea un stub mínimo de Supabase ANTES de aplicar las migraciones:
 *   - roles anon / authenticated (nologin) y service_role (bypassrls)
 *   - schema auth con auth.users, auth.uid(), auth.jwt(), auth.role()
 *   - schema extensions con pgcrypto
 *   - default privileges iguales a Supabase en public (ALL a anon/authenticated/service_role)
 * Luego aplica supabase/migrations/*.sql en orden, crea los usuarios demo + uno sin membresía
 * y ejecuta public.demo_reset().
 *
 * Cada llamada asUser()/asAnon()/asService() corre en su propia transacción con
 * `set local role` + `request.jwt.claims`, igual que PostgREST.
 */
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = join(here, '..', '..', 'migrations');

const TEST_PASSWORD_HASH = 'no-se-usa-en-pruebas';

export const EMAILS = {
  p1: 'productor1@demo.hortinexo.test',
  p2: 'productor2@demo.hortinexo.test',
  b1: 'empresa1@demo.hortinexo.test',
  b2: 'empresa2@demo.hortinexo.test',
  none: 'sin-organizacion@demo.hortinexo.test',
} as const;

export const IDS = {
  orgP1: 'd0000000-0000-4000-8000-000000000001',
  orgP2: 'd0000000-0000-4000-8000-000000000002',
  orgB1: 'd0000000-0000-4000-8000-000000000011',
  orgB2: 'd0000000-0000-4000-8000-000000000012',
  spP1: 'd1000000-0000-4000-8000-000000000001',
  spP2: 'd1000000-0000-4000-8000-000000000002',
  reqDemo: 'd2000000-0000-4000-8000-000000000001',
  tomate: '10000000-0000-4000-8000-000000000001',
  lechuga: '10000000-0000-4000-8000-000000000002',
  cebolla: '10000000-0000-4000-8000-000000000004',
  zapalloItaliano: '10000000-0000-4000-8000-000000000007',
} as const;

export const SUPABASE_STUB = /* sql */ `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;

create schema if not exists auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  instance_id uuid,
  aud text default 'authenticated',
  role text default 'authenticated',
  email text unique,
  encrypted_password text,
  email_confirmed_at timestamptz,
  raw_app_meta_data jsonb default '{}'::jsonb,
  raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant all on auth.users to service_role;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export type Role = 'anon' | 'authenticated' | 'service_role';

export class DbError extends Error {
  code?: string;
  hint?: string;
  constructor(message: string, code?: string, hint?: string) {
    super(message);
    this.code = code;
    this.hint = hint;
  }
}

export interface Session {
  readonly role: Role;
  readonly userId: string | null;
  query<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<T[]>;
  rpc<T = any>(fn: string, args?: Record<string, unknown>): Promise<T>;
}

function serialize(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && !(v instanceof Date)) return JSON.stringify(v);
  return v;
}

export class TestDb {
  readonly db: PGlite;
  private userIds = new Map<string, string>();

  private constructor(db: PGlite) {
    this.db = db;
  }

  static async create(options: { users?: string[]; demo?: boolean } = {}): Promise<TestDb> {
    const db = await PGlite.create({ extensions: { pgcrypto } });
    await db.exec(SUPABASE_STUB);
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files) {
      try {
        await db.exec(readFileSync(join(MIGRATIONS_DIR, f), 'utf8'));
      } catch (e: any) {
        throw new Error(`Falló la migración ${f}: ${e.message}`);
      }
    }
    const t = new TestDb(db);
    const users = options.users ?? Object.values(EMAILS);
    for (const email of users) await t.createUser(email);
    if (options.demo !== false) await db.query('select public.demo_reset()');
    return t;
  }

  /**
   * Crea un usuario confirmado. Los emails @demo.hortinexo.test se crean como lo hace
   * scripts/create-demo-users.mjs (Admin API): con app_metadata.demo = true, la marca que exige
   * demo_reset. `opts.demoMark: false` simula una cuenta autorregistrada.
   */
  async createUser(email: string, opts: { demoMark?: boolean } = {}): Promise<string> {
    const demo = opts.demoMark ?? email.toLowerCase().endsWith('@demo.hortinexo.test');
    const appMeta = demo ? { provider: 'email', providers: ['email'], demo: true } : { provider: 'email', providers: ['email'] };
    const r = await this.db.query<{ id: string }>(
      `insert into auth.users (email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
       values ($1, $2, now(), $3::jsonb, '{}'::jsonb) returning id`,
      [email, TEST_PASSWORD_HASH, JSON.stringify(appMeta)],
    );
    this.userIds.set(email, r.rows[0].id);
    return r.rows[0].id;
  }

  userId(email: string): string {
    const id = this.userIds.get(email);
    if (!id) throw new Error(`Usuario no creado: ${email}`);
    return id;
  }

  private session(role: Role, userId: string | null, email: string | null): Session {
    const claims =
      role === 'authenticated'
        ? JSON.stringify({ sub: userId, role, email, aud: 'authenticated' })
        : JSON.stringify({ role });
    const run = async <T>(sql: string, params: unknown[] = []): Promise<T[]> => {
      try {
        return await this.db.transaction(async (tx: Transaction) => {
          await tx.exec(`set local role ${role}`);
          await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
          const r = await tx.query<T>(sql, params.map(serialize));
          return r.rows;
        });
      } catch (e: any) {
        throw new DbError(e.message, e.code, e.hint);
      }
    };
    return {
      role,
      userId,
      query: run,
      rpc: async (fn, args = {}) => {
        const keys = Object.keys(args);
        const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
        const rows = await run<{ r: unknown }>(sql, keys.map((k) => args[k]));
        return rows[0].r as any;
      },
    };
  }

  asUser(email: string): Session {
    return this.session('authenticated', this.userId(email), email);
  }
  asAnon(): Session {
    return this.session('anon', null, null);
  }
  asService(): Session {
    return this.session('service_role', null, null);
  }

  /** Consulta como postgres (superusuario, sin RLS): solo para preparar o inspeccionar datos. */
  async admin<T = Record<string, any>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const r = await this.db.query<T>(sql, params.map(serialize));
    return r.rows;
  }

  async close() {
    await this.db.close();
  }
}

export const uuid = () => crypto.randomUUID();

/** Espera que una promesa falle con un código de negocio (hint o prefijo del mensaje). */
export async function expectCode(p: Promise<unknown>, code: string): Promise<DbError> {
  try {
    await p;
  } catch (e: any) {
    const err = e as DbError;
    if (err.hint !== code && !String(err.message).startsWith(code)) {
      throw new Error(`Se esperaba ${code} y se obtuvo: ${err.message} (sqlstate ${err.code})`);
    }
    return err;
  }
  throw new Error(`Se esperaba el error ${code}, pero la operación tuvo éxito`);
}

/** Espera un error de privilegios de Postgres (42501), p. ej. escritura directa prohibida. */
export async function expectDenied(p: Promise<unknown>): Promise<DbError> {
  try {
    await p;
  } catch (e: any) {
    if (e.code !== '42501') throw new Error(`Se esperaba 42501 y se obtuvo: ${e.message} (sqlstate ${e.code})`);
    return e;
  }
  throw new Error('Se esperaba permiso denegado, pero la operación tuvo éxito');
}

export interface Operation {
  operation_id: string;
  schema_version: number;
  command: string;
  entity_id: string;
  base_version: number;
  depends_on: string[];
  payload: Record<string, unknown>;
}

/** Construye una operación de sync_push (formato 15.3). */
export function op(
  command: string,
  payload: Record<string, unknown>,
  extra: Partial<Omit<Operation, 'command' | 'payload'>> = {},
): Operation {
  return {
    operation_id: extra.operation_id ?? uuid(),
    schema_version: extra.schema_version ?? 1,
    command,
    entity_id: extra.entity_id ?? uuid(),
    base_version: extra.base_version ?? 0,
    depends_on: extra.depends_on ?? [],
    payload,
  };
}

export function saleOp(
  line: { quantity: string; price: string; product?: string; unit?: string },
  extra: Partial<Omit<Operation, 'command' | 'payload'>> = {},
  more: Record<string, unknown> = {},
): Operation {
  return op(
    'create_sale',
    {
      occurred_on: '2026-11-20',
      currency: 'CLP',
      tax_treatment: 'not_specified',
      source: 'mobile',
      lines: [{ product_id: line.product ?? IDS.tomate, quantity: line.quantity, unit: line.unit ?? 'kg', unit_price_clp: line.price }],
      ...more,
    },
    extra,
  );
}

export function expenseOp(
  amount: string,
  extra: Partial<Omit<Operation, 'command' | 'payload'>> = {},
  more: Record<string, unknown> = {},
): Operation {
  return op(
    'create_expense',
    {
      occurred_on: '2026-11-20',
      category: 'fertilizantes',
      tax_treatment: 'included',
      source: 'mobile',
      counterparty_name: 'Proveedor de insumos DEMO',
      lines: [{ concept: 'Fertilizante DEMO', quantity: '1', unit: 'unidad', unit_price_clp: amount }],
      ...more,
    },
    extra,
  );
}

export function settlementOp(
  documentId: string,
  kind: 'receipt' | 'payment',
  amount: number,
  extra: Partial<Omit<Operation, 'command' | 'payload'>> = {},
  occurredOn = '2026-11-21',
): Operation {
  return op('create_settlement', { document_id: documentId, kind, occurred_on: occurredOn, amount_clp: amount, method: 'cash' }, extra);
}
