/**
 * Contrato EJECUTADO de la web del productor (apps/productor-web) — revisión adversarial.
 *
 * En vez de reescribir a mano las consultas, este archivo llama a las FUNCIONES REALES de
 * apps/productor-web/src/lib/data/*.ts con un cliente falso que emula supabase-js/PostgREST sobre PGlite:
 *   - from(t).select(cols) → SQL con exactamente esas columnas (un `*` sobre una tabla con columnas ocultas
 *     falla con 42501, igual que la Data API) y los mismos filtros/orden/límites (.eq/.in/.is/.gte/.lte/.gt/
 *     .ilike/.order/.limit/.range/.maybeSingle, count head).
 *   - Recursos embebidos `x(cols)` → subconsulta por la FK que PostgREST usaría (sin FK → PGRST200; más de
 *     una → PGRST201 ambiguo).
 *   - Las filas se serializan con to_jsonb (mismo JSON que PostgREST: fechas 'YYYY-MM-DD', numeric como número).
 *   - max-rows de Supabase (por defecto 1000) se aplica a toda lectura (POSTGREST_MAX_ROWS).
 *   - rpc(fn, args) → select public.fn(arg => $n), como asUser() del harness (RLS y auth.uid() reales).
 * Cada prueba verifica que la llamada no falla y que la respuesta trae los campos que la UI lee.
 * Las pruebas marcadas [HALLAZGO] documentan supuestos de la UI que el backend o los datos reales no cumplen.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, IDS, TestDb, uuid, type Session } from '../src/harness';
import * as ctxApi from '../../../apps/productor-web/src/lib/data/context';
import * as notebook from '../../../apps/productor-web/src/lib/data/notebook';
import * as contacts from '../../../apps/productor-web/src/lib/data/contacts';
import * as conflicts from '../../../apps/productor-web/src/lib/data/conflicts';
import * as inventory from '../../../apps/productor-web/src/lib/data/inventory';
import * as catalog from '../../../apps/productor-web/src/lib/data/catalog';
import * as profile from '../../../apps/productor-web/src/lib/data/profile';
import * as opps from '../../../apps/productor-web/src/lib/data/opportunities';
import * as orders from '../../../apps/productor-web/src/lib/data/orders';
import * as odepa from '../../../apps/productor-web/src/lib/data/odepa';
import * as exporter from '../../../apps/productor-web/src/lib/data/export';
import { buildOperation, describePushResult, pushOperations, type WebCommand, type WebOperation } from '../../../apps/productor-web/src/lib/data/sync';
import { endOfDayCL } from '../../../apps/productor-web/src/lib/format';
import { parseQuantityInput, parseUnitPriceInput } from '../../../apps/productor-web/src/lib/numbers';
import type { Result } from '../../../apps/productor-web/src/lib/errors';
import { canWithdrawOffer, offerBlocksNewOffer } from '../../../apps/productor-web/src/lib/offer-rules';
import { safeInternalPath } from '../../../apps/productor-web/src/lib/safe-redirect';

const POSTGREST_MAX_ROWS = 1000;

// ---------------------------------------------------------------------------------------------
// Emulador mínimo de supabase-js (solo lo que usa la web del productor).
// ---------------------------------------------------------------------------------------------
interface Fk {
  src: string;
  dst: string;
  src_cols: string[];
  dst_cols: string[];
}

const qi = (s: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`identificador no soportado por el emulador: ${s}`);
  return `"${s}"`;
};

function splitTop(cols: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of cols) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

type PgErr = { message: string; code?: string; hint?: string | null; details?: string | null };

class FakeQuery implements PromiseLike<{ data: any; error: PgErr | null; count?: number | null }> {
  private cols = '*';
  private countMode: string | undefined;
  private head = false;
  private where: string[] = [];
  private params: unknown[] = [];
  private orders: string[] = [];
  private lim: number | undefined;
  private off = 0;
  private mode: 'many' | 'maybe' = 'many';

  constructor(
    private readonly client: FakeClient,
    private readonly table: string,
  ) {}

  select(cols = '*', opts: { count?: string; head?: boolean } = {}) {
    this.cols = cols;
    this.countMode = opts.count;
    this.head = Boolean(opts.head);
    return this;
  }
  private p(v: unknown) {
    this.params.push(v);
    return `$${this.params.length}`;
  }
  eq(c: string, v: unknown) {
    this.where.push(`t.${qi(c)} = ${this.p(v)}`);
    return this;
  }
  gt(c: string, v: unknown) {
    this.where.push(`t.${qi(c)} > ${this.p(v)}`);
    return this;
  }
  gte(c: string, v: unknown) {
    this.where.push(`t.${qi(c)} >= ${this.p(v)}`);
    return this;
  }
  lte(c: string, v: unknown) {
    this.where.push(`t.${qi(c)} <= ${this.p(v)}`);
    return this;
  }
  ilike(c: string, v: string) {
    this.where.push(`t.${qi(c)} ilike ${this.p(v)}`);
    return this;
  }
  is(c: string, v: null | boolean) {
    this.where.push(`t.${qi(c)} is ${v === null ? 'null' : v ? 'true' : 'false'}`);
    return this;
  }
  in(c: string, arr: unknown[]) {
    this.where.push(`t.${qi(c)}::text = any(array(select jsonb_array_elements_text(${this.p(arr)}::jsonb)))`);
    return this;
  }
  order(c: string, o: { ascending?: boolean; nullsFirst?: boolean } = {}) {
    const dir = o.ascending === false ? 'desc' : 'asc';
    const nulls = o.nullsFirst === undefined ? '' : o.nullsFirst ? ' nulls first' : ' nulls last';
    this.orders.push(`t.${qi(c)} ${dir}${nulls}`);
    return this;
  }
  limit(n: number) {
    this.lim = n;
    return this;
  }
  range(a: number, b: number) {
    this.off = a;
    this.lim = b - a + 1;
    return this;
  }
  maybeSingle() {
    this.mode = 'maybe';
    return this;
  }

  private selectList(): string {
    return splitTop(this.cols)
      .map((item) => {
        if (item === '*') return 't.*';
        const m = /^([a-z_][a-z0-9_]*)\((.*)\)$/.exec(item);
        if (!m) return `t.${qi(item)}`;
        const [, rel, inner] = m as unknown as [string, string, string];
        const innerCols = splitTop(inner).map((c) => `x.${qi(c)}`).join(', ');
        const fwd = this.client.fks.filter((f) => f.src === this.table && f.dst === rel);
        const back = this.client.fks.filter((f) => f.src === rel && f.dst === this.table);
        if (fwd.length + back.length === 0) throw Object.assign(new Error(`PGRST200: no hay relación entre ${this.table} y ${rel}`), { code: 'PGRST200' });
        if (fwd.length + back.length > 1) throw Object.assign(new Error(`PGRST201: relación ambigua entre ${this.table} y ${rel}`), { code: 'PGRST201' });
        if (fwd.length === 1) {
          const f = fwd[0]!;
          const on = f.dst_cols.map((c, i) => `x.${qi(c)} = t.${qi(f.src_cols[i]!)}`).join(' and ');
          return `(select to_jsonb(e) from (select ${innerCols} from public.${qi(rel)} x where ${on}) e) as ${qi(rel)}`;
        }
        const f = back[0]!;
        const on = f.src_cols.map((c, i) => `x.${qi(c)} = t.${qi(f.dst_cols[i]!)}`).join(' and ');
        return `coalesce((select jsonb_agg(to_jsonb(e)) from (select ${innerCols} from public.${qi(rel)} x where ${on}) e), '[]'::jsonb) as ${qi(rel)}`;
      })
      .join(', ');
  }

  async run(): Promise<{ data: any; error: PgErr | null; count?: number | null }> {
    this.client.log.push({ table: this.table, cols: this.cols });
    try {
      const where = this.where.length ? `where ${this.where.join(' and ')}` : '';
      if (this.head) {
        const rows = await this.client.session().query<{ c: number }>(`select count(*)::int as c from public.${qi(this.table)} t ${where}`, this.params);
        return { data: null, error: null, count: rows[0]!.c };
      }
      const order = this.orders.length ? `order by ${this.orders.join(', ')}` : '';
      const lim = Math.min(this.lim ?? Number.POSITIVE_INFINITY, this.client.maxRows);
      const sql = `select to_jsonb(r) as j from (select ${this.selectList()} from public.${qi(this.table)} t ${where} ${order} limit ${lim} offset ${this.off}) r`;
      const rows = (await this.client.session().query<{ j: any }>(sql, this.params)).map((r) => r.j);
      if (this.mode === 'maybe') {
        if (rows.length > 1) return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' } };
        return { data: rows[0] ?? null, error: null };
      }
      return { data: rows, error: null, count: this.countMode ? rows.length : null };
    } catch (e: any) {
      return { data: null, error: { message: e.message, code: e.code, hint: e.hint ?? null, details: null } };
    }
  }

  then<A = any, B = never>(ok?: ((v: any) => A | PromiseLike<A>) | null, ko?: ((r: any) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return this.run().then(ok, ko);
  }
}

class FakeClient {
  log: Array<{ table: string; cols: string }> = [];
  constructor(
    readonly session: () => Session,
    readonly fks: Fk[],
    readonly maxRows = POSTGREST_MAX_ROWS,
  ) {}
  from(table: string) {
    return new FakeQuery(this, table);
  }
  async rpc(fn: string, args: Record<string, unknown> = {}) {
    try {
      return { data: await this.session().rpc(fn, args), error: null };
    } catch (e: any) {
      return { data: null, error: { message: e.message, code: e.code, hint: e.hint ?? null, details: null } };
    }
  }
}

// ---------------------------------------------------------------------------------------------
let t: TestDb;
let fks: Fk[];
let today: string;
let sb: any; // productor1 (owner, inventario habilitado)
let sbP2: any; // productor2
const B1 = () => t.asUser(EMAILS.b1);
const ORG = IDS.orgP1;
const DEVICE = uuid();

function must<T>(r: Result<T>, where: string): T {
  if (!r.ok) throw new Error(`${where} falló: ${r.error.code} ${r.error.message}`);
  return r.data;
}

function expectKeys(obj: unknown, keys: string[], where: string) {
  expect(obj, `${where}: objeto ausente`).toBeTruthy();
  const missing = keys.filter((k) => !(k in (obj as Record<string, unknown>)));
  expect(missing, `${where}: faltan campos que la UI lee`).toEqual([]);
}

/** Igual que components/use-sync-push.ts: agrega client_recorded_at y envía UNA operación con pushOperations. */
async function push(client: any, org: string, command: WebCommand, payload: Record<string, unknown>, opts: { entityId?: string; baseVersion?: number } = {}, reuse?: WebOperation) {
  const op = reuse ?? buildOperation(command, { ...payload, client_recorded_at: new Date().toISOString() }, opts);
  const out = await pushOperations(client, org, DEVICE, [op]);
  if (!out.ok) throw new Error(`sync_push (lote) falló: ${out.error.code} ${out.error.message}`);
  const r = out.results.find((x) => x.operation_id === op.operation_id) as Record<string, any>;
  expectKeys(r, ['operation_id', 'status', 'entity_id'], `sync_push ${command}`);
  return { op, r };
}

