/**
 * Importación ODEPA reproducible (spec 10.1–10.4, RF14; D10): CA20 (reimportar sin duplicar + historial),
 * CA21 (cambio de columnas → lote rechazado, se conserva la última versión válida), validación mínimo ≤ promedio ≤
 * máximo, cuarentena, productos desconocidos sin mapear y lectura de price_observations por authenticated.
 *
 * Los fixtures (supabase/tests/fixtures/odepa) son FIXTURE DE PRUEBA: mismo formato que el archivo real,
 * valores ficticios. El SQL se ejecuta como postgres, igual que en el SQL Editor de Supabase.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-ignore módulo JS sin declaraciones de tipos
import { fetchResource } from '../../../scripts/odepa/fetch.mjs';
// @ts-ignore módulo JS sin declaraciones de tipos
import { analyze, buildSql, buildSubsetCsv, cmpDecimal, kgPerUnit, loadProductMap, parseNumber, sourceFromCkan } from '../../../scripts/odepa/import.mjs';
import { EMAILS, IDS, TestDb, expectCode, expectDenied } from '../src/harness';

const FIX = join(__dirname, '..', 'fixtures', 'odepa');
const fixture = (name: string) => readFileSync(join(FIX, name));
const productMap = loadProductMap();
const PIMENTON = '10000000-0000-4000-8000-000000000009';

const source = (fileName: string, downloadedAt: string) => ({
  source_url: `https://example.invalid/fixture/${fileName}`,
  resource_id: 'fixture-de-prueba',
  file_name: fileName,
  license: 'FIXTURE DE PRUEBA (no son precios reales)',
  downloaded_at: downloadedAt,
});

function analyzeFixture(name: string, downloadedAt: string, opts: Record<string, any> = {}) {
  return analyze(fixture(name), { source: source(name, downloadedAt), productMap, maxQuarantineRatio: 0.5, ...opts });
}

let t: TestDb;
beforeAll(async () => {
  t = await TestDb.create();
});
afterAll(async () => t?.close());

/** Ejecuta el SQL generado como postgres (SQL Editor) y devuelve el resultado de odepa_finish. */
async function runSql(a: any, opts: Record<string, any> = {}) {
  const files = buildSql(a, opts);
  for (const f of files) await t.db.exec(f.sql);
  const [run] = await t.admin<any>('select * from public.import_runs order by started_at desc, finished_at desc limit 1');
  return { files, run };
}

const obsCount = async () => (await t.admin<{ n: number }>('select count(*)::int as n from public.price_observations'))[0].n;
const runsOf = (sha: string) =>
  t.admin<any>(`select r.* from public.import_runs r join public.import_batches b on b.id = r.batch_id
    where b.sha256 = $1 order by r.started_at, r.finished_at`, [sha]);

const READ_COLS = 'id, batch_id, observed_on, region, market, product_raw, product_id, variety, quality, unit_raw, kg_per_unit, origin, volume, price_min, price_max, price_avg';

