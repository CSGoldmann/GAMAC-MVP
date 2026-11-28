/**
 * Pruebas contractuales: los ejemplos de contracts/*.json se ejecutan contra la base real (15.5).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAILS, TestDb, op } from '../src/harness';

const contracts = join(__dirname, '..', '..', '..', 'contracts');
const commands = JSON.parse(readFileSync(join(contracts, 'commands.example.json'), 'utf8'));
const conflict = JSON.parse(readFileSync(join(contracts, 'conflict.example.json'), 'utf8'));

let t: TestDb;
beforeAll(async () => {
  t = await TestDb.create();
});
afterAll(async () => t?.close());

const strip = (r: any) => {
  const { server_time, ...rest } = r;
  return rest;
};

describe('contracts/commands.example.json', () => {
  it('el lote de ejemplo produce exactamente la respuesta documentada', async () => {
    const p2 = t.asUser(EMAILS.p2);
    const res = await p2.rpc('sync_push', commands.request);
    expect(strip(res)).toEqual(strip(commands.response));
    // Reintento → duplicate, como documenta other_result_examples.duplicate.
    const again = await p2.rpc('sync_push', { ...commands.request, p_operations: [commands.request.p_operations[1]] });
    expect(again.results[0]).toEqual(commands.other_result_examples.duplicate);
  });

  it('los comandos adicionales documentados se aceptan en orden', async () => {
    const p2 = t.asUser(EMAILS.p2);
    const m = commands.more_commands;
    const ops = [m.reverse_settlement, m.reverse_document, m.replacement_sale, m.delete_contact, m.record_harvest, m.record_stock_movement];
    const res = await p2.rpc('sync_push', { p_organization_id: commands.request.p_organization_id, p_device_id: commands.request.p_device_id, p_operations: ops });
    expect(res.results.map((r: any) => [r.command, r.status, r.code])).toEqual(ops.map((o) => [o.command, 'accepted', undefined]));
  });
});

describe('contracts/conflict.example.json', () => {
  it('VERSION_CONFLICT tiene la forma documentada', async () => {
    const p2 = t.asUser(EMAILS.p2);
    const org = commands.request.p_organization_id;
    const dev = commands.request.p_device_id;
    const c = op('upsert_contact', { name: 'Cliente DEMO conflicto' });
    await p2.rpc('sync_push', { p_organization_id: org, p_device_id: dev, p_operations: [c] });
    await p2.rpc('sync_push', { p_organization_id: org, p_device_id: dev, p_operations: [op('upsert_contact', { name: 'v2' }, { entity_id: c.entity_id, base_version: 1 })] });
    const res = await p2.rpc('sync_push', { p_organization_id: org, p_device_id: dev, p_operations: [op('upsert_contact', { name: 'v2-b' }, { entity_id: c.entity_id, base_version: 1 })] });
    const r = res.results[0];
    expect(Object.keys(r).sort()).toEqual(Object.keys(conflict.version_conflict).sort());
    expect(Object.keys(r.server_data).sort()).toEqual(Object.keys(conflict.version_conflict.server_data).sort());
    const [row] = await p2.query('select * from public.sync_conflicts where id = $1', [r.conflict_id]);
    expect(Object.keys(row).sort()).toEqual([...Object.keys(conflict.sync_conflicts_row), 'created_by'].sort());
  });
});