beforeAll(async () => {
  t = await TestDb.create();
  fks = (
    await t.admin<Fk>(`
      select replace(c.conrelid::regclass::text, 'public.', '') as src, replace(c.confrelid::regclass::text, 'public.', '') as dst,
        array(select a.attname::text from unnest(c.conkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by k.i) as src_cols,
        array(select a.attname::text from unnest(c.confkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n order by k.i) as dst_cols
      from pg_constraint c where c.contype = 'f' and c.connamespace = 'public'::regnamespace`)
  ).map((f) => ({ ...f }));
  today = (await t.admin<{ d: string }>(`select private.today_cl()::text as d`))[0]!.d;
  sb = new FakeClient(() => t.asUser(EMAILS.p1), fks);
  sbP2 = new FakeClient(() => t.asUser(EMAILS.p2), fks);
});
afterAll(async () => t?.close());

// ---------------------------------------------------------------------------------------------
describe('sesión y organización activa (context.ts)', () => {
  it('getMyContext + pickActiveOrg: solo orgs productoras; una cookie ajena no elige organización', async () => {
    const ctx = must(await ctxApi.getMyContext(sb), 'getMyContext');
    expectKeys(ctx.user, ['id', 'email'], 'my_context.user');
    const org = ctx.organizations.find((o) => o.organization_id === ORG)!;
    expectKeys(org, ['organization_id', 'name', 'kind', 'role', 'region', 'comuna', 'inventory_enabled', 'supplier_profile_id', 'supplier_profile_status'], 'my_context.org');
    expect(ctxApi.pickActiveOrg(ctx, IDS.orgB1)?.organization_id).toBe(ORG);
    expect(ctxApi.pickActiveOrg(ctx, IDS.orgP2)?.organization_id).toBe(ORG);
    const buyer = must(await ctxApi.getMyContext(new FakeClient(B1, fks)), 'getMyContext comprador');
    expect(ctxApi.producerOrgs(buyer)).toEqual([]);
  });
});