describe('importador (scripts/odepa/import.mjs): análisis sin base', () => {
  it('números en coma decimal; faltante ≠ cero; punto sin coma es ambiguo', () => {
    expect(parseNumber('17666,6666')).toEqual({ ok: true, value: '17666.6666' });
    expect(parseNumber('4000,0000')).toEqual({ ok: true, value: '4000' });
    expect(parseNumber('1.234,5')).toEqual({ ok: true, value: '1234.5' });
    expect(parseNumber('')).toEqual({ ok: true, value: null });
    expect(parseNumber('1.234')).toMatchObject({ ok: false, reason: 'AMBIGUOUS_NUMBER' });
    expect(parseNumber('12.5')).toMatchObject({ ok: false, reason: 'AMBIGUOUS_NUMBER' });
    expect(parseNumber('abc')).toMatchObject({ ok: false, reason: 'INVALID_NUMBER' });
    expect(parseNumber('-5')).toMatchObject({ ok: false, reason: 'INVALID_NUMBER' });
    expect(cmpDecimal('17666.6666', '17666.67')).toBe(-1);
  });

  it('kg por unidad solo si la unidad lo declara de forma exacta (CA17)', () => {
    expect(kgPerUnit('$/kilo')).toBe('1');
    expect(kgPerUnit('$/saco 25 kilos')).toBe('25');
    expect(kgPerUnit('$/caja 18 kilos')).toBe('18');
    expect(kgPerUnit('$/atado 1,5 a 2 kilos')).toBeNull();
    expect(kgPerUnit('$/docena de atados (6 kilos)')).toBeNull();
    expect(kgPerUnit('$/caja 15 kilos empedrada')).toBeNull();
    expect(kgPerUnit('$/caja 18 unidades')).toBeNull();
  });

  it('detecta UTF-8 con BOM, coma y CRLF; valida filas y manda las inválidas a cuarentena con motivo', () => {
    const a = analyzeFixture('odepa_fixture_v1.csv', '2026-11-21T12:00:00Z');
    expect(a.status).toBe('validated');
    expect(a.format).toMatchObject({ encoding: 'utf-8', bom: true, delimiter: ',', line_ending: 'CRLF' });
    expect(a.counts).toMatchObject({ data_rows: 14, valid_rows: 8, quarantined_rows: 5, duplicates_in_file: 1, key_collisions: 0 });
    expect(a.quarantine.map((q: any) => [q.n, q.reason.split(':')[0]])).toEqual([
      [7, 'PRICE_ORDER'], [8, 'INVALID_DATE'], [9, 'INVALID_NUMBER'], [10, 'NO_PRICE'], [13, 'AMBIGUOUS_NUMBER'],
    ]);
    // Desconocidos: sin product_id (nunca «el más parecido»: Ramas de apio ≠ Apio).
    const byProduct = Object.fromEntries(a.rows.map((r: any) => [`${r.dims.product_raw}|${r.dims.quality}`, r.product_id]));
    expect(byProduct['Albahaca|Primera']).toBeNull();
    expect(byProduct['Ramas de apio|Primera']).toBeNull();
    expect(byProduct['Pimiento|Primera']).toBe(PIMENTON);
    expect(byProduct['Tomate|Primera']).toBe(IDS.tomate);
    expect(a.products.unmapped).toEqual({ Albahaca: 1, 'Ramas de apio': 1 });
  });

  it('detecta windows-1252 con punto y coma y LF', () => {
    const a = analyzeFixture('odepa_fixture_latin1_puntoycoma.csv', '2026-11-21T12:00:00Z');
    expect(a.format).toMatchObject({ encoding: 'windows-1252', bom: false, delimiter: ';', line_ending: 'LF' });
    expect(a.status).toBe('validated');
    expect(a.rows.map((r: any) => r.dims.region)).toEqual(['Región Metropolitana de Santiago', 'Región Metropolitana de Santiago', 'Región Metropolitana de Santiago']);
    expect(a.rows.map((r: any) => r.dims.subsector)).toContain('Hortalizas y tubérculos');
  });

  it('columnas cambiadas → rechazado con detalle de faltantes y extras (CA21)', () => {
    const a = analyzeFixture('odepa_fixture_columnas_cambiadas.csv', '2026-11-27T12:00:00Z');
    expect(a.status).toBe('rejected');
    expect(a.errors[0]).toMatchObject({ code: 'SCHEMA_MISMATCH', missing: ['Precio promedio'], unexpected: ['Precio medio', 'Moneda'] });
    expect(a.rows).toEqual([]);
  });

  it('demasiadas filas en cuarentena → rechazado (posible cambio de formato)', () => {
    const a = analyze(fixture('odepa_fixture_v1.csv'), { source: source('odepa_fixture_v1.csv', '2026-11-21T12:00:00Z'), productMap });
    expect(a.status).toBe('rejected');
    expect(a.errors.map((e: any) => e.code)).toEqual(['QUARANTINE_RATIO_EXCEEDED']);
  });

  it('filtros: solo productos del catálogo y desde-fecha; el subconjunto conserva el formato original', () => {
    const a = analyzeFixture('odepa_fixture_v1.csv', '2026-11-21T12:00:00Z', { filters: { onlyMapped: true, since: '2026-11-01' } });
    expect(a.rows.every((r: any) => r.product_id && r.date >= '2026-11-01')).toBe(true);
    expect(a.counts.in_scope_valid).toBe(5); // Tomate×2, Lechuga, Papa, Cebolla (sin Albahaca, Ramas de apio ni Pimiento antiguo)
    const csv = buildSubsetCsv(a, fixture('odepa_fixture_v1.csv'));
    const original = fixture('odepa_fixture_v1.csv').toString('utf8').split('\r\n');
    const lines = csv.split('\r\n').filter(Boolean);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(lines.every((l: string) => original.includes(l))).toBe(true);
  });

  it('exige linaje: sin licencia o fecha de descarga no genera nada', () => {
    expect(() => analyze(fixture('odepa_fixture_v1.csv'), { source: { ...source('x.csv', '2026-11-21T12:00:00Z'), license: '' }, productMap }))
      .toThrow(/license/);
  });
});

