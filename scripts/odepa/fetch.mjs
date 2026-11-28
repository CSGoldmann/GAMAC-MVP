#!/usr/bin/env node
// HortiNexo (nombre provisional) · GAMAC — Descarga controlada del recurso ODEPA (spec 10.1–10.2, CA21; D10).
// SOLO módulos nativos de Node (≥ 22; usa fetch global).
//
// Pasos «descubrimiento → descarga controlada y archivo original → checksum + fecha de descarga + licencia» del
// pipeline 10.2. No importa nada: deja el original archivado y comprimido (dato NO confiable: solo se guarda y se
// hashea) para que scripts/odepa/import.mjs lo valide y genere el SQL.
//
//   <out-dir>/<sha8>/<archivo>.csv.gz   original comprimido (el linaje usa los bytes descomprimidos)
//   <out-dir>/<sha8>/resource_show.json respuesta CKAN del recurso (url, hash md5, size, last_modified)
//   <out-dir>/<sha8>/package_show.json  respuesta CKAN del conjunto (licencia)
//   <out-dir>/<sha8>/download.json      manifiesto: instante de descarga, URL, sha256, md5, tamaño
//
// Si la descarga falla o el archivo no coincide con lo declarado por CKAN (md5/tamaño), NO se archiva nada, el
// proceso termina con código 4 y un mensaje de alerta. La base no cambia: se conserva la última versión válida y las
// apps muestran su antigüedad con public.odepa_status() (CA21).
//
// Uso:
//   node scripts/odepa/fetch.mjs [--resource-id 580beca0-…] [--ckan-base https://datos.odepa.gob.cl] [--out-dir data/odepa/raw]
//   node scripts/odepa/import.mjs --from-download data/odepa/raw/<sha8> --only-mapped --last-weeks 8 …
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';

export const DEFAULT_RESOURCE_ID = '580beca0-e87e-4dd4-9e8a-0bd92773f4a6'; // «Precios mayoristas de fruta y hortaliza año 2026»
export const DEFAULT_CKAN_BASE = 'https://datos.odepa.gob.cl';
const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT_DIR = resolve(here, '..', '..', 'data', 'odepa', 'raw');
const MAX_BYTES = 300 * 1024 * 1024; // tope defensivo (el recurso 2026 pesa ~37 MB)

class FetchError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

async function getBytes(fetchImpl, url, timeoutMs) {
  let res;
  try {
    res = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'hortinexo-odepa-fetch/1.0' } });
  } catch (e) {
    throw new FetchError('DOWNLOAD_FAILED', `No se pudo conectar con ${url}: ${e?.message ?? e}`);
  }
  if (!res.ok) throw new FetchError('DOWNLOAD_FAILED', `${url} respondió HTTP ${res.status}`);
  const declared = Number(res.headers?.get?.('content-length') ?? NaN);
  if (Number.isFinite(declared) && declared > MAX_BYTES) throw new FetchError('DOWNLOAD_TOO_LARGE', `${url} declara ${declared} bytes (> ${MAX_BYTES}).`);
  let buf;
  try {
    buf = Buffer.from(await res.arrayBuffer());
  } catch (e) {
    throw new FetchError('DOWNLOAD_FAILED', `Descarga interrumpida de ${url}: ${e?.message ?? e}`);
  }
  if (buf.length > MAX_BYTES) throw new FetchError('DOWNLOAD_TOO_LARGE', `${url} entregó ${buf.length} bytes (> ${MAX_BYTES}).`);
  return buf;
}

async function getCkan(fetchImpl, base, action, id, timeoutMs) {
  const url = `${base}/api/3/action/${action}?id=${encodeURIComponent(id)}`;
  const buf = await getBytes(fetchImpl, url, timeoutMs);
  let json;
  try {
    json = JSON.parse(buf.toString('utf8'));
  } catch {
    throw new FetchError('CKAN_INVALID_RESPONSE', `${action} no devolvió JSON.`);
  }
  if (!json?.success || typeof json.result !== 'object' || json.result === null) {
    throw new FetchError('CKAN_INVALID_RESPONSE', `${action} respondió sin éxito.`);
  }
  return { json, text: buf.toString('utf8') };
}