describe('catálogo, contactos, conflictos e inventario: lecturas con columnas y filtros reales', () => {
  it('catalog.ts', async () => {
    const products = must(await catalog.listProducts(sb), 'listProducts');
    expect(products.length).toBeGreaterThan(10);
    expectKeys(products[0], ['id', 'name', 'synonyms', 'category', 'active'], 'products');
    must(await catalog.listUnits(sb), 'listUnits');
    must(await catalog.listExpenseCategories(sb), 'listExpenseCategories');
  });

  it('inventory.ts (inventory_balance + stock_movements con products(name))', async () => {
    const bal = must(await inventory.getInventoryBalance(sb, ORG), 'getInventoryBalance');
    expect(bal.inventory_enabled).toBe(true);
    expectKeys(bal.items[0], ['product_id', 'product_name', 'unit_code', 'on_hand', 'reserved', 'available', 'discrepancy'], 'inventory_balance.items');
    const h = await push(sb, ORG, 'record_harvest', { product_id: IDS.lechuga, quantity: (parseQuantityInput('12,5', 'kg') as any).value, unit: 'kg', occurred_on: today, quality: 'Primera', lot_code: null });
    expect(h.r.status).toBe('accepted');
    const m = await push(sb, ORG, 'record_stock_movement', { product_id: IDS.lechuga, kind: 'loss', quantity: '2.5000', unit: 'kg', occurred_on: today, note: 'Descarte' });
    expect(m.r.status).toBe('accepted');
    const moves = must(await inventory.recentMovements(sb, ORG, 30), 'recentMovements');
    expect(moves.length).toBeGreaterThan(0);
    expectKeys(moves[0], ['id', 'occurred_on', 'kind', 'quantity', 'unit_code', 'source_type', 'note', 'products'], 'stock_movements');
    expect(moves.some((x) => x.products?.name === 'Lechuga')).toBe(true);
  });

  it('conflicts.ts: lista vacía, conteo head y listado de resueltos', async () => {
    must(await conflicts.listConflicts(sb, ORG, 'open'), 'listConflicts open');
    must(await conflicts.listConflicts(sb, ORG, 'resolved'), 'listConflicts resolved');
    expect(await conflicts.countOpenConflicts(sb, ORG)).toBe(0);
  });
});