describe('importación en la base (PGlite)', () => {
  let shaV1 = '';
  let shaV2 = '';

  it('sin importaciones: odepa_status sin datos y price_observations vacía para authenticated', async () => {
    const st = await t.asUser(EMAILS.p1).rpc('odepa_status');
    expect(st).toMatchObject({ has_data: false, latest_batch: null, last_import_at: null, rejected_imports_since_latest: 0 });
    expect(await t.asUser(EMAILS.p1).query(`select ${READ_COLS} from public.price_observations`)).toEqual([]);
  });

  it('solo postgres/service_role importa: authenticated y anon no ejecutan private.odepa_*', async () => {
    await expectDenied(t.asUser(EMAILS.p1).query(`select private.odepa_begin('{}'::jsonb)`));
    await expectDenied(t.asUser(EMAILS.p1).query(`select private.odepa_ingest('[]'::jsonb)`));
    await expectDenied(t.asAnon().query(`select private.odepa_finish('{}'::jsonb)`));
    await expectDenied(t.asAnon().rpc('odepa_status'));
    // Ingesta fuera de una importación abierta (archivo incompleto) → error explícito.
    await expectCode(t.asService().query(`select private.odepa_ingest('[]'::jsonb)`), 'ODEPA_NO_OPEN_RUN');
  });

  it('CA20: importar el lote base publica observaciones; reimportar el mismo archivo no duplica y deja historial', async () => {
    const a = analyzeFixture('odepa_fixture_v1.csv', '2026-11-21T12:00:00Z');
    shaV1 = a.batch.sha256;
    const first = await runSql(a, { chunkSize: 3 });
    expect(first.run).toMatchObject({ outcome: 'published', rows_received: 8, rows_inserted: 8, rows_quarantined: 5 });
    expect(await obsCount()).toBe(8);

    const again = await runSql(analyzeFixture('odepa_fixture_v1.csv', '2026-11-21T12:00:00Z'));
    expect(again.run).toMatchObject({ outcome: 'published', rows_received: 8, rows_inserted: 0, rows_unchanged: 8 });
    expect(await obsCount()).toBe(8);

    const batches = await t.admin<any>('select * from public.import_batches where sha256 = $1', [shaV1]);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject({ status: 'published', rows_total: 14, rows_valid: 8, rows_quarantined: 5, schema_version: 'odepa-mayoristas-v1', encoding: 'utf-8', delimiter: ',' });
    expect(batches[0].observed_from.toISOString().slice(0, 10)).toBe('2026-10-01');
    expect((await runsOf(shaV1)).map((r: any) => r.outcome)).toEqual(['published', 'published']);
    // Cuarentena idempotente (unique batch_id + row_number), con motivo y valores originales.
    const q = await t.admin<any>('select row_number, reason, raw from public.import_quarantine order by row_number');
    expect(q.map((r: any) => r.row_number)).toEqual([7, 8, 9, 10, 13]);
    expect(q[0].reason).toMatch(/^PRICE_ORDER/);
    expect(q[2].raw[10]).toBe('abc');
  });

  it('normalización reversible: valores originales en raw; faltantes quedan null, nunca cero', async () => {
    const rows = await t.admin<any>(`select product_raw, product_id, quality, unit_raw, kg_per_unit, volume, price_min, price_max, price_avg, raw
      from public.price_observations order by source_row`);
    const papa = rows.find((r: any) => r.product_raw === 'Papa');
    expect(papa.volume).toBeNull();
    expect(papa.raw[10]).toBe('');
    const cebolla = rows.find((r: any) => r.product_raw === 'Cebolla');
    expect([cebolla.price_min, cebolla.price_max, cebolla.price_avg]).toEqual([null, null, '4500.5000']);
    expect(cebolla.raw[13]).toBe('4500,5000');
    expect(cebolla.kg_per_unit).toBe('18.0000');
    const lechuga = rows.find((r: any) => r.product_raw === 'Lechuga');
    expect(lechuga.kg_per_unit).toBeNull(); // «$/caja 18 unidades»: sin equivalencia en kg
    const tomate = rows.find((r: any) => r.product_raw === 'Tomate' && r.quality === 'Primera');
    expect(tomate.raw).toEqual(['2026-11-16', '13', 'Región Metropolitana de Santiago', 'Mercado FIXTURE DE PRUEBA (no son precios reales)',
      'Hortalizas y tubérculos', 'Tomate', 'Larga vida', 'Primera', '$/caja 18 kilos', 'Región FIXTURE', '100', '1000,0000', '2000,0000', '1500,0000']);
    expect(rows.filter((r: any) => r.product_id === null).map((r: any) => r.product_raw).sort()).toEqual(['Albahaca', 'Ramas de apio']);
  });

  it('authenticated (productor y empresa) lee price_observations publicadas nombrando columnas', async () => {
    for (const email of [EMAILS.p1, EMAILS.b1]) {
      const rows = await t.asUser(email).query<any>(
        `select ${READ_COLS} from public.price_observations where product_id = $1 order by observed_on desc, quality`, [IDS.tomate]);
      expect(rows.map((r) => [r.quality, r.price_avg, r.unit_raw])).toEqual([['Primera', '1500.0000', '$/caja 18 kilos'], ['Segunda', '1000.0000', '$/caja 18 kilos']]);
      const batches = await t.asUser(email).query<any>('select id, source_url, license, downloaded_at, status from public.import_batches');
      expect(batches.map((b) => b.status)).toEqual(['published']);
    }
    await expectDenied(t.asAnon().query('select id from public.price_observations'));
    for (const rel of ['import_runs', 'price_observation_revisions', 'import_quarantine']) {
      await expectDenied(t.asUser(EMAILS.p1).query(`select * from public.${rel} limit 1`));
    }
    await expectDenied(t.asUser(EMAILS.p1).query(`update public.price_observations set price_avg = 1`));
  });

  it('el servidor revalida: una fila con mínimo > máximo enviada a mano va a cuarentena, no a observaciones', async () => {
    const raw = ['2026-11-19', '13', 'R', 'Mercado FIXTURE manual', 'S', 'Tomate', 'X', 'Primera', '$/kilo', 'O', '1', '900,0000', '100,0000', '500,0000'];
    const before = await obsCount();
    await t.db.exec(`begin;
      select private.odepa_begin('${JSON.stringify({ sha256: 'f'.repeat(64), source_url: 'https://example.invalid/manual', file_name: 'manual.csv', license: 'FIXTURE DE PRUEBA', downloaded_at: '2026-11-21T00:00:00Z', proposed_status: 'validated' })}'::jsonb);
      select private.odepa_ingest('${JSON.stringify([[2, '2026-11-19', '1', '900', '100', '500', IDS.tomate, '1', raw]])}'::jsonb);
      select private.odepa_finish('{"status":"published"}'::jsonb);
      commit;`);
    expect(await obsCount()).toBe(before);
    const [q] = await t.admin<any>(`select q.reason from public.import_quarantine q join public.import_batches b on b.id = q.batch_id where b.sha256 = $1`, ['f'.repeat(64)]);
    expect(q.reason).toMatch(/^SERVER_VALIDATION: no cumple mínimo/);
    const [b] = await t.admin<any>('select status from public.import_batches where sha256 = $1', ['f'.repeat(64)]);
    expect(b.status).toBe('validated'); // sin observaciones no se publica (outcome 'empty')
    const [r] = await runsOf('f'.repeat(64));
    expect(r.outcome).toBe('empty');
  });

  it('descarga posterior con revisión de origen: actualiza la observación y conserva el valor anterior', async () => {
    const a = analyzeFixture('odepa_fixture_v2_revisado.csv', '2026-11-26T12:00:00Z');
    shaV2 = a.batch.sha256;
    const { run } = await runSql(a);
    expect(run).toMatchObject({ outcome: 'published', rows_received: 9, rows_inserted: 1, rows_revised: 1, rows_unchanged: 7 });
    expect(await obsCount()).toBe(9);
    const [obs] = await t.admin<any>(`select id, price_avg, revision, batch_id from public.price_observations
      where product_raw = 'Tomate' and quality = 'Primera' and observed_on = '2026-11-16'`);
    expect(obs).toMatchObject({ price_avg: '1600.0000', revision: 2 });
    const revs = await t.admin<any>('select previous from public.price_observation_revisions where observation_id = $1', [obs.id]);
    expect(revs).toHaveLength(1);
    expect(revs[0].previous).toMatchObject({ price_avg: 1500, revision: 1 });

    // Reimportar el archivo ANTIGUO no pisa la versión más reciente (queda como 'stale').
    const old = await runSql(analyzeFixture('odepa_fixture_v1.csv', '2026-11-21T12:00:00Z'));
    expect(old.run).toMatchObject({ rows_inserted: 0, rows_stale: 1, rows_unchanged: 7 });
    const [same] = await t.admin<any>('select price_avg from public.price_observations where id = $1', [obs.id]);
    expect(same.price_avg).toBe('1600.0000');
    expect((await runsOf(shaV1)).map((r: any) => r.outcome)).toEqual(['published', 'published', 'published']);
  });

  it('CA21: archivo con columnas cambiadas → lote rechazado sin publicar; se conserva la última versión válida y se avisa', async () => {
    const before = await obsCount();
    const a = analyzeFixture('odepa_fixture_columnas_cambiadas.csv', '2026-11-27T12:00:00Z');
    const { run, files } = await runSql(a);
    expect(files).toHaveLength(1);
    expect(files[0].sql).not.toContain('odepa_ingest');
    expect(run).toMatchObject({ outcome: 'rejected', rows_received: 0, batch_status_after: 'rejected' });
    expect(await obsCount()).toBe(before);
    const [rejected] = await t.admin<any>('select status, errors from public.import_batches where sha256 = $1', [a.batch.sha256]);
    expect(rejected.status).toBe('rejected');
    expect(rejected.errors[0]).toMatchObject({ code: 'SCHEMA_MISMATCH' });

    // La app solo ve lotes publicados; odepa_status informa la última versión válida y el rechazo posterior.
    const p1 = t.asUser(EMAILS.p1);
    expect((await p1.query<any>('select sha256 from public.import_batches order by downloaded_at')).map((b) => b.sha256)).toEqual([shaV1, shaV2]);
    expect((await p1.query(`select ${READ_COLS} from public.price_observations`)).length).toBe(before);
    const st = await p1.rpc('odepa_status');
    expect(st).toMatchObject({ has_data: true, last_import_outcome: 'rejected', rejected_imports_since_latest: 1, latest_observed_on: '2026-11-18' });
    expect(st.latest_batch).toMatchObject({ file_name: 'odepa_fixture_v2_revisado.csv', observed_to: '2026-11-18', license: 'FIXTURE DE PRUEBA (no son precios reales)' });
    expect(st.latest_batch).not.toHaveProperty('errors');

    // Reintentar el mismo archivo rechazado tampoco publica ni duplica.
    const again = await runSql(analyzeFixture('odepa_fixture_columnas_cambiadas.csv', '2026-11-27T12:00:00Z'));
    expect(again.run.outcome).toBe('rejected');
    expect(await obsCount()).toBe(before);
  });

  it('un lote ya publicado no vuelve a rechazado si una ejecución posterior lo rechaza', async () => {
    const a = analyze(fixture('odepa_fixture_v1.csv'), { source: source('odepa_fixture_v1.csv', '2026-11-21T12:00:00Z'), productMap });
    expect(a.status).toBe('rejected'); // umbral de cuarentena por defecto
    const { run } = await runSql(a);
    expect(run).toMatchObject({ outcome: 'rejected', batch_status_after: 'published' });
    const [b] = await t.admin<any>('select status from public.import_batches where sha256 = $1', [shaV1]);
    expect(b.status).toBe('published');
  });

  it('SQL dividido en partes: cada parte es idempotente y completa', async () => {
    const a = analyzeFixture('odepa_fixture_latin1_puntoycoma.csv', '2026-11-21T12:00:00Z');
    const before = await obsCount();
    const { files } = await runSql(a, { maxRowsPerFile: 1 });
    expect(files.map((f: any) => f.name)).toEqual([1, 2, 3].map((i) => `odepa_${a.batch.sha256.slice(0, 8)}_part0${i}.sql`));
    // Las 3 filas ya existían (mismas dimensiones y valores que v1/v2): ninguna nueva salvo la revisada en v2 (stale).
    expect(await obsCount()).toBe(before);
    const runs = await runsOf(a.batch.sha256);
    expect(runs.map((r: any) => [r.part, r.parts])).toEqual([[1, 3], [2, 3], [3, 3]]);
  });
});