/**
 * Descarga y archiva el recurso. Nunca lanza: devuelve {ok:true, …} o {ok:false, code, message}.
 * @param {{resourceId?:string, ckanBase?:string, outDir?:string, fetchImpl?:typeof fetch, now?:()=>Date, timeoutMs?:number}} o
 */
export async function fetchResource(o = {}) {
  const resourceId = o.resourceId ?? DEFAULT_RESOURCE_ID;
  const base = (o.ckanBase ?? DEFAULT_CKAN_BASE).replace(/\/+$/, '');
  const outDir = resolve(o.outDir ?? DEFAULT_OUT_DIR);
  const fetchImpl = o.fetchImpl ?? globalThis.fetch;
  const now = o.now ?? (() => new Date());
  const timeoutMs = o.timeoutMs ?? 120_000;
  try {
    const resource = await getCkan(fetchImpl, base, 'resource_show', resourceId, timeoutMs);
    const r = resource.json.result;
    let fileUrl;
    try {
      fileUrl = new URL(String(r.url ?? ''));
    } catch {
      throw new FetchError('CKAN_INVALID_RESPONSE', 'resource_show no trae una URL de descarga válida.');
    }
    // Metadatos no confiables: solo se sigue una URL https del mismo host del portal.
    if (fileUrl.protocol !== 'https:' || fileUrl.host !== new URL(base).host) {
      throw new FetchError('UNEXPECTED_DOWNLOAD_URL', `La URL de descarga (${fileUrl.href}) no es https en ${new URL(base).host}; no se descarga.`);
    }
    const pkg = r.package_id ? await getCkan(fetchImpl, base, 'package_show', r.package_id, timeoutMs) : null;
    const downloadedAt = now().toISOString();
    const buf = await getBytes(fetchImpl, fileUrl.href, timeoutMs);
    const md5 = createHash('md5').update(buf).digest('hex');
    const sha256 = createHash('sha256').update(buf).digest('hex');
    if (/^[0-9a-f]{32}$/i.test(r.hash ?? '') && r.hash.toLowerCase() !== md5) {
      throw new FetchError('CHECKSUM_MISMATCH', `md5 descargado ${md5} ≠ declarado por CKAN ${r.hash}: descarga incompleta o recurso cambiando; no se archiva.`);
    }
    if (r.size != null && Number(r.size) !== buf.length) {
      throw new FetchError('SIZE_MISMATCH', `Tamaño descargado ${buf.length} ≠ declarado por CKAN ${r.size}; no se archiva.`);
    }
    const fileName = decodeURIComponent(fileUrl.pathname.split('/').pop() || 'odepa.csv').replace(/[^\w.\-]+/g, '_');
    const dir = join(outDir, sha256.slice(0, 8));
    const manifestPath = join(dir, 'download.json');
    if (existsSync(manifestPath)) {
      const prev = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (prev.sha256 === sha256) {
        return { ok: true, unchanged: true, dir, sha256, md5, size: buf.length, downloaded_at: prev.downloaded_at, message: 'El recurso no cambió desde la descarga archivada (mismo sha256): reimportarlo no agrega datos.' };
      }
    }
    const tmp = `${dir}.tmp-${process.pid}`;
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    writeFileSync(join(tmp, `${fileName}.gz`), gzipSync(buf, { level: 9 }));
    writeFileSync(join(tmp, 'resource_show.json'), resource.text);
    if (pkg) writeFileSync(join(tmp, 'package_show.json'), pkg.text);
    const manifest = {
      source: 'ODEPA',
      resource_id: r.id ?? resourceId,
      source_url: fileUrl.href,
      file_name: fileName,
      archived_as: `${fileName}.gz`,
      downloaded_at: downloadedAt,
      sha256,
      md5,
      size: buf.length,
      ckan_last_modified: r.last_modified ?? null,
      resource_show: 'resource_show.json',
      package_show: pkg ? 'package_show.json' : null,
    };
    writeFileSync(join(tmp, 'download.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    rmSync(dir, { recursive: true, force: true });
    renameSync(tmp, dir);
    return { ok: true, unchanged: false, dir, ...manifest };
  } catch (e) {
    return { ok: false, code: e instanceof FetchError ? e.code : 'DOWNLOAD_FAILED', message: String(e?.message ?? e) };
  }
}

/**
 * SQL que registra el intento en public.import_attempts (migración 20261127000200) para que
 * public.odepa_status() informe «última revisión fallida / sin cambios» (CA21: «se genera alerta»).
 * Se ejecuta en el SQL Editor (postgres) o con service_role; nunca desde las apps.
 */
export function attemptSql(r, { resourceId = DEFAULT_RESOURCE_ID, attemptedAt = new Date().toISOString() } = {}) {
  const outcome = r.ok ? (r.unchanged ? 'unchanged' : 'downloaded') : r.code === 'CHECKSUM_MISMATCH' || r.code === 'SIZE_MISMATCH' ? 'checksum_mismatch' : 'download_failed';
  // Sin caracteres de control (jsonb rechaza \u0000) y con longitud acotada.
  const clean = (v) => (v == null ? null : String(v).toWellFormed().replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 1000));
  const p = {
    outcome,
    attempted_at: attemptedAt,
    resource_id: r.resource_id ?? resourceId,
    code: r.ok ? null : clean(r.code),
    message: clean(r.message ?? null),
    sha256: r.ok ? r.sha256 : null,
    details: r.ok ? { size: r.size ?? null, downloaded_at: r.downloaded_at ?? null } : {},
  };
  const literal = JSON.stringify(p).replace(/'/g, "''");
  return `-- HortiNexo · intento de descarga ODEPA (${outcome}) generado por scripts/odepa/fetch.mjs\n`
    + `select private.odepa_record_attempt('${literal}'::jsonb);\n`;
}

const HELP = `Uso: node scripts/odepa/fetch.mjs [opciones]
  --resource-id <id>   recurso CKAN (por defecto ${DEFAULT_RESOURCE_ID})
  --ckan-base <url>    portal CKAN (por defecto ${DEFAULT_CKAN_BASE})
  --out-dir <dir>      carpeta de archivo (por defecto data/odepa/raw)
  --attempt-sql <f>    escribe en <f> el SQL que registra este intento (éxito, sin cambios o falla) en la
                       base; ejecútelo en el SQL Editor para que las apps vean la última revisión (CA21)
Códigos de salida: 0 archivado (o sin cambios) · 4 descarga fallida o no verificada (alerta; la base no cambia).
`;

export async function runCli(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: {
      'resource-id': { type: 'string' },
      'ckan-base': { type: 'string' },
      'out-dir': { type: 'string' },
      'attempt-sql': { type: 'string' },
      help: { type: 'boolean', default: false },
    },
    strict: true,
  });
  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }
  const r = await fetchResource({ resourceId: values['resource-id'], ckanBase: values['ckan-base'], outDir: values['out-dir'] });
  if (values['attempt-sql']) {
    const target = resolve(values['attempt-sql']);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, attemptSql(r, { resourceId: values['resource-id'] ?? DEFAULT_RESOURCE_ID }));
    process.stdout.write(`Intento registrado en ${relative(process.cwd(), target)} (ejecútelo en el SQL Editor).\n`);
  }
  if (!r.ok) {
    process.stderr.write(`ALERTA ODEPA · DESCARGA FALLIDA (${r.code}): ${r.message}\n`
      + '  No se archivó ni se importó nada. Se conserva la última versión válida publicada; las apps muestran su\n'
      + '  antigüedad (public.odepa_status). Reintente más tarde o revise el recurso en el portal.\n');
    return 4;
  }
  const rel = relative(process.cwd(), r.dir);
  process.stdout.write(r.unchanged
    ? `ODEPA SIN CAMBIOS · sha256 ${r.sha256} (ya archivado en ${rel}, descargado ${r.downloaded_at}).\n  ${r.message}\n`
    : `ODEPA ARCHIVADO · sha256 ${r.sha256} · ${r.size} bytes · descargado ${r.downloaded_at}\n  carpeta: ${rel}\n`
      + `  siguiente paso: node scripts/odepa/import.mjs --from-download ${rel} --only-mapped --last-weeks 8 --max-rows-per-file 2500 --out-dir data/odepa/sql\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCli().then((code) => {
    process.exitCode = code;
  }, (e) => {
    process.stderr.write(`Error: ${e.message}\n`);
    process.exitCode = 1;
  });
}