describe('cuaderno (notebook.ts + sync.ts)', () => {
  let saleId: string;
  let settlementId: string;
  let inReviewId: string;

  it('create_sale (source web) + reintento idempotente + lecturas de detalle', async () => {
    const price = parseUnitPriceInput('1.200');
    expect(price).toEqual({ ok: true, value: '1200.0000' });
    const payload = {
      occurred_on: today,
      due_on: null,
      contact_id: null,
      counterparty_name: 'Feria DEMO',
      tax_treatment: 'not_specified',
      source: 'web',
      notes: null,
      total_clp: 12000,
      lines: [{ product_id: IDS.tomate, concept: null, quantity: '10.0000', unit: 'kg', unit_price_clp: '1200.0000', line_total_clp: 12000 }],
    };
    const first = await push(sb, ORG, 'create_sale', payload);
    expect(describePushResult(first.r as any).tone).toBe('success');
    saleId = first.r.entity_id;
    const again = await push(sb, ORG, 'create_sale', payload, {}, first.op);
    expect(again.r.status).toBe('duplicate');

    const doc = must(await notebook.getDocument(sb, ORG, saleId), 'getDocument')!;
    expect(doc.source).toBe('web');
    expect(doc.total_clp).toBe(12000);
    const lines = must(await notebook.getDocumentLines(sb, ORG, saleId), 'getDocumentLines');
    expect(lines[0]!.products?.name).toBe('Tomate');
    expect(lines[0]!.line_total_clp).toBe(12000);
    must(await notebook.getOrderLinkForDocument(sb, ORG, saleId), 'getOrderLinkForDocument');
    expect(must(await notebook.recentDocuments(sb, ORG, 8), 'recentDocuments').some((d) => d.id === saleId)).toBe(true);
    for (const state of [undefined, 'vigente', 'revertido', 'reversa'] as const) {
      must(await notebook.listDocuments(sb, ORG, { kind: 'sale', from: today, to: today, state }), `listDocuments ${state}`);
    }
  });

  it('create_expense con categoría y contacto (getContactName)', async () => {
    const cid = uuid();
    expect((await push(sb, ORG, 'upsert_contact', { name: 'Agroinsumos DEMO', phone: null, notes: null }, { entityId: cid, baseVersion: 0 })).r.status).toBe('accepted');
    const r = await push(sb, ORG, 'create_expense', {
      occurred_on: today,
      contact_id: cid,
      tax_treatment: 'included',
      source: 'web',
      category: 'fertilizantes',
      total_clp: 35000,
      lines: [{ product_id: null, concept: 'Fertilizante foliar', quantity: '1', unit: 'unidad', unit_price_clp: '35000.0000', line_total_clp: 35000 }],
    });
    expect(r.r.status).toBe('accepted');
    expect(await notebook.getContactName(sb, ORG, cid)).toBe('Agroinsumos DEMO');
    const sum = must(await notebook.getReportSummary(sb, ORG, `${today.slice(0, 8)}01`, today), 'getReportSummary');
    expectKeys(sum, ['sales_clp', 'receipts_clp', 'expenses_clp', 'payments_clp', 'receivable_clp', 'payable_clp', 'net_cash_flow_clp', 'recorded_result_clp', 'documents_count', 'reversed_documents_count', 'in_review_count', 'expenses_by_category'], 'report_summary');
    expect(sum.expenses_by_category.fertilizantes).toBeGreaterThanOrEqual(35000);
  });

  it('abono parcial, abono excedido → en revisión; cuentas y «Requiere revisión» leen lo que muestran', async () => {
    const a = await push(sb, ORG, 'create_settlement', { document_id: saleId, kind: 'receipt', occurred_on: today, amount_clp: 5000, method: 'transfer', notes: null });
    expect(a.r.status).toBe('accepted');
    settlementId = a.r.entity_id;
    const b = await push(sb, ORG, 'create_settlement', { document_id: saleId, kind: 'receipt', occurred_on: today, amount_clp: 99000, method: 'cash', notes: null });
    expect(b.r.status).toBe('conflict');
    expect(b.r.code).toBe('SETTLEMENT_EXCEEDS_BALANCE');
    inReviewId = b.r.entity_id;

    const sts = must(await notebook.getSettlements(sb, ORG, saleId), 'getSettlements');
    expect(sts.map((s) => s.status).sort()).toEqual(['applied', 'in_review']);
    const bal = must(await notebook.getBalances(sb, ORG, [saleId]), 'getBalances').get(saleId)!;
    expect(bal.balance_clp).toBe(7000);
    expect(bal.in_review_count).toBe(1);
    const pending = must(await notebook.listPending(sb, ORG), 'listPending');
    const mine = pending.find((p) => p.balance.document_id === saleId)!;
    expect(mine.document?.id).toBe(saleId);

    expect(await conflicts.countOpenConflicts(sb, ORG)).toBe(1);
    const open = must(await conflicts.listConflicts(sb, ORG, 'open'), 'listConflicts');
    const c = open.find((x) => x.entity_id === inReviewId)!;
    expect(c.conflict_kind).toBe('settlement_exceeds_balance');
    expect(c.entity).toBe('settlements');
    expectKeys(c.server_payload, ['document_id', 'balance_clp', 'document_total_clp', 'applied_clp'], 'sync_conflicts.server_payload');
    expectKeys(c.local_payload, ['amount_clp', 'occurred_on'], 'sync_conflicts.local_payload');
    const byId = must(await notebook.getSettlementsByIds(sb, ORG, [inReviewId]), 'getSettlementsByIds');
    expect(byId.get(inReviewId)?.status).toBe('in_review');

    // revision/conflict-actions.tsx → descartar = reverse_settlement; el servidor cierra el conflicto.
    expect((await push(sb, ORG, 'reverse_settlement', { settlement_id: inReviewId, reason: 'Abono en revisión descartado: superaba el saldo' })).r.status).toBe('accepted');
    expect(await conflicts.countOpenConflicts(sb, ORG)).toBe(0);
  });

  it('reversa bloqueada (SETTLEMENTS_PENDING) → reversar abono → reversa → sustituto (nuevo/page.tsx)', async () => {
    const blocked = await push(sb, ORG, 'reverse_document', { document_id: saleId, reason: 'Precio mal digitado', occurred_on: today });
    expect(blocked.r.status).toBe('rejected');
    expect(blocked.r.code).toBe('SETTLEMENTS_PENDING');
    expect((await push(sb, ORG, 'reverse_settlement', { settlement_id: settlementId, reason: 'Error' })).r.status).toBe('accepted');
    expect((await push(sb, ORG, 'reverse_document', { document_id: saleId, reason: 'Precio mal digitado', occurred_on: today })).r.status).toBe('accepted');
    const reversal = must(await notebook.findReversalOf(sb, ORG, saleId), 'findReversalOf')!;
    expect(reversal.notes).toBe('Precio mal digitado');
    expect(reversal.document_role).toBe('reversal');
    const repl = await push(sb, ORG, 'create_sale', {
      occurred_on: today,
      source: 'web',
      replaces_id: saleId,
      lines: [{ product_id: IDS.tomate, concept: null, quantity: '10.0000', unit: 'kg', unit_price_clp: '1100.0000', line_total_clp: 11000 }],
    });
    expect(repl.r.status).toBe('accepted');
    expect(must(await notebook.findReplacementOf(sb, ORG, saleId), 'findReplacementOf')?.document_role).toBe('replacement');
    expect(must(await notebook.listDocuments(sb, ORG, { state: 'revertido' }), 'listDocuments revertido').some((d) => d.id === saleId)).toBe(true);
  });
});