/**
 * Datos REALES publicados por ODEPA (subconjunto en data/odepa/, ver ATRIBUCION.md). Comprueba que el SQL versionado
 * se aplica, que reaplicarlo no duplica (CA20) y que el subconjunto CSV tiene el mismo formato que los fixtures.
 */
describe('datos reales ODEPA versionados (data/odepa)', () => {
  const DATA = join(__dirname, '..', '..', '..', 'data', 'odepa');
  const report = JSON.parse(readFileSync(join(DATA, 'sql', 'odepa_f9433fc3.report.json'), 'utf8'));
  const subset = readFileSync(join(DATA, 'odepa_hortalizas_catalogo_ultimas8semanas.csv'));
  const sqlParts = report.outputs.sql.map((s: any) => join(DATA, 'sql', s.path.split('/').pop()));
  let real: TestDb;
  beforeAll(async () => {
    real = await TestDb.create();
  });
  afterAll(async () => real?.close());

  it('el subconjunto real valida con el esquema v1 y el mismo encabezado/formato que los fixtures', () => {
    const a = analyze(subset, { source: { ...source('subset.csv', report.source.downloaded_at) }, productMap, filters: { onlyMapped: true } });
    expect(a.status).toBe('validated');
    expect(a.format).toMatchObject({ encoding: 'utf-8', bom: true, delimiter: ',', line_ending: 'CRLF' });
    expect(a.batch.columns).toEqual(report.file.columns);
    expect(analyzeFixture('odepa_fixture_v1.csv', '2026-11-21T12:00:00Z').batch.columns).toEqual(report.file.columns);
    expect(a.counts).toMatchObject({ data_rows: report.counts.in_scope_valid, quarantined_rows: 0, in_scope_unmapped: 0 });
    expect(a.dates).toMatchObject({ scope_min: report.dates.scope_min, scope_max: report.dates.scope_max });
  });

  it('CA20 con datos reales: el SQL por partes publica un solo lote con linaje y reaplicarlo no duplica', async () => {
    const apply = async () => {
      for (const p of sqlParts) await real.db.exec(readFileSync(p, 'utf8'));
    };
    await apply();
    const count = async () => (await real.admin<{ n: number }>('select count(*)::int as n from public.price_observations'))[0].n;
    expect(await count()).toBe(report.counts.in_scope_valid);
    await apply();
    expect(await count()).toBe(report.counts.in_scope_valid);
    const batches = await real.admin<any>('select sha256, md5, status, license, source_url, resource_id from public.import_batches');
    expect(batches).toEqual([{ sha256: report.file.sha256, md5: report.file.md5, status: 'published', license: report.source.license,
      source_url: report.source.source_url, resource_id: '580beca0-e87e-4dd4-9e8a-0bd92773f4a6' }]);
    const runs = await real.admin<any>('select outcome, rows_inserted, rows_unchanged from public.import_runs order by started_at');
    expect(runs).toHaveLength(sqlParts.length * 2);
    expect(runs.slice(sqlParts.length).every((r: any) => r.outcome === 'published' && r.rows_inserted === 0)).toBe(true);
    const st = await real.asUser(EMAILS.b1).rpc('odepa_status');
    expect(st).toMatchObject({ has_data: true, latest_observed_on: report.dates.scope_max, rejected_imports_since_latest: 0 });
    expect(st.latest_batch).toMatchObject({ source: 'ODEPA', license: report.source.license, observed_from: report.dates.scope_min });
  });

  it('importar el subconjunto (otro archivo, mismas observaciones) no duplica ni publica un segundo lote', async () => {
    const before = (await real.admin<{ n: number }>('select count(*)::int as n from public.price_observations'))[0].n;
    const a = analyze(subset, { source: source('odepa_hortalizas_catalogo_ultimas8semanas.csv', report.source.downloaded_at), productMap });
    for (const f of buildSql(a, { chunkSize: 2000 })) await real.db.exec(f.sql);
    expect((await real.admin<{ n: number }>('select count(*)::int as n from public.price_observations'))[0].n).toBe(before);
    const [run] = await real.admin<any>('select outcome, rows_inserted, rows_unchanged from public.import_runs order by started_at desc limit 1');
    expect(run).toMatchObject({ outcome: 'empty', rows_inserted: 0, rows_unchanged: before });
    const published = await real.asUser(EMAILS.p1).query<any>('select sha256 from public.import_batches');
    expect(published.map((b) => b.sha256)).toEqual([report.file.sha256]);
  });
});

