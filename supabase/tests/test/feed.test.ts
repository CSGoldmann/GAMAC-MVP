/**
 * Feed de cambios: sync_pull / sync_bootstrap (14.4, 14.7; D05). CA30, CA11 (cursor), CA25 (resync).
 *
 * PGlite es una sola conexión: no hay transacciones concurrentes reales. CA30 se simula de dos formas:
 *  1) con la función interna private.sync_pull_page() y un xmin explícito («la transacción A sigue abierta»);
 *  2) con filas de change_log cuyo txid es FUTURO (≥ xmin del snapshot actual = transacción no terminada),
 *     que la RPC real no entrega hasta que el contador de transacciones las supera.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, IDS, TestDb, expectCode, expectDenied, op, saleOp, uuid, type Operation } from '../src/harness';

let t: TestDb;
const ORG = IDS.orgP2;
const DEV = uuid();

beforeAll(async () => {
  t = await TestDb.create();
});
afterAll(async () => t?.close());

const p2 = () => t.asUser(EMAILS.p2);
const push = async (ops: Operation[]) =>
  (await p2().rpc('sync_push', { p_organization_id: ORG, p_device_id: DEV, p_operations: ops })).results as any[];
const pull = (cursor: string | null, limit = 200) =>
  p2().rpc('sync_pull', { p_organization_id: ORG, p_cursor: cursor, p_limit: limit });

async function pullAll(cursor: string) {
  const changes: any[] = [];
  let c = cursor;
  for (let i = 0; i < 50; i++) {
    const r = await pull(c, 2);
    changes.push(...r.changes);
    c = r.cursor;
    if (!r.has_more) break;
  }
  return { changes, cursor: c };
}

async function txidsOf(entityId: string) {
  const rows = await t.admin<{ txid: string }>(
    'select txid::text from public.change_log where entity_id = $1 order by id', [entityId]);
  return rows.map((r) => BigInt(r.txid));
}

describe('sync_bootstrap y sync_pull', () => {
  it('bootstrap entrega instantánea autorizada + cursor; pull posterior solo trae lo nuevo', async () => {
    const boot = await p2().rpc('sync_bootstrap', { p_organization_id: ORG });
    expect(boot.organization).toMatchObject({ id: ORG, kind: 'producer', is_demo: true });
    expect(Object.keys(boot.snapshot).sort()).toEqual(
      ['contacts', 'crop_cycles', 'document_lines', 'financial_documents', 'harvest_lots', 'products', 'settlements', 'stock_movements', 'units']);
    expect(boot.snapshot.products.length).toBeGreaterThanOrEqual(20);
    expect(boot.snapshot.financial_documents).toEqual([]);

    const empty = await pull(boot.cursor);
    expect(empty.changes).toEqual([]);
    expect(empty.has_more).toBe(false);

    const contact = op('upsert_contact', { name: 'Contacto DEMO feed' });
    const sale = saleOp({ quantity: '12.5', price: '840' }, {}, { occurred_on: '2026-11-25' });
    await push([contact, sale]);
    const r = await pull(empty.cursor);
    const ids = r.changes.map((c: any) => `${c.entity}:${c.entity_id}`);
    expect(ids).toContain(`contacts:${contact.entity_id}`);
    expect(ids).toContain(`financial_documents:${sale.entity_id}`);
    const line = r.changes.find((c: any) => c.entity === 'document_lines');
    expect(line.data.quantity).toBe('12.5000'); // decimales como cadena (D03)
    expect(line.data.line_total_clp).toBe(10500);
    // Un segundo pull con el cursor nuevo no repite nada.
    const again = await pull(r.cursor);
    expect(again.changes).toEqual([]);
  });

  it('paginación: entrega todo exactamente una vez con has_more', async () => {
    const start = (await pull(null)).cursor ?? null;
    const base = await pullAll(start);
    const ops = Array.from({ length: 5 }, (_, i) => op('upsert_contact', { name: `Contacto DEMO pag ${i}` }));
    await push(ops);
    const { changes } = await pullAll(base.cursor);
    const contactIds = changes.filter((c: any) => c.entity === 'contacts').map((c: any) => c.entity_id);
    expect(contactIds.sort()).toEqual(ops.map((o) => o.entity_id).sort());
    expect(new Set(contactIds).size).toBe(5);
  });

  it('tombstone: contacto eliminado llega como op delete', async () => {
    const c = op('upsert_contact', { name: 'Contacto DEMO a borrar' });
    await push([c]);
    const cur = (await pullAll((await pull(null)).cursor)).cursor;
    await push([op('delete_contact', {}, { entity_id: c.entity_id, base_version: 1 })]);
    const r = await pull(cur);
    const ch = r.changes.find((x: any) => x.entity_id === c.entity_id);
    expect(ch.op).toBe('delete');
    expect(ch.data.deleted_at).not.toBeNull();
  });
});

describe('CA30 — una transacción antigua que termina después de otra ya confirmada', () => {
  it('con xmin explícito: el commit tardío (txid menor) no queda detrás del cursor', async () => {
    const cur0 = (await pullAll((await pull(null)).cursor)).cursor;
    // A = transacción «antigua» (txid menor); B = transacción posterior ya confirmada.
    const a = op('upsert_contact', { name: 'Contacto DEMO transacción A' });
    const b = op('upsert_contact', { name: 'Contacto DEMO transacción B' });
    await push([a]);
    await push([b]);
    const [txA] = await txidsOf(a.entity_id);
    const [txB] = await txidsOf(b.entity_id);
    expect(txA < txB).toBe(true);

    const page = async (cursor: string, xmin: bigint) =>
      (await t.admin<{ r: any }>(`select private.sync_pull_page($1, $2, 200, $3::text::xid8) as r`, [ORG, cursor, xmin.toString()]))[0].r;

    // Mientras A «sigue abierta» (xmin = txA), B ya confirmó pero NO se entrega: el cursor no avanza más allá de A.
    const whileOpen = await page(cur0, txA);
    expect(whileOpen.changes.map((c: any) => c.entity_id)).not.toContain(b.entity_id);
    expect(whileOpen.changes.map((c: any) => c.entity_id)).not.toContain(a.entity_id);

    // A termina (xmin > txB): se entregan ambas, A antes que B.
    const afterCommit = await page(whileOpen.cursor, txB + 1n);
    const ids = afterCommit.changes.map((c: any) => c.entity_id);
    expect(ids).toEqual(expect.arrayContaining([a.entity_id, b.entity_id]));
    expect(ids.indexOf(a.entity_id)).toBeLessThan(ids.indexOf(b.entity_id));

    // Y una sola vez.
    const after = await page(afterCommit.cursor, txB + 100n);
    expect(after.changes.map((c: any) => c.entity_id)).not.toContain(a.entity_id);
    expect(after.changes.map((c: any) => c.entity_id)).not.toContain(b.entity_id);
  });

  it('con la RPC real: filas de un txid aún no terminado no se entregan; luego llegan una vez', async () => {
    const c = op('upsert_contact', { name: 'Contacto DEMO commit tardío' });
    await push([c]);
    const cur = (await pullAll((await pull(null)).cursor)).cursor;
    // Simula una transacción en curso: fila con txid futuro (≥ xmin del snapshot de cualquier lectura actual).
    const [{ next }] = await t.admin<{ next: string }>(`select (pg_snapshot_xmax(pg_current_snapshot())::text::bigint + 3)::text as next`);
    await t.admin(
      `insert into public.change_log (txid, organization_id, entity, entity_id, op) values ($1::text::xid8, $2, 'contacts', $3, 'upsert')`,
      [next, ORG, c.entity_id]);
    const hidden = await pull(cur);
    expect(hidden.changes.map((x: any) => x.entity_id)).not.toContain(c.entity_id);
    expect(hidden.cursor).toBeDefined();
    // Avanza el contador de transacciones (las transacciones «terminan»).
    for (let i = 0; i < 6; i++) await t.admin('select pg_current_xact_id()');
    const visible = await pull(hidden.cursor);
    expect(visible.changes.filter((x: any) => x.entity_id === c.entity_id)).toHaveLength(1);
    const once = await pull(visible.cursor);
    expect(once.changes.map((x: any) => x.entity_id)).not.toContain(c.entity_id);
  });
});

describe('CA11 / CA25 — cursores ajenos y vencidos', () => {
  it('CA11 — cuenta A con cursor u organización de B: acceso denegado sin contenido', async () => {
    const curB = (await pull(null)).cursor;
    const p1 = t.asUser(EMAILS.p1);
    await expectCode(p1.rpc('sync_pull', { p_organization_id: IDS.orgP1, p_cursor: curB }), 'INVALID_CURSOR');
    await expectCode(p1.rpc('sync_pull', { p_organization_id: ORG, p_cursor: curB }), 'FORBIDDEN');
    await expectCode(p1.rpc('sync_bootstrap', { p_organization_id: ORG }), 'FORBIDDEN');
    await expectCode(p1.rpc('sync_pull', { p_organization_id: IDS.orgP1, p_cursor: 'no-es-un-cursor' }), 'INVALID_CURSOR');
  });

  it('CA25 — cursor más antiguo que la retención → resync_required (no lista vacía)', async () => {
    const cur = (await pull(null)).cursor;
    const decoded = JSON.parse(Buffer.from(cur, 'base64').toString('utf8'));
    const old = Buffer.from(JSON.stringify({ ...decoded, ts: '2025-01-01T00:00:00Z' })).toString('base64');
    const r = await pull(old);
    expect(r).toMatchObject({ resync_required: true, reason: 'CURSOR_EXPIRED' });
  });

  it('prune_change_log: cursores anteriores a lo purgado exigen resync; solo servidor', async () => {
    const oldCursor = (await p2().rpc('sync_bootstrap', { p_organization_id: ORG })).cursor;
    await push([op('upsert_contact', { name: 'Contacto DEMO antes de purga' })]);
    await t.admin(`update public.change_log set created_at = now() - interval '200 days' where organization_id = $1`, [ORG]);
    // authenticated ni siquiera tiene EXECUTE (42501 de Postgres).
    await expectDenied(p2().rpc('prune_change_log'));
    const pr = await t.asService().rpc('prune_change_log');
    expect(pr.deleted).toBeGreaterThan(0);
    const r = await pull(oldCursor);
    expect(r).toMatchObject({ resync_required: true });
    // Bootstrap nuevo vuelve a funcionar.
    const boot = await p2().rpc('sync_bootstrap', { p_organization_id: ORG });
    const ok = await pull(boot.cursor);
    expect(ok.resync_required).toBeUndefined();
    expect(Array.isArray(ok.changes)).toBe(true);
  });

  it('demo_reset cambia la época: cursores anteriores → resync_required EPOCH_CHANGED', async () => {
    const boot = await p2().rpc('sync_bootstrap', { p_organization_id: ORG });
    await t.asService().rpc('demo_reset');
    const r = await pull(boot.cursor);
    expect(r).toMatchObject({ resync_required: true, reason: 'EPOCH_CHANGED' });
  });
});