describe('contactos y conflicto de versión (contacts.ts + revision)', () => {
  it('crear, editar, conflicto, «conservar mi versión», resolver, eliminar', async () => {
    const id = uuid();
    expect((await push(sb, ORG, 'upsert_contact', { name: 'Cliente DEMO', phone: '+56 9 1111 1111', notes: null }, { entityId: id, baseVersion: 0 })).r.status).toBe('accepted');
    expect((await push(sb, ORG, 'upsert_contact', { name: 'Cliente DEMO 2', phone: null, notes: null }, { entityId: id, baseVersion: 1 })).r.status).toBe('accepted');
    const stale = await push(sb, ORG, 'upsert_contact', { name: 'Edición vieja', phone: null, notes: 'x' }, { entityId: id, baseVersion: 1 });
    expect(stale.r.code).toBe('VERSION_CONFLICT');
    const conflict = must(await conflicts.listConflicts(sb, ORG, 'open'), 'listConflicts').find((c) => c.entity_id === id)!;
    expect(conflict.entity).toBe('contacts');
    expect(conflict.local_payload?.name).toBe('Edición vieja');
    const current = must(await contacts.getContactsByIds(sb, ORG, [id]), 'getContactsByIds').get(id)!;
    expect((await push(sb, ORG, 'upsert_contact', { name: 'Edición vieja', phone: null, notes: 'x' }, { entityId: id, baseVersion: current.version })).r.status).toBe('accepted');
    must(await conflicts.resolveConflict(sb, conflict.id, 'kept_local'), 'resolveConflict');
    expect(must(await conflicts.listConflicts(sb, ORG, 'resolved'), 'resolved').some((c) => c.id === conflict.id)).toBe(true);
    expect((await push(sb, ORG, 'delete_contact', {}, { entityId: id, baseVersion: current.version + 1 })).r.status).toBe('accepted');
    expect(must(await contacts.listContacts(sb, ORG), 'listContacts').some((c) => c.id === id)).toBe(false);
    expect(must(await contacts.getContactsByIds(sb, ORG, [id]), 'getContactsByIds').get(id)?.deleted_at).toBeTruthy();
  });

  it('conflicto de eliminación: local_payload.deleted=true (revision/page.tsx lo usa para «Eliminar de todas formas»)', async () => {
    const id = uuid();
    await push(sb, ORG, 'upsert_contact', { name: 'Para borrar', phone: null, notes: null }, { entityId: id, baseVersion: 0 });
    await push(sb, ORG, 'upsert_contact', { name: 'Para borrar 2', phone: null, notes: null }, { entityId: id, baseVersion: 1 });
    const del = await push(sb, ORG, 'delete_contact', {}, { entityId: id, baseVersion: 1 });
    expect(del.r.code).toBe('VERSION_CONFLICT');
    const c = must(await conflicts.listConflicts(sb, ORG, 'open'), 'listConflicts').find((x) => x.entity_id === id)!;
    expect(c.local_payload?.deleted).toBe(true);
  });
});

describe('perfil comercial (profile.ts)', () => {
  it('getOwnProfile (3 lecturas con columnas nombradas y products(name)) + escrituras RPC', async () => {
    const own = must(await profile.getOwnProfile(sb, ORG), 'getOwnProfile');
    const prof = own.profile!;
    expectKeys(prof, ['trade_name', 'status', 'version', 'published_at', 'withdrawn_at', 'updated_at', 'region', 'comuna'], 'supplier_profiles');
    const fields = { trade_name: prof.trade_name, description: 'Hortalizas (DEMO).', region: prof.region, comuna: prof.comuna, offers_pickup: true, offers_delivery: false, delivery_notes: null, capacity_note: null };
    must(await profile.upsertSupplierProfile(sb, ORG, fields, prof.version), 'upsertSupplierProfile');
    const stale = await profile.upsertSupplierProfile(sb, ORG, fields, prof.version);
    expect(stale.ok ? 'ok' : stale.error.code).toBe('VERSION_CONFLICT');

    const spId = uuid();
    must(await profile.upsertSupplierProduct(sb, ORG, { id: spId, product_id: IDS.cebolla, variety: 'Valenciana', unit_codes: ['kg', 'saco'], formats: 'Saco 25 kg', declared_quality: 'Primera', status: 'active' }), 'upsertSupplierProduct');
    const listingId = uuid();
    must(await profile.upsertAvailabilityListing(sb, ORG, { id: listingId, supplier_product_id: spId, quantity: '40.0000', unit_code: 'saco', kind: 'expected', available_from: today, available_until: null, note: null }), 'upsertAvailabilityListing');
    const bad = await profile.upsertAvailabilityListing(sb, ORG, { id: uuid(), supplier_product_id: spId, quantity: '1', unit_code: 'cajon', kind: 'in_stock', available_from: today, available_until: null, note: null });
    expect(bad.ok ? 'ok' : bad.error.code).toBe('UNIT_MISMATCH');

    const after = must(await profile.getOwnProfile(sb, ORG), 'getOwnProfile 2');
    const sp = after.products.find((p) => p.id === spId)!;
    expect(sp.products?.name).toBe('Cebolla');
    expect(after.listings.find((l) => l.id === listingId)?.kind).toBe('expected');
    must(await profile.closeAvailabilityListing(sb, listingId), 'closeAvailabilityListing');
    must(await profile.withdrawSupplierProfile(sb, ORG), 'withdraw');
    must(await profile.publishSupplierProfile(sb, ORG), 'publish');
  });
});