/**
 * Revisión crítica del pipeline (spec 10.2: «detectar cambios de columnas, codificación, separador, unidades y nombres
 * de productos; un cambio no reconocido detiene la publicación»; licencia; archivo original reproducible; CA21 con
 * descarga fallida). Variantes construidas en memoria a partir de los FIXTURES DE PRUEBA (valores ficticios).
 */
describe('revisión: controles de cambios, robustez y reproducibilidad', () => {
  const v1Text = () => fixture('odepa_fixture_v1.csv').toString('utf8');
  const fromText = (text: string) => Buffer.from(text, 'utf8');
  const codes = (a: any) => a.errors.map((e: any) => e.code);
  const run = (buf: Buffer, opts: Record<string, any> = {}) =>
    analyze(buf, { source: source('variante.csv', '2026-11-21T12:00:00Z'), productMap, maxQuarantineRatio: 0.5, ...opts });
  const FIX_ROW = (fields: string[]) => `${fields.map((f) => `"${f}"`).join(',')}\r\n`;
  const base = ['2026-11-17', '13', 'Región Metropolitana de Santiago', 'Mercado FIXTURE DE PRUEBA (no son precios reales)',
    'Hortalizas y tubérculos', 'Tomate', 'Larga vida', 'Primera', '$/caja 18 kilos', 'Región FIXTURE', '1', '1,0000', '2,0000', '1,5000'];

  let db: TestDb;
  beforeAll(async () => {
    db = await TestDb.create();
  });
  afterAll(async () => db?.close());

  it('un carácter NUL en una fila en cuarentena no rompe el SQL generado (jsonb rechaza \\u0000)', async () => {
    const withNul = [...base];
    withNul[6] = 'Larga\u0000vida';
    const shortRow = base.slice(0, 13);
    shortRow[12] = 'x\u0000y'; // FIELD_COUNT: no pasa por el control de caracteres
    const a = run(fromText(v1Text() + FIX_ROW(withNul) + FIX_ROW(shortRow)));
    expect(a.status).toBe('validated');
    expect(a.quarantine.map((q: any) => q.reason.split(':')[0]).slice(-2)).toEqual(['INVALID_CHARACTER', 'FIELD_COUNT']);
    // Causa raíz: el JSON «ingenuo» con \u0000 no se puede convertir a jsonb.
    await expect(db.db.query(`select $j$${JSON.stringify([withNul])}$j$::jsonb`)).rejects.toThrow(/Unicode escape/);
    for (const f of buildSql(a)) await db.db.exec(f.sql);
    const q = await db.admin<any>(`select row_number, raw from public.import_quarantine q join public.import_batches b on b.id = q.batch_id
      where b.sha256 = $1 and q.row_number >= 16 order by row_number`, [a.batch.sha256]);
    expect(q.map((r: any) => [r.row_number, r.raw[6]])).toEqual([[16, 'Larga\\u0000vida'], [17, 'Larga vida']]);
    const [b] = await db.admin<any>('select status from public.import_batches where sha256 = $1', [a.batch.sha256]);
    expect(b.status).toBe('published');
  });

  it('producto nuevo sin revisar en el subsector revisado → rechazado (nunca se asigna al «más parecido»)', () => {
    const a = run(fromText(v1Text().replace('"Albahaca"', '"Tomate cherry"')));
    expect(a.status).toBe('rejected');
    expect(a.errors).toEqual([expect.objectContaining({ code: 'UNREVIEWED_PRODUCT', products: ['Tomate cherry'] })]);
    expect(a.rows).toEqual([]);
    // También con --only-mapped: un renombre («Tomate» → «Tomate larga vida») no desaparece en silencio.
    const renamed = run(fromText(v1Text().replaceAll('"Tomate"', '"Tomate larga vida"')), { filters: { onlyMapped: true } });
    expect(codes(renamed)).toEqual(['UNREVIEWED_PRODUCT']);
    // Fuera de los subsectores revisados (Frutas) los nombres nuevos no bloquean: quedan sin product_id.
    const fruit = run(fromText(v1Text().replace('"Hortalizas y tubérculos","Albahaca"', '"Frutas","Chirimoya"')));
    expect(fruit.status).toBe('validated');
    expect(fruit.products.unmapped).toMatchObject({ Chirimoya: 1 });
  });

  it('subsector desconocido → rechazado (si no, los productos escaparían a la revisión)', () => {
    const a = run(fromText(v1Text().replace('"Hortalizas y tubérculos","Tomate","Larga vida","Segunda"', '"Hortalizas","Tomate","Larga vida","Segunda"')));
    expect(codes(a)).toEqual(['UNREVIEWED_SUBSECTOR']);
    expect(a.errors[0].subsectors).toEqual(['Hortalizas']);
  });

  it('unidad sin revisar en un producto del catálogo → rechazado; las revisadas fijan los kilos exactos (CA17)', () => {
    const a = run(fromText(v1Text().replace('"Segunda","$/caja 18 kilos"', '"Segunda","$/caja 18 kg"')));
    expect(codes(a)).toEqual(['UNREVIEWED_UNIT']);
    expect(a.errors[0].units).toEqual(['$/caja 18 kg']);
    // La tabla revisada coincide con la regla conservadora de kgPerUnit para cada unidad.
    const units = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'scripts', 'odepa', 'product-map.json'), 'utf8')).units;
    const entries = Object.entries(units).filter(([u]) => !u.startsWith('_'));
    expect(entries.length).toBeGreaterThan(70);
    for (const [u, kg] of entries) expect([u, kgPerUnit(u)]).toEqual([u, kg]);
  });

  it('codificación mezclada (UTF-8 leído como windows-1252) → rechazado; otro formato legible → aviso FORMAT_CHANGED', () => {
    const a = run(fromText(v1Text().replace('Región Metropolitana', 'RegiÃ³n Metropolitana')));
    expect(codes(a)).toEqual(['ENCODING_SUSPECT']);
    expect(run(fixture('odepa_fixture_v1.csv')).warnings.map((w: any) => w.code)).not.toContain('FORMAT_CHANGED');
    const latin1 = analyzeFixture('odepa_fixture_latin1_puntoycoma.csv', '2026-11-21T12:00:00Z');
    expect(latin1.status).toBe('validated');
    expect(latin1.warnings.find((w: any) => w.code === 'FORMAT_CHANGED').message).toMatch(/encoding "windows-1252".*delimiter ";"/);
  });

  it('licencia distinta de la revisada o ambigua entre recurso y conjunto → rechazado', () => {
    const ok = sourceFromCkan({ result: { url: 'https://x/a.csv', id: 'r', license_id: 'cc-by' } }, { result: { license_id: 'cc-by', license_title: 'Creative Commons Attribution' } });
    expect(ok).toMatchObject({ license_id: 'cc-by', license_conflict: null, license: 'Creative Commons Attribution (cc-by)' });
    const nc = sourceFromCkan({ result: { url: 'https://x/a.csv', id: 'r' } }, { result: { license_id: 'cc-nc', license_title: 'Creative Commons Non-Commercial' } });
    const mk = (s: any) => run(fixture('odepa_fixture_v1.csv'), { source: { ...s, downloaded_at: '2026-11-21T12:00:00Z' } });
    expect(mk(ok).status).toBe('validated');
    expect(codes(mk(nc))).toEqual(['LICENSE_NOT_REVIEWED']);
    const mixed = sourceFromCkan({ result: { url: 'https://x/a.csv', id: 'r', license_id: 'cc-by-sa' } }, { result: { license_id: 'cc-by' } });
    expect(codes(mk(mixed))).toEqual(['LICENSE_NOT_REVIEWED', 'LICENSE_AMBIGUOUS']);
  });

  it('el SQL es determinista y el original comprimido (.csv.gz) da el mismo linaje y las mismas filas', () => {
    const plain = fixture('odepa_fixture_v1.csv');
    const a = run(plain);
    const gz = run(gzipSync(plain));
    expect(gz.batch).toEqual(a.batch);
    expect(buildSql(gz).map((f: any) => f.sql)).toEqual(buildSql(a).map((f: any) => f.sql));
    expect(buildSubsetCsv(gz, gzipSync(plain))).toBe(buildSubsetCsv(a, plain));
  });

  it('original real archivado: reproduce byte a byte el SQL versionado y el subconjunto', () => {
    const DATA = join(__dirname, '..', '..', '..', 'data', 'odepa');
    const manifest = JSON.parse(readFileSync(join(DATA, 'raw', 'f9433fc3', 'download.json'), 'utf8'));
    const report = JSON.parse(readFileSync(join(DATA, 'sql', 'odepa_f9433fc3.report.json'), 'utf8'));
    const gz = readFileSync(join(DATA, 'raw', 'f9433fc3', manifest.archived_as));
    const resource = JSON.parse(readFileSync(join(DATA, 'metadata', 'resource_show.json'), 'utf8'));
    const pkg = JSON.parse(readFileSync(join(DATA, 'metadata', 'package_show.json'), 'utf8'));
    const a = analyze(gz, {
      source: { ...sourceFromCkan(resource, pkg), downloaded_at: manifest.downloaded_at },
      productMap,
      filters: { onlyMapped: report.filters.only_mapped, lastWeeks: report.filters.last_weeks },
    });
    expect(a.status).toBe('validated');
    expect(a.warnings).toEqual([]);
    expect(a.batch).toMatchObject({ sha256: manifest.sha256, md5: resource.result.hash, file_size: resource.result.size });
    const files = buildSql(a, { maxRowsPerFile: 2500 });
    expect(files.map((f: any) => [f.name, createHash('sha256').update(f.sql).digest('hex')]))
      .toEqual(report.outputs.sql.map((s: any) => [s.path.split('/').pop(), s.sha256]));
    expect(buildSubsetCsv(a, gz)).toBe(readFileSync(join(DATA, 'odepa_hortalizas_catalogo_ultimas8semanas.csv'), 'utf8'));
  });
});