describe('oportunidades, ofertas y pedidos (opportunities.ts + orders.ts)', () => {
  let offerId: string;
  let orderId: string;
  const offerInput = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    request_id: IDS.reqDemo,
    quantity: '50.0000',
    unit_code: 'kg',
    unit_price_clp: '650.0000',
    includes_transport: false,
    tax_treatment: 'excluded' as const,
    delivery_date: null,
    valid_until: endOfDayCL(today),
    quality: null,
    terms: null,
    ...extra,
  });

  it('listRequestsForSupplier / getPurchaseRequest traen lo que muestran las páginas', async () => {
    const list = must(await opps.listRequestsForSupplier(sb, ORG), 'listRequestsForSupplier');
    const req = list.find((r) => r.id === IDS.reqDemo)!;
    expectKeys(req, ['id', 'buyer_trade_name', 'product_name', 'variety', 'quantity', 'remaining_quantity', 'unit_code', 'destination_region', 'destination_comuna', 'window_start', 'window_end', 'expires_at', 'logistics', 'audience', 'status', 'is_direct_to_me', 'my_offer'], 'list_requests_for_supplier.items');
    const one = must(await opps.getPurchaseRequest(sb, IDS.reqDemo), 'getPurchaseRequest');
    expectKeys(one, ['quality', 'payment_terms', 'notes', 'my_offer', 'status', 'audience'], 'get_purchase_request');
  });

  it('submitOffer idempotente + listMyOffers + withdrawOffer', async () => {
    const draftId = uuid();
    const o = must(await opps.submitOffer(sb, ORG, offerInput(draftId)), 'submitOffer');
    expect(o.total_clp).toBe(32500);
    expect(must(await opps.submitOffer(sb, ORG, offerInput(draftId)), 'submitOffer dup').duplicate).toBe(true);
    const mine = must(await opps.listMyOffers(sb, ORG), 'listMyOffers');
    expect(mine.some((x) => x.id === draftId)).toBe(true);
    must(await opps.withdrawOffer(sb, draftId), 'withdrawOffer');
    offerId = uuid();
    must(await opps.submitOffer(sb, ORG, offerInput(offerId, { valid_until: null })), 'submitOffer 2');
    const req = must(await opps.getPurchaseRequest(sb, IDS.reqDemo), 'getPurchaseRequest');
    expectKeys(req.my_offer, ['id', 'quantity', 'unit_code', 'unit_price_clp', 'total_clp', 'includes_transport', 'tax_treatment', 'delivery_date', 'valid_until', 'quality', 'terms', 'status', 'submitted_at'], 'my_offer');
  });

  it('pedido: getOrder (terms_snapshot y eventos), confirmar, entregar, completar, venta enlazada', async () => {
    orderId = (await B1().rpc('select_offer', { p_offer_id: offerId, p_confirm_hours: 48 })).id;
    const o = must(await orders.getOrder(sb, ORG, orderId), 'getOrder')!;
    expectKeys(o, ['id', 'buyer_trade_name', 'supplier_organization_id', 'product_name', 'quantity', 'unit_code', 'unit_price_clp', 'total_clp', 'status', 'confirm_deadline', 'confirmed_at', 'delivered_at', 'completed_at', 'cancelled_at', 'cancelled_reason', 'created_at', 'delivery_events', 'reservation_status', 'sale_document_id'], 'order');
    expectKeys(o.terms_snapshot, ['captured_at', 'variety', 'includes_transport', 'tax_treatment', 'delivery_date', 'logistics', 'destination_comuna', 'destination_region', 'window_start', 'window_end', 'offer_quality', 'offer_terms', 'payment_terms'], 'order.terms_snapshot');
    const c = must(await orders.confirmOrder(sb, orderId), 'confirmOrder');
    expect(c.stock_reserved).toBe(true);
    const early = await orders.completeOrder(sb, orderId);
    expect(early.ok ? 'ok' : early.error.code).toBe('INVALID_STATE');
    const ev = must(await orders.recordDeliveryEvent(sb, orderId, { kind: 'delivered', quantity_delivered: '50.0000', note: null }), 'recordDeliveryEvent');
    expect(ev.order.status).toBe('delivered');
    expectKeys(ev.order.delivery_events[0], ['id', 'kind', 'actor_side', 'quantity_delivered', 'quantity_accepted', 'note', 'created_at'], 'delivery_events');
    const done = must(await orders.completeOrder(sb, orderId), 'completeOrder');
    expect(must(await orders.completeOrder(sb, orderId), 'completeOrder retry').document_id).toBe(done.document_id);
    const sale = must(await notebook.getDocument(sb, ORG, done.document_id), 'getDocument venta')!;
    expect(sale.source).toBe('order');
    expect(must(await notebook.getOrderLinkForDocument(sb, ORG, done.document_id), 'link')?.order_id).toBe(orderId);
    expect(must(await orders.getOrder(sb, ORG, orderId), 'getOrder 2')?.sale_document_id).toBe(done.document_id);
  });

  it('cancelOrder con motivo (productor2, sin inventario: stock_reserved=false)', async () => {
    const ctx2 = must(await ctxApi.getMyContext(sbP2), 'ctx p2');
    expect(ctx2.organizations.find((x) => x.organization_id === IDS.orgP2)?.inventory_enabled).toBe(false);
    const id = uuid();
    must(await opps.submitOffer(sbP2, IDS.orgP2, { ...offerInput(id), quantity: '10.0000', unit_price_clp: '700.0000' }), 'submitOffer p2');
    const created = await B1().rpc('select_offer', { p_offer_id: id, p_confirm_hours: 48 });
    expect(must(await orders.confirmOrder(sbP2, created.id), 'confirmOrder p2').stock_reserved).toBe(false);
    const cancelled = must(await orders.cancelOrder(sbP2, created.id, 'Sin transporte disponible'), 'cancelOrder');
    expect(cancelled.cancelled_reason).toBe('Sin transporte disponible');
  });

  it('[HALLAZGO PW-01, corregido en backend] oferta vencida: no bloquea; se envía una nueva sin retirarla', async () => {
    // Nueva solicitud abierta de empresa1 para que productor2 tenga una oferta vencida.
    const reqId = uuid();
    await B1().rpc('create_purchase_request', {
      p: { buyer_organization_id: IDS.orgB1, id: reqId, product_id: IDS.lechuga, quantity: '100', unit_code: 'kg', expires_at: new Date(Date.now() + 5 * 86400e3).toISOString() },
    });
    const first = uuid();
    must(await opps.submitOffer(sbP2, IDS.orgP2, { ...offerInput(first), request_id: reqId }), 'submitOffer vencible');
    // Una oferta vigente sí bloquea otra (y la UI no muestra el formulario).
    const blocked = await opps.submitOffer(sbP2, IDS.orgP2, { ...offerInput(uuid()), request_id: reqId });
    expect(blocked.ok ? 'ok' : blocked.error.code).toBe('OFFER_ALREADY_EXISTS');
    // Simula el paso del tiempo: la vigencia de la oferta ya pasó.
    await t.admin(`update public.offers set valid_until = now() - interval '1 hour' where id = $1`, [first]);
    const req = must(await opps.getPurchaseRequest(sbP2, reqId), 'getPurchaseRequest');
    expect(req.my_offer?.status).toBe('expired');
    // oportunidades/[id]/page.tsx: con 'expired' se muestra el aviso «Tu oferta venció» y el formulario; no se retira.
    expect(offerBlocksNewOffer(req.my_offer?.status)).toBe(false);
    expect(canWithdrawOffer(req.my_offer?.status)).toBe(false);
    expect(canWithdrawOffer('submitted')).toBe(true);
    expect(canWithdrawOffer('selected')).toBe(false);
    expect(offerBlocksNewOffer('selected')).toBe(true);
    const second = uuid();
    const again = await opps.submitOffer(sbP2, IDS.orgP2, { ...offerInput(second), request_id: reqId });
    expect(again.ok ? 'ok' : again.error.code).toBe('ok');
    const after = must(await opps.getPurchaseRequest(sbP2, reqId), 'getPurchaseRequest tras la nueva');
    expect(after.my_offer).toMatchObject({ id: second, status: 'submitted' });
  });

  it('getOrder (rpc get_order): un pedido de otra organización o inexistente → null (la página muestra «no encontrado»)', async () => {
    expect(must(await orders.getOrder(sbP2, IDS.orgP2, orderId), 'getOrder ajeno')).toBeNull();
    expect(must(await orders.getOrder(sb, ORG, uuid()), 'getOrder inexistente')).toBeNull();
    // Org activa distinta de la del pedido (cookie manipulada): también null.
    expect(must(await orders.getOrder(sb, IDS.orgP2, orderId), 'getOrder otra org activa')).toBeNull();
  });
});

describe('referencias ODEPA con los datos reales versionados (odepa.ts)', () => {
  const DATA = join(__dirname, '..', '..', '..', 'data', 'odepa');

  it('sin datos importados: odepa_status y listBatches vacíos (UI: «Sin referencias importadas»)', async () => {
    const st = must(await odepa.getOdepaStatus(sb), 'getOdepaStatus');
    expect(st.has_data).toBe(false);
    expect(must(await odepa.listBatches(sb), 'listBatches')).toEqual([]);
  });

  it('con el lote real publicado: lecturas con embed import_batches(...) y filtros', async () => {
    const report = JSON.parse(readFileSync(join(DATA, 'sql', 'odepa_f9433fc3.report.json'), 'utf8'));
    for (const s of report.outputs.sql) await t.db.exec(readFileSync(join(DATA, 'sql', String(s.path).split('/').pop()), 'utf8'));
    const st = must(await odepa.getOdepaStatus(sb), 'getOdepaStatus');
    expectKeys(st, ['has_data', 'latest_batch', 'latest_observed_on', 'rejected_imports_since_latest'], 'odepa_status');
    expectKeys(st.latest_batch, ['file_name', 'downloaded_at', 'observed_from', 'observed_to', 'license', 'license_url', 'source_url'], 'odepa_status.latest_batch');
    const batches = must(await odepa.listBatches(sb), 'listBatches');
    expect(batches.length).toBe(1);
    const obs = must(await odepa.listObservations(sb, { productId: IDS.tomate, market: 'Lo Valledor', from: report.dates.scope_min, to: report.dates.scope_max }), 'listObservations');
    expect(obs.length).toBeGreaterThan(0);
    expectKeys(obs[0], ['observed_on', 'market', 'region', 'product_raw', 'variety', 'quality', 'unit_raw', 'price_min', 'price_avg', 'price_max', 'origin', 'import_batches'], 'price_observations');
    expect(obs[0]!.import_batches?.source).toBe('ODEPA');
    expect(obs.every((o) => o.product_id === IDS.tomate && /lo valledor/i.test(o.market))).toBe(true);
  });

  it('[HALLAZGO PW-03, corregido con rpc odepa_markets] listMarkets: el filtro «Mercado» ofrece todos los mercados importados', async () => {
    const all = (await t.asUser(EMAILS.p1).query<{ market: string }>('select distinct market from public.price_observations order by 1')).map((r) => r.market);
    expect(all.length).toBe(12);
    // Una sola RPC agregada en el servidor: el resultado no depende de max-rows de PostgREST.
    const noCap = must(await odepa.listMarkets(new FakeClient(() => t.asUser(EMAILS.p1), fks, Number.POSITIVE_INFINITY)), 'listMarkets sin tope');
    // Con max-rows=1000 (valor por defecto de Supabase):
    const capped = must(await odepa.listMarkets(sb), 'listMarkets max-rows');
    expect({ sinTope: noCap.length, conMaxRows: capped.length }).toEqual({ sinTope: all.length, conMaxRows: all.length });
    expect(capped).toEqual(all);
    expect(noCap).toEqual(all);
  });
});