describe('descarga controlada (scripts/odepa/fetch.mjs, CA21: falla de descarga)', () => {
  const BASE = 'https://datos.example.invalid';
  const csv = fixture('odepa_fixture_v1.csv');
  const md5 = createHash('md5').update(csv).digest('hex');
  const resource = (over: Record<string, any> = {}) => ({ success: true, result: { id: 'res-fixture', package_id: 'pkg-fixture',
    url: `${BASE}/dataset/x/resource/res-fixture/download/odepa_fixture_v1.csv`, hash: md5, size: csv.length,
    last_modified: '2026-11-20T23:00:16', license_id: 'cc-by', ...over } });
  const pkg = { success: true, result: { id: 'pkg-fixture', license_id: 'cc-by', license_title: 'Creative Commons Attribution', license_url: 'http://www.opendefinition.org/licenses/cc-by' } };
  const fakeFetch = (res: any, file: Buffer | null = csv) => async (url: string) => {
    const body = url.includes('resource_show') ? Buffer.from(JSON.stringify(res)) : url.includes('package_show') ? Buffer.from(JSON.stringify(pkg)) : file;
    if (body === null) throw new TypeError('fetch failed (sin señal)');
    return new Response(new Uint8Array(body), { status: 200 });
  };
  let out: string;
  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), 'odepa-fetch-'));
  });
  afterAll(() => rmSync(out, { recursive: true, force: true }));
  const opts = (fetchImpl: any) => ({ ckanBase: BASE, resourceId: 'res-fixture', outDir: out, fetchImpl, now: () => new Date('2026-11-27T12:00:00Z') });

  it('descarga fallida o no verificada → alerta con código y NO archiva nada', async () => {
    expect(await fetchResource(opts(fakeFetch(resource(), null)))).toMatchObject({ ok: false, code: 'DOWNLOAD_FAILED' });
    expect(await fetchResource(opts(fakeFetch(resource({ hash: '0'.repeat(32) }))))).toMatchObject({ ok: false, code: 'CHECKSUM_MISMATCH' });
    expect(await fetchResource(opts(fakeFetch(resource({ size: 1 }))))).toMatchObject({ ok: false, code: 'SIZE_MISMATCH' });
    expect(await fetchResource(opts(fakeFetch(resource({ url: 'https://otro.example.invalid/a.csv' }))))).toMatchObject({ ok: false, code: 'UNEXPECTED_DOWNLOAD_URL' });
    expect(await fetchResource(opts(fakeFetch({ success: false })))).toMatchObject({ ok: false, code: 'CKAN_INVALID_RESPONSE' });
    expect(readdirSync(out)).toEqual([]);
  });

  it('descarga verificada → archiva original comprimido + metadatos; el importador lo lee con el mismo linaje', async () => {
    const r = await fetchResource(opts(fakeFetch(resource())));
    expect(r).toMatchObject({ ok: true, unchanged: false, md5, size: csv.length, downloaded_at: '2026-11-27T12:00:00.000Z' });
    const manifest = JSON.parse(readFileSync(join(r.dir, 'download.json'), 'utf8'));
    expect(existsSync(join(r.dir, manifest.archived_as))).toBe(true);
    const a = analyze(readFileSync(join(r.dir, manifest.archived_as)), {
      source: { ...sourceFromCkan(JSON.parse(readFileSync(join(r.dir, 'resource_show.json'), 'utf8')), JSON.parse(readFileSync(join(r.dir, 'package_show.json'), 'utf8'))), downloaded_at: manifest.downloaded_at },
      productMap, maxQuarantineRatio: 0.5,
    });
    expect(a.status).toBe('validated');
    expect(a.batch).toMatchObject({ sha256: manifest.sha256, md5, license: 'Creative Commons Attribution (cc-by)', file_name: 'odepa_fixture_v1.csv' });
    // Segunda revisión del mismo recurso: sin cambios, no crea otra carpeta.
    expect(await fetchResource(opts(fakeFetch(resource())))).toMatchObject({ ok: true, unchanged: true });
    expect(readdirSync(out)).toEqual([manifest.sha256.slice(0, 8)]);
  });
});