describe('exportación (export.ts) y lecturas: ninguna usa select(*) sobre columnas ocultas', () => {
  it('buildExport documentos / líneas / abonos', async () => {
    const docs = must(await exporter.buildExport(sb, ORG, 'documentos'), 'export documentos');
    expect(docs.rows).toBeGreaterThan(3);
    expect(docs.csv.startsWith('﻿id_documento,')).toBe(true);
    const lines = must(await exporter.buildExport(sb, ORG, 'lineas'), 'export lineas');
    expect(lines.csv).toContain('Tomate');
    const ab = must(await exporter.buildExport(sb, ORG, 'abonos'), 'export abonos');
    expect(ab.csv).toContain(',reversal,'); // reversas de abonos incluidas (el abono en revisión se descartó antes)
  });

  it('ningún select de la app pidió * (todas las lecturas registradas por el emulador)', () => {
    const star = sb.log.filter((l: { cols: string }) => splitTop(l.cols).includes('*'));
    expect(star).toEqual([]);
    const tables = new Set(sb.log.map((l: { table: string }) => l.table));
    for (const tb of ['financial_documents', 'document_lines', 'settlements', 'document_balances', 'contacts', 'sync_conflicts', 'stock_movements', 'supplier_profiles', 'supplier_products', 'availability_listings', 'offers', 'import_batches', 'price_observations', 'order_document_links', 'products', 'units', 'expense_categories']) {
      expect(tables.has(tb), `lectura de ${tb} no ejercitada`).toBe(true);
    }
  });
});

describe('roles de la organización productora (collaborator / advisor) con las mismas funciones de la app', () => {
  const COLLAB = 'colaborador-contrato-web@demo.hortinexo.test';
  const ADVISOR = 'asesor-contrato-web@demo.hortinexo.test';
  let sbCollab: any;
  let sbAdvisor: any;

  beforeAll(async () => {
    for (const [email, role] of [[COLLAB, 'collaborator'], [ADVISOR, 'advisor']] as const) {
      const id = await t.createUser(email);
      await t.admin(`insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)`, [id, ORG, role]);
    }
    sbCollab = new FakeClient(() => t.asUser(COLLAB), fks);
    sbAdvisor = new FakeClient(() => t.asUser(ADVISOR), fks);
  });

  it('my_context entrega el rol que usan canWrite/isOwner (labels.ts)', async () => {
    const c = must(await ctxApi.getMyContext(sbCollab), 'ctx collab');
    expect(ctxApi.pickActiveOrg(c, ORG)?.role).toBe('collaborator');
    const a = must(await ctxApi.getMyContext(sbAdvisor), 'ctx advisor');
    expect(ctxApi.pickActiveOrg(a, ORG)?.role).toBe('advisor');
  });

  it('advisor: sync_push se rechaza y la UI lo puede explicar (describeBatchError / describePushResult)', async () => {
    const op = buildOperation('upsert_contact', { name: 'No debería', phone: null, notes: null, client_recorded_at: new Date().toISOString() }, { entityId: uuid(), baseVersion: 0 });
    const out = await pushOperations(sbAdvisor, ORG, uuid(), [op]);
    const code = out.ok ? (out.results[0] as any)?.status + ':' + (out.results[0] as any)?.code : out.error.code;
    expect(code).toMatch(/FORBIDDEN/);
  });

  // [PW-04, corregido en backend] export.ts usa rpc('export_notebook'): require_role(owner) + auditoría.
  it('[PW-04] collaborator y advisor: la exportación (exportar/page.tsx → buildExport) se deniega en el servidor', async () => {
    // spec §5 (tabla de roles): «Colaborador productor … No exportar … si no está autorizado».
    for (const client of [sbCollab, sbAdvisor]) {
      const r = await exporter.buildExport(client, ORG, 'documentos');
      expect(r.ok ? `exportó ${r.data.rows} filas` : r.error.code).toBe('FORBIDDEN');
    }
    // El titular sí, y cada exportación queda auditada con su autor.
    const before = (await t.admin<{ n: number }>(`select count(*)::int n from public.audit_events where action = 'export' and organization_id = $1`, [ORG]))[0]!.n;
    must(await exporter.buildExport(sb, ORG, 'abonos'), 'export owner');
    const audit = await t.admin<{ reason: string; actor_user_id: string }>(`select reason, actor_user_id from public.audit_events where action = 'export' and organization_id = $1 order by id`, [ORG]);
    expect(audit.length).toBe(before + 1);
    expect(audit.at(-1)).toEqual({ reason: 'settlements', actor_user_id: t.userId(EMAILS.p1) });
  });
});

describe('redirección segura tras iniciar sesión (safe-redirect.ts, PW-02)', () => {
  it('acepta rutas internas y conserva la consulta', () => {
    expect(safeInternalPath('/inicio')).toBe('/inicio');
    expect(safeInternalPath('/pedidos/abc?x=1')).toBe('/pedidos/abc?x=1');
    expect(safeInternalPath('/registros%2Fnuevo')).toBe('/registros%2Fnuevo');
  });

  it('rechaza destinos externos, incluidos los que el analizador WHATWG normaliza a otro origen', () => {
    const evil = ['//evil.com', '/\\evil.com', '/\t/evil.com', '/\n/evil.com', '/\r\n/evil.com', '/\u0000/evil.com', ' /evil', 'https://evil.com', 'javascript:alert(1)', '/ /evil.com', '', null, undefined, 42];
    for (const v of evil) {
      const out = safeInternalPath(v);
      expect(out, JSON.stringify(v)).toBe('/inicio');
    }
    // Comprobación independiente: lo que devuelve, resuelto como lo haría el navegador, queda en el mismo origen.
    for (const v of ['/\t/evil.com', '/%09/evil.com', '/.//evil.com', '/..//evil.com', '/a/../..//evil.com']) {
      const out = safeInternalPath(v);
      expect(new URL(out, 'https://app.example').origin, `${JSON.stringify(v)} → ${out}`).toBe('https://app.example');
    }
  });
});
