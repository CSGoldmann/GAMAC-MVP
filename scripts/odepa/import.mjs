#!/usr/bin/env node
// HortiNexo (nombre provisional) · GAMAC — Importación reproducible de precios mayoristas ODEPA
// (spec 10.1–10.4, RF14, CA20–CA22; D10). SOLO módulos nativos de Node (≥ 22).
//
// Entrada: un CSV LOCAL ya descargado, plano o .csv.gz (dato NO confiable: solo se lee y se valida, nunca se
// ejecuta) + metadatos de linaje (URL, licencia, fecha de descarga), o la carpeta que deja scripts/odepa/fetch.mjs.
// Un cambio no reconocido (columnas, licencia, codificación mezclada, subsector, producto o unidad sin revisar en
// product-map.json) deja el lote 'rejected': no publica y se conserva la última versión válida (spec 10.2, CA21).
// Salida:
//   * supabase/dist/odepa_<sha8>.sql — SQL idempotente para el SQL Editor (rol postgres) o service_role.
//     Usa las funciones server-only private.odepa_* (migración 20261127000100_odepa_import.sql).
//     Reejecutar el mismo archivo no duplica observaciones (CA20) y deja una fila más en import_runs.
//   * supabase/dist/odepa_<sha8>.report.json — informe de importación.
//   * (opcional) un subconjunto CSV filtrado con el MISMO formato que el original.
//
// Uso:
//   node scripts/odepa/fetch.mjs                      # descarga controlada → data/odepa/raw/<sha8>/
//   node scripts/odepa/import.mjs --from-download data/odepa/raw/f9433fc3 --only-mapped --last-weeks 8 \
//     --max-rows-per-file 2500 --out-dir data/odepa/sql
//   Códigos de salida: 0 validado · 2 uso · 3 lote rechazado (el SQL generado solo registra el rechazo) · 1 error.
//   node scripts/odepa/import.mjs --help
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';

export const IMPORTER_VERSION = 'odepa-import/1.1.0';
export const SCHEMA_VERSION = 'odepa-mayoristas-v1';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
export const DEFAULT_PRODUCT_MAP = join(here, 'product-map.json');
const DEFAULT_OUT_DIR = join(repoRoot, 'supabase', 'dist');

/**
 * Diccionario esperado (metadatos CKAN «data_dictionary» del recurso 580beca0-…, 2026). El orden de esta
 * lista es el ORDEN CANÓNICO de `raw` en price_observations (independiente del orden del archivo).
 */
export const SCHEMA_V1 = [
  { key: 'fecha', header: 'Fecha', type: 'date', required: true },
  { key: 'id_region', header: 'ID region', type: 'int' },
  { key: 'region', header: 'Region', type: 'text' },
  { key: 'mercado', header: 'Mercado', type: 'text', required: true },
  { key: 'subsector', header: 'Subsector', type: 'text' },
  { key: 'producto', header: 'Producto', type: 'text', required: true },
  { key: 'variedad', header: 'Variedad / Tipo', type: 'text' },
  { key: 'calidad', header: 'Calidad', type: 'text' },
  { key: 'unidad', header: 'Unidad de comercializacion', type: 'text', required: true },
  { key: 'origen', header: 'Origen', type: 'text' },
  { key: 'volumen', header: 'Volumen', type: 'number' },
  { key: 'precio_minimo', header: 'Precio minimo', type: 'number' },
  { key: 'precio_maximo', header: 'Precio maximo', type: 'number' },
  { key: 'precio_promedio', header: 'Precio promedio', type: 'number' },
];
const IDX = Object.fromEntries(SCHEMA_V1.map((c, i) => [c.key, i]));

const MAX_FIELD_LENGTH = 500;
const MIN_DATE = '2000-01-01';

/**
 * Formato con que ODEPA publica el recurso (comprobado en el original 2026, sha256 f9433fc3…). Un archivo con otra
 * codificación, separador o fin de línea se puede leer, pero el cambio se informa (FORMAT_CHANGED) para revisión.
 */
export const EXPECTED_FORMAT = { encoding: 'utf-8', bom: true, delimiter: ',', line_ending: 'CRLF' };

/**
 * Licencias revisadas (id CKAN). Si la licencia del recurso cambia, el lote no se publica hasta revisar las
 * condiciones de redistribución (spec 10.2: «si cambia o es ambigua, revisar las condiciones»).
 */
export const REVIEWED_LICENSE_IDS = ['cc-by'];

/**
 * Texto UTF-8 leído como windows-1252 («RegiÃ³n», «AgrÃ­cola»): indica una codificación mezclada o doble. Una
 * secuencia «Ã» + carácter de continuación no aparece en nombres reales en español.
 */
const MOJIBAKE_RE = /Ã[\u0080-\u00BF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018-\u201A\u201C-\u201E\u2020-\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]|Â[\u00A0-\u00BF]/;

// ---------------------------------------------------------------------------------------------
// Texto y CSV
// ---------------------------------------------------------------------------------------------

/** Igual que private.odepa_norm(): NFC, sin espacios extremos, espacios internos colapsados; vacío → null. */
export function normText(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).normalize('NFC').replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '').replace(/[ \t\r\n]+/g, ' ');
  return s === '' ? null : s;
}

/** Comparación de encabezados: sin tildes, minúsculas, espacios colapsados (para detectar renombres triviales). */
function headerKey(h) {
  return String(h).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Detecta BOM / codificación y decodifica. UTF-8 estricto; si no es UTF-8 válido, windows-1252. */
export function decodeBuffer(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(3)), encoding: 'utf-8', bom: true };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(buf.subarray(2)), encoding: 'utf-16le', bom: true };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(buf.subarray(2)), encoding: 'utf-16be', bom: true };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'utf-8', bom: false };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(buf), encoding: 'windows-1252', bom: false };
  }
}

/** Separador más frecuente FUERA de comillas en la primera línea. */
export function detectDelimiter(text) {
  const candidates = [',', ';', '\t', '|'];
  const counts = Object.fromEntries(candidates.map((c) => [c, 0]));
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') inQ = !inQ;
    else if (!inQ && (ch === '\n' || ch === '\r')) break;
    else if (!inQ && ch in counts) counts[ch]++;
  }
  let best = ',';
  for (const c of candidates) if (counts[c] > counts[best]) best = c;
  return best;
}

/**
 * Parser RFC 4180 (comillas dobles, "" escapado, saltos de línea dentro de comillas, CRLF/LF).
 * Devuelve registros con su número de registro físico (1 = encabezado).
 */
export function parseCsv(text, delimiter) {
  const records = [];
  let field = '';
  let row = [];
  let inQ = false;
  let quotedField = false;
  let recNo = 1;
  let crlf = 0;
  let lf = 0;
  const pushField = () => {
    row.push(field);
    field = '';
    quotedField = false;
  };
  const pushRow = () => {
    pushField();
    if (!(row.length === 1 && row[0] === '' && !quotedField)) records.push({ n: recNo, values: row });
    row = [];
    recNo++;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQ = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') {
      if (field === '') {
        inQ = true;
        quotedField = true;
      } else field += ch; // comilla suelta dentro de un campo sin comillas: se conserva como dato
    } else if (ch === delimiter) pushField();
    else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i++;
        crlf++;
      }
      pushRow();
    } else if (ch === '\n') {
      lf++;
      pushRow();
    } else field += ch;
  }
  if (inQ) throw new Error('CSV_UNTERMINATED_QUOTE: comillas sin cerrar al final del archivo');
  if (field !== '' || row.length > 0) pushRow();
  return { records, lineEnding: crlf >= lf ? (crlf > 0 ? 'CRLF' : 'LF') : 'LF' };
}

/** Serializa un registro con el formato del archivo ODEPA (todas las columnas entre comillas). */
function csvLine(values, delimiter) {
  return values.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(delimiter);
}

// ---------------------------------------------------------------------------------------------
// Números, fechas y unidades
// ---------------------------------------------------------------------------------------------

/**
 * Número en la convención del archivo (coma decimal, es-CL). Devuelve {ok, value: '17666.6666'} o {ok:false, reason}.
 * Vacío → {ok:true, value:null} (un faltante NO se convierte en cero). Un punto sin coma es ambiguo (miles o
 * decimal) y se rechaza.
 */
export function parseNumber(raw) {
  const s = String(raw ?? '').trim();
  if (s === '') return { ok: true, value: null };
  let intPart;
  let frac = '';
  let m;
  if ((m = /^(\d+)(?:,(\d+))?$/.exec(s))) {
    intPart = m[1];
    frac = m[2] ?? '';
  } else if ((m = /^(\d{1,3}(?:\.\d{3})+),(\d+)$/.exec(s))) {
    intPart = m[1].replace(/\./g, '');
    frac = m[2];
  } else if (/^\d+\.\d+$/.test(s) || /^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    return { ok: false, reason: 'AMBIGUOUS_NUMBER' };
  } else {
    return { ok: false, reason: 'INVALID_NUMBER' };
  }
  intPart = intPart.replace(/^0+(?=\d)/, '');
  if (intPart.length > 14) return { ok: false, reason: 'NUMBER_OUT_OF_RANGE' };
  frac = frac.replace(/0+$/, '');
  return { ok: true, value: frac ? `${intPart}.${frac}` : intPart };
}

/** Compara decimales normalizados exactamente (sin coma flotante). */
export function cmpDecimal(a, b) {
  const [ai, af = ''] = a.split('.');
  const [bi, bf = ''] = b.split('.');
  const n = Math.max(af.length, bf.length);
  const x = BigInt(ai + af.padEnd(n, '0'));
  const y = BigInt(bi + bf.padEnd(n, '0'));
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Fecha ISO estricta y existente en el calendario. */
export function parseIsoDate(raw) {
  const s = String(raw ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return s;
}

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Fecha calendario en America/Santiago de un instante (D14). */
function santiagoDate(instant) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(instant));
}

/**
 * Kilos por unidad de comercialización SOLO cuando el texto lo declara de forma exacta.
 * «$/kilo» → 1; «$/saco 25 kilos» → 25. Rangos («1,5 a 2 kilos»), docenas, atados o sufijos → null.
 */
export function kgPerUnit(unitRaw) {
  const u = normText(unitRaw);
  if (!u) return null;
  if (/^\$\/kilo(?: \(volumen en unidades\))?$/.test(u)) return '1';
  const m = /^\$\/(?:caja|saco|malla|bandeja|cuna|cajón) (\d+(?:,\d+)?) kilos?$/.exec(u);
  if (m) {
    const n = parseNumber(m[1]);
    return n.ok && n.value && n.value !== '0' ? n.value : null;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Mapeo de productos
// ---------------------------------------------------------------------------------------------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Carga el mapeo explícito y las listas de revisión:
 *   * products: nombre ODEPA → producto del catálogo (coincidencia exacta).
 *   * reviewed_not_mapped: nombres revisados que NO se asignan (quedan sin product_id).
 *   * known_subsectors / reviewed_subsectors: subsectores conocidos y aquellos cuyos productos se revisaron uno a uno.
 *   * units: unidad de comercialización revisada → kilos por unidad exactos (cadena) o null (sin equivalencia).
 * Las listas de revisión son opcionales (un mapa sin ellas no activa los controles de cambios).
 */
export function loadProductMap(path = DEFAULT_PRODUCT_MAP) {
  const json = JSON.parse(readFileSync(path, 'utf8'));
  const map = new Map();
  for (const [name, entry] of Object.entries(json.products ?? {})) {
    const key = normText(name);
    if (!key || !UUID_RE.test(entry.product_id ?? '')) throw new Error(`product-map inválido en «${name}»`);
    if (map.has(key)) throw new Error(`product-map duplicado: «${name}»`);
    map.set(key, { product_id: entry.product_id, catalog_name: entry.catalog_name ?? null });
  }
  const reviewedNotMapped = new Set();
  for (const name of Object.keys(json.reviewed_not_mapped ?? {})) {
    if (name.startsWith('_')) continue;
    const key = normText(name);
    if (map.has(key)) throw new Error(`product-map: «${name}» está a la vez mapeado y en reviewed_not_mapped`);
    reviewedNotMapped.add(key);
  }
  const list = (v) => (Array.isArray(v) ? v.map(normText) : null);
  let units = null;
  if (json.units) {
    units = new Map();
    for (const [u, kg] of Object.entries(json.units)) {
      if (u.startsWith('_')) continue;
      if (kg !== null && !(typeof kg === 'string' && /^\d+(?:\.\d+)?$/.test(kg) && cmpDecimal(kg, '0') > 0)) {
        throw new Error(`product-map: kilos por unidad inválidos para «${u}» (use una cadena decimal positiva o null)`);
      }
      units.set(normText(u), kg);
    }
  }
  return {
    map,
    reviewedNotMapped,
    knownSubsectors: list(json.known_subsectors),
    reviewedSubsectors: list(json.reviewed_subsectors),
    units,
    version: json.version ?? null,
    path,
  };
}

// ---------------------------------------------------------------------------------------------
// Análisis
// ---------------------------------------------------------------------------------------------

/**
 * Analiza el archivo y decide el lote. No toca la base.
 * @param {Buffer} buf contenido del CSV
 * @param {object} o opciones: source {source_url, resource_id?, file_name, license, license_url?, downloaded_at,
 *   source_last_modified?, md5_expected?, size_expected?}, productMap (de loadProductMap), filters {onlyMapped,
 *   subsectors[], markets[], products[], since, until, lastWeeks}, maxQuarantineRatio
 */
export function analyze(input, o) {
  const src = o.source ?? {};
  const buf = maybeGunzip(input);
  for (const k of ['source_url', 'file_name', 'license', 'downloaded_at']) {
    if (!src[k]) throw new Error(`Falta el metadato de linaje «${k}» (use --source-url, --license, --downloaded-at o --ckan-resource).`);
  }
  if (Number.isNaN(Date.parse(src.downloaded_at))) throw new Error('downloaded_at no es una fecha ISO válida');
  const productMap = o.productMap ?? loadProductMap();
  const f = o.filters ?? {};
  const maxRatio = o.maxQuarantineRatio ?? 0.05;

  const sha256 = createHash('sha256').update(buf).digest('hex');
  const md5 = createHash('md5').update(buf).digest('hex');
  const errors = [];
  const warnings = [];
  if (src.md5_expected && src.md5_expected.toLowerCase() !== md5) {
    errors.push({ code: 'CHECKSUM_MISMATCH', message: `md5 del archivo (${md5}) ≠ hash declarado por la fuente (${src.md5_expected}).` });
  }
  if (src.size_expected != null && Number(src.size_expected) !== buf.length) {
    errors.push({ code: 'SIZE_MISMATCH', message: `Tamaño ${buf.length} ≠ declarado ${src.size_expected}.` });
  }
  if (src.license_id && !REVIEWED_LICENSE_IDS.includes(src.license_id)) {
    errors.push({ code: 'LICENSE_NOT_REVIEWED', message: `La licencia declarada («${src.license_id}») no es una de las revisadas (${REVIEWED_LICENSE_IDS.join(', ')}): revisar las condiciones antes de redistribuir; el lote no se publica.` });
  }
  if (src.license_conflict) {
    errors.push({ code: 'LICENSE_AMBIGUOUS', message: src.license_conflict });
  }

  const decoded = decodeBuffer(buf);
  const delimiter = detectDelimiter(decoded.text);
  const mojibake = MOJIBAKE_RE.exec(decoded.text);
  if (mojibake) {
    const at = decoded.text.slice(Math.max(0, mojibake.index - 20), mojibake.index + 20).replace(/[\r\n]+/g, ' ');
    errors.push({ code: 'ENCODING_SUSPECT', message: `Texto con codificación mezclada o doble (p. ej. «${at}»); decodificado como ${decoded.encoding}. El lote no se publica.` });
  }
  let parsed;
  try {
    parsed = parseCsv(decoded.text, delimiter);
  } catch (e) {
    errors.push({ code: 'CSV_PARSE_ERROR', message: String(e.message) });
    parsed = { records: [], lineEnding: null };
  }
  const [headerRec, ...dataRecs] = parsed.records;
  const header = headerRec ? headerRec.values.map((h) => h.replace(/^﻿/, '').trim()) : [];

  // Esquema: mismo conjunto de columnas que el diccionario (orden libre). Faltantes, extras o duplicadas → rechazo.
  const expected = new Map(SCHEMA_V1.map((c, i) => [headerKey(c.header), i]));
  const colToCanon = new Array(header.length).fill(-1);
  const seen = new Set();
  const unexpected = [];
  header.forEach((h, j) => {
    const k = headerKey(h);
    if (!expected.has(k)) unexpected.push(h);
    else if (seen.has(k)) unexpected.push(`${h} (duplicada)`);
    else {
      seen.add(k);
      colToCanon[j] = expected.get(k);
      const canon = SCHEMA_V1[expected.get(k)].header;
      if (h !== canon) warnings.push({ code: 'HEADER_NORMALIZED', message: `«${h}» reconocido como «${canon}» (tildes/mayúsculas/espacios).` });
    }
  });
  const missing = SCHEMA_V1.filter((c) => !seen.has(headerKey(c.header))).map((c) => c.header);
  if (!headerRec) errors.push({ code: 'EMPTY_FILE', message: 'El archivo no tiene encabezado.' });
  else if (missing.length || unexpected.length) {
    errors.push({ code: 'SCHEMA_MISMATCH', message: 'Las columnas no coinciden con el diccionario esperado; el lote no se publica.', missing, unexpected });
  }
  const schemaOk = !errors.some((e) => ['SCHEMA_MISMATCH', 'EMPTY_FILE', 'CSV_PARSE_ERROR'].includes(e.code));
  const format = { encoding: decoded.encoding, bom: decoded.bom, delimiter, line_ending: parsed.lineEnding };
  const formatDiff = Object.keys(EXPECTED_FORMAT).filter((k) => headerRec && format[k] !== EXPECTED_FORMAT[k]);
  if (formatDiff.length) {
    warnings.push({ code: 'FORMAT_CHANGED', message: `Formato distinto del publicado habitualmente por ODEPA: ${formatDiff.map((k) => `${k} ${JSON.stringify(format[k])} (esperado ${JSON.stringify(EXPECTED_FORMAT[k])})`).join(', ')}.` });
  }

  const downloadedDay = santiagoDate(src.downloaded_at);
  const maxAllowedDate = addDays(downloadedDay, 1);
  const subsectors = (f.subsectors ?? []).map(normText);
  const markets = (f.markets ?? []).map(normText);
  const productsFilter = (f.products ?? []).map(normText);

  const valid = [];
  const quarantine = [];
  const byKey = new Map();
  const seenNames = [];
  let duplicatesInFile = 0;

  if (schemaOk) {
    for (const rec of dataRecs) {
      const raw = new Array(SCHEMA_V1.length).fill('');
      let reason = null;
      if (rec.values.length !== header.length) {
        reason = `FIELD_COUNT: ${rec.values.length} campos (se esperaban ${header.length})`;
        rec.values.forEach((v, j) => {
          if (j < colToCanon.length && colToCanon[j] >= 0) raw[colToCanon[j]] = v;
        });
      } else rec.values.forEach((v, j) => (raw[colToCanon[j]] = v));

      if (!reason) {
        for (let i = 0; i < raw.length && !reason; i++) {
          if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw[i])) reason = `INVALID_CHARACTER: ${SCHEMA_V1[i].header}`;
          else if (raw[i].length > MAX_FIELD_LENGTH) reason = `FIELD_TOO_LONG: ${SCHEMA_V1[i].header}`;
        }
      }
      const dims = {
        region_code: normText(raw[IDX.id_region]),
        region: normText(raw[IDX.region]),
        market: normText(raw[IDX.mercado]),
        subsector: normText(raw[IDX.subsector]),
        product_raw: normText(raw[IDX.producto]),
        variety: normText(raw[IDX.variedad]),
        quality: normText(raw[IDX.calidad]),
        unit_raw: normText(raw[IDX.unidad]),
        origin: normText(raw[IDX.origen]),
      };
      const date = parseIsoDate(raw[IDX.fecha]);
      const nums = {};
      if (!reason) {
        for (const c of SCHEMA_V1.filter((c) => c.required)) {
          if (!normText(raw[IDX[c.key]])) {
            reason = `MISSING_REQUIRED: ${c.header}`;
            break;
          }
        }
      }
      if (!reason && !date) reason = 'INVALID_DATE: fecha inexistente o con formato distinto de AAAA-MM-DD';
      if (!reason && (date < MIN_DATE || date > maxAllowedDate)) reason = `DATE_OUT_OF_RANGE: ${date} (permitido ${MIN_DATE} … ${maxAllowedDate})`;
      if (!reason && dims.region_code && !/^\d{1,2}$/.test(dims.region_code)) reason = 'INVALID_REGION_CODE';
      if (!reason) {
        for (const key of ['volumen', 'precio_minimo', 'precio_maximo', 'precio_promedio']) {
          const r = parseNumber(raw[IDX[key]]);
          if (!r.ok) {
            reason = `${r.reason}: ${SCHEMA_V1[IDX[key]].header} = «${raw[IDX[key]]}»`;
            break;
          }
          nums[key] = r.value;
        }
      }
      if (!reason) {
        const { precio_minimo: mn, precio_maximo: mx, precio_promedio: av } = nums;
        if (mn === null && mx === null && av === null) reason = 'NO_PRICE: sin precio mínimo, máximo ni promedio';
        else if ([mn, mx, av].some((v) => v !== null && cmpDecimal(v, '0') <= 0)) reason = 'NON_POSITIVE_PRICE';
        else if ((mn !== null && mx !== null && cmpDecimal(mn, mx) > 0) || (mn !== null && av !== null && cmpDecimal(mn, av) > 0)
          || (av !== null && mx !== null && cmpDecimal(av, mx) > 0)) {
          reason = `PRICE_ORDER: no cumple mínimo ≤ promedio ≤ máximo (${mn ?? '—'} / ${av ?? '—'} / ${mx ?? '—'})`;
        }
      }

      const mapped = dims.product_raw ? productMap.map.get(dims.product_raw) ?? null : null;
      const kg = productMap.units?.has(dims.unit_raw) ? productMap.units.get(dims.unit_raw) : kgPerUnit(dims.unit_raw);
      const row = { n: rec.n, raw, date, dims, nums, product_id: mapped?.product_id ?? null, kg_per_unit: kg };
      seenNames.push(row);
      if (reason) {
        quarantine.push({ ...row, reason });
        continue;
      }
      const key = [date, dims.region_code, dims.region, dims.market, dims.subsector, dims.product_raw, dims.variety,
        dims.quality, dims.unit_raw, dims.origin].map((v) => v ?? '').join('\u001f');
      const vals = [nums.volumen, nums.precio_minimo, nums.precio_maximo, nums.precio_promedio].map((v) => v ?? '').join('\u001f');
      const prev = byKey.get(key);
      if (prev) {
        if (prev.vals === vals) {
          duplicatesInFile++;
          continue;
        }
        // Colisión: misma clave dimensional con otros valores → ambas a cuarentena (no se elige una).
        if (!prev.row.collided) {
          prev.row.collided = true;
          quarantine.push({ ...prev.row, reason: `KEY_COLLISION: misma clave que el registro ${rec.n} con otros valores` });
        }
        quarantine.push({ ...row, reason: `KEY_COLLISION: misma clave que el registro ${prev.row.n} con otros valores` });
        continue;
      }
      byKey.set(key, { vals, row });
      valid.push(row);
    }
  }
  const validRows = valid.filter((r) => !r.collided);
  quarantine.sort((a, b) => a.n - b.n);

  // Filtros (sobre valores normalizados). lastWeeks: relativo a la última fecha válida del archivo.
  const fileMax = validRows.reduce((m, r) => (r.date > m ? r.date : m), '');
  const fileMin = validRows.reduce((m, r) => (!m || r.date < m ? r.date : m), '');
  let since = f.since ?? null;
  if (f.lastWeeks && fileMax) {
    const s = addDays(fileMax, -(7 * Number(f.lastWeeks) - 1));
    since = since && since > s ? since : s;
  }
  const until = f.until ?? null;
  const inScope = (r, { dateKnown = true } = {}) => {
    if (f.onlyMapped && !r.product_id) return false;
    if (subsectors.length && !subsectors.includes(r.dims.subsector)) return false;
    if (markets.length && !markets.includes(r.dims.market)) return false;
    if (productsFilter.length && !productsFilter.includes(r.dims.product_raw)) return false;
    if (dateKnown && r.date && since && r.date < since) return false;
    if (dateKnown && r.date && until && r.date > until) return false;
    return true;
  };
  const scopeValid = validRows.filter((r) => inScope(r));
  const scopeQuarantine = quarantine.filter((r) => inScope(r));

  // Cambios de subsectores, nombres de productos y unidades (spec 10.2): lo no revisado detiene la publicación.
  if (schemaOk && productMap.knownSubsectors) {
    const unknown = [...new Set(seenNames.map((r) => r.dims.subsector).filter((s) => s && !productMap.knownSubsectors.includes(s)))].sort();
    if (unknown.length) {
      errors.push({ code: 'UNREVIEWED_SUBSECTOR', message: `Subsectores no reconocidos: ${unknown.map((s) => `«${s}»`).join(', ')}. Revisar product-map.json; el lote no se publica.`, subsectors: unknown });
    }
  }
  if (schemaOk && productMap.reviewedSubsectors) {
    const unknown = [...new Set(seenNames
      .filter((r) => r.dims.product_raw && productMap.reviewedSubsectors.includes(r.dims.subsector)
        && !productMap.map.has(r.dims.product_raw) && !productMap.reviewedNotMapped.has(r.dims.product_raw))
      .map((r) => r.dims.product_raw))].sort();
    if (unknown.length) {
      errors.push({ code: 'UNREVIEWED_PRODUCT', message: `Productos sin revisar en subsectores revisados: ${unknown.map((p) => `«${p}»`).join(', ')}. Agréguelos a products o reviewed_not_mapped (nunca se asignan al «más parecido»); el lote no se publica.`, products: unknown });
    }
  }
  if (schemaOk && productMap.units) {
    const unknown = [...new Set(scopeValid.filter((r) => r.product_id && !productMap.units.has(r.dims.unit_raw)).map((r) => r.dims.unit_raw))].sort();
    if (unknown.length) {
      errors.push({ code: 'UNREVIEWED_UNIT', message: `Unidades de comercialización sin revisar en productos del catálogo: ${unknown.map((u) => `«${u}»`).join(', ')}. Agréguelas a units (con sus kilos exactos o null); el lote no se publica.`, units: unknown });
    }
  }
  if (schemaOk && productMap.map.size && !productsFilter.length) {
    const present = new Set(scopeValid.filter((r) => r.product_id).map((r) => r.dims.product_raw));
    const absent = [...productMap.map.keys()].filter((p) => !present.has(p));
    if (absent.length) {
      warnings.push({ code: 'MAPPED_PRODUCT_ABSENT', message: `Productos del catálogo sin observaciones válidas en el alcance (puede ser estacional o un cambio de nombre): ${absent.join(', ')}.`, products: absent });
    }
  }

  const dataRows = dataRecs.length;
  const ratio = dataRows ? quarantine.length / dataRows : 0;
  if (schemaOk && dataRows === 0) errors.push({ code: 'NO_DATA_ROWS', message: 'El archivo no tiene filas de datos.' });
  if (schemaOk && ratio > maxRatio) {
    errors.push({ code: 'QUARANTINE_RATIO_EXCEEDED', message: `${quarantine.length} de ${dataRows} filas en cuarentena (${(ratio * 100).toFixed(1)} % > ${(maxRatio * 100).toFixed(1)} %): posible cambio de formato; el lote no se publica.` });
  }
  const status = errors.length ? 'rejected' : 'validated';

  const count = (rows, fn) => rows.reduce((acc, r) => ((acc[fn(r)] = (acc[fn(r)] ?? 0) + 1), acc), {});
  const scopeDates = scopeValid.map((r) => r.date).sort();
  return {
    status,
    errors,
    warnings,
    batch: {
      sha256,
      md5,
      file_size: buf.length,
      source_url: src.source_url,
      resource_id: src.resource_id ?? null,
      file_name: src.file_name,
      license: src.license,
      license_url: src.license_url ?? null,
      downloaded_at: new Date(src.downloaded_at).toISOString(),
      source_last_modified: src.source_last_modified ?? null,
      encoding: decoded.encoding,
      delimiter,
      columns: header,
      schema_version: SCHEMA_VERSION,
    },
    format: { ...format, header_line: headerRec?.values ?? [] },
    filters: {
      only_mapped: !!f.onlyMapped,
      subsectors: f.subsectors ?? [],
      markets: f.markets ?? [],
      products: f.products ?? [],
      since,
      until,
      last_weeks: f.lastWeeks ?? null,
      product_map_version: productMap.version,
    },
    counts: {
      data_rows: dataRows,
      valid_rows: validRows.length,
      quarantined_rows: quarantine.length,
      duplicates_in_file: duplicatesInFile,
      key_collisions: quarantine.filter((q) => q.reason.startsWith('KEY_COLLISION')).length,
      in_scope_valid: scopeValid.length,
      in_scope_quarantined: scopeQuarantine.length,
      in_scope_mapped: scopeValid.filter((r) => r.product_id).length,
      in_scope_unmapped: scopeValid.filter((r) => !r.product_id).length,
      in_scope_with_kg_per_unit: scopeValid.filter((r) => r.kg_per_unit).length,
    },
    dates: { file_min: fileMin || null, file_max: fileMax || null, scope_min: scopeDates[0] ?? null, scope_max: scopeDates.at(-1) ?? null },
    products: {
      mapped: count(scopeValid.filter((r) => r.product_id), (r) => r.dims.product_raw),
      unmapped: count(scopeValid.filter((r) => !r.product_id), (r) => r.dims.product_raw ?? '(vacío)'),
    },
    quarantine_reasons: count(quarantine, (q) => q.reason.split(':')[0]),
    rows: status === 'validated' ? scopeValid : [],
    quarantine: scopeQuarantine,
    allQuarantine: quarantine,
  };
}

// ---------------------------------------------------------------------------------------------
// SQL
// ---------------------------------------------------------------------------------------------

/**
 * Literal dólar con etiqueta derivada del contenido (determinista: el mismo archivo genera el mismo SQL byte a byte)
 * que NO aparece en el contenido (datos no confiables).
 */
function dollar(text) {
  const base = createHash('sha256').update(text).digest('hex').slice(0, 12);
  let tag = `$odepa_${base}$`;
  for (let i = 1; text.includes(tag); i++) tag = `$odepa_${base}_${i}$`;
  return `${tag}${text}${tag}`;
}

/**
 * JSON apto para jsonb: Postgres rechaza \u0000 y sustitutos sueltos («unsupported Unicode escape sequence»), lo que
 * abortaría toda la parte por UNA fila en cuarentena. Se reemplazan por marcas visibles (solo afecta a diagnósticos:
 * las filas válidas nunca llevan caracteres de control).
 */
function jsonbText(value) {
  return JSON.stringify(value, (_k, v) => (typeof v === 'string'
    ? v.replace(/\u0000/g, '\\u0000').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD')
    : v));
}

/** Valores originales de una fila en cuarentena, acotados (un campo enorme no infla el SQL). */
function quarantineRaw(raw) {
  return raw.map((v) => (v.length > 2 * MAX_FIELD_LENGTH ? `${v.slice(0, 2 * MAX_FIELD_LENGTH)}…[truncado: ${v.length} caracteres]` : v));
}

/** Acepta el original comprimido (.csv.gz, como se archiva en data/odepa/raw): el linaje usa los bytes descomprimidos. */
export function maybeGunzip(buf) {
  return buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf;
}

/** Comentario SQL de una línea seguro (sin saltos de línea ni caracteres de control). */
function safeComment(s) {
  return String(s).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').slice(0, 300);
}

function rowTuple(r) {
  return [r.n, r.date, r.nums.volumen, r.nums.precio_minimo, r.nums.precio_maximo, r.nums.precio_promedio, r.product_id, r.kg_per_unit, r.raw];
}

/**
 * Genera uno o más scripts SQL idempotentes (cada parte es una transacción completa: begin → odepa_begin →
 * ingest/quarantine → odepa_finish → commit). Devuelve [{name, sql}].
 */
export function buildSql(a, { chunkSize = 500, maxRowsPerFile = 0 } = {}) {
  const sha8 = a.batch.sha256.slice(0, 8);
  const rows = a.rows;
  const per = maxRowsPerFile > 0 ? maxRowsPerFile : Math.max(rows.length, 1);
  const parts = a.status === 'validated' ? Math.max(1, Math.ceil(rows.length / per)) : 1;
  const out = [];
  for (let p = 0; p < parts; p++) {
    const slice = a.status === 'validated' ? rows.slice(p * per, (p + 1) * per) : [];
    const meta = {
      ...a.batch,
      proposed_status: a.status,
      errors: a.errors,
      filters: a.filters,
      importer_version: IMPORTER_VERSION,
      part: p + 1,
      parts,
      report: { counts: a.counts, dates: a.dates, quarantine_reasons: a.quarantine_reasons },
    };
    const lines = [
      '-- =============================================================================================',
      '-- HortiNexo (nombre provisional) · GAMAC — Importación ODEPA (precios mayoristas de frutas y hortalizas).',
      `-- Generado por scripts/odepa/import.mjs (${IMPORTER_VERSION}). NO editar a mano.`,
      '-- Ejecutar en el SQL Editor de Supabase (rol postgres) o con service_role. Requiere la migración',
      '-- 20261127000100_odepa_import.sql. Idempotente: reejecutarlo no duplica observaciones (CA20) y deja',
      '-- una fila más en public.import_runs (historial).',
      `-- Fuente: ODEPA · ${safeComment(a.batch.source_url)}`,
      `-- Licencia declarada: ${safeComment(a.batch.license)}${a.batch.license_url ? ` · ${safeComment(a.batch.license_url)}` : ''}`,
      `-- Archivo: ${safeComment(a.batch.file_name)} · sha256 ${a.batch.sha256} · descargado ${a.batch.downloaded_at}`,
      `-- Estado propuesto: ${a.status}${a.errors.length ? ` (${safeComment(a.errors.map((e) => e.code).join(', '))})` : ''}`,
      `-- Parte ${p + 1} de ${parts} · observaciones en esta parte: ${slice.length} · en cuarentena (alcance): ${p === 0 ? a.quarantine.length : 0}`,
      '-- =============================================================================================',
      'begin;',
      `select private.odepa_begin(${dollar(jsonbText(meta))}::jsonb);`,
    ];
    for (let i = 0; i < slice.length; i += chunkSize) {
      lines.push(`select private.odepa_ingest(${dollar(jsonbText(slice.slice(i, i + chunkSize).map(rowTuple)))}::jsonb);`);
    }
    if (p === 0 && a.quarantine.length) {
      const q = a.quarantine.map((r) => [r.n, r.reason, quarantineRaw(r.raw)]);
      for (let i = 0; i < q.length; i += chunkSize) {
        lines.push(`select private.odepa_quarantine(${dollar(jsonbText(q.slice(i, i + chunkSize)))}::jsonb);`);
      }
    }
    const finish = {
      status: a.status === 'validated' ? 'published' : 'rejected',
      errors: a.errors,
      rows_total: a.counts.data_rows,
      rows_valid: a.counts.valid_rows,
      rows_quarantined: a.counts.quarantined_rows,
    };
    lines.push(`select private.odepa_finish(${dollar(jsonbText(finish))}::jsonb);`, 'commit;', '');
    const name = parts > 1 ? `odepa_${sha8}_part${String(p + 1).padStart(2, '0')}.sql` : `odepa_${sha8}.sql`;
    out.push({ name, sql: lines.join('\n'), rows: slice.length });
  }
  return out;
}

/** Subconjunto con el MISMO formato del original (BOM, separador, fin de línea, todas las columnas entre comillas). */
export function buildSubsetCsv(a, input) {
  const decoded = decodeBuffer(maybeGunzip(input));
  const { records } = parseCsv(decoded.text, a.format.delimiter);
  const keep = new Set([...a.rows.map((r) => r.n), ...a.quarantine.map((r) => r.n)]);
  const eol = a.format.line_ending === 'CRLF' ? '\r\n' : '\n';
  const lines = [csvLine(records[0].values, a.format.delimiter)];
  for (const rec of records.slice(1)) if (keep.has(rec.n)) lines.push(csvLine(rec.values, a.format.delimiter));
  return (a.format.bom ? '﻿' : '') + lines.join(eol) + eol;
}

export function buildReport(a, outputs) {
  return {
    importer_version: IMPORTER_VERSION,
    schema_version: SCHEMA_VERSION,
    generated_at: new Date().toISOString(),
    decision: { status: a.status, publishes: a.status === 'validated', errors: a.errors, warnings: a.warnings },
    source: {
      source_url: a.batch.source_url,
      resource_id: a.batch.resource_id,
      license: a.batch.license,
      license_url: a.batch.license_url,
      downloaded_at: a.batch.downloaded_at,
      source_last_modified: a.batch.source_last_modified,
    },
    file: { file_name: a.batch.file_name, sha256: a.batch.sha256, md5: a.batch.md5, size: a.batch.file_size, ...a.format, header_line: undefined, columns: a.batch.columns },
    filters: a.filters,
    counts: a.counts,
    dates: a.dates,
    products: a.products,
    quarantine_reasons: a.quarantine_reasons,
    quarantine_sample: a.allQuarantine.slice(0, 25).map((q) => ({ row_number: q.n, reason: q.reason, raw: quarantineRaw(q.raw) })),
    outputs,
  };
}

// ---------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------
const HELP = `Uso: node scripts/odepa/import.mjs (--file <csv|csv.gz> | --from-download <carpeta>) [opciones]

  --from-download <carpeta>    carpeta creada por scripts/odepa/fetch.mjs (download.json + original .csv.gz + CKAN):
                               toma de ella el archivo, la fecha de descarga y los metadatos CKAN

Linaje (obligatorio: URL, licencia y fecha de descarga; por flags o desde metadatos CKAN guardados):
  --source-url <url>           URL exacta de descarga del recurso
  --resource-id <id>           id del recurso CKAN
  --license <texto>            licencia tal como figura en los metadatos
  --license-url <url>
  --downloaded-at <ISO>        instante de la descarga (UTC)
  --file-name <nombre>         por defecto, el nombre del archivo (acepta el original comprimido .csv.gz)
  --ckan-resource <json>       respuesta guardada de /api/3/action/resource_show (url, id, hash md5, size, last_modified)
  --ckan-package <json>        respuesta guardada de /api/3/action/package_show (license_title, license_url)
Filtros (para no cargar el histórico completo):
  --only-mapped                solo productos del catálogo (product-map.json)
  --subsector <texto>          repetible
  --market <texto>             repetible (nombre exacto del mercado)
  --product <texto>            repetible (nombre ODEPA exacto)
  --since <AAAA-MM-DD>  --until <AAAA-MM-DD>  --last-weeks <N>
Otros:
  --product-map <json>         por defecto scripts/odepa/product-map.json
  --max-quarantine-ratio <r>   por defecto 0.05 (si se supera, el lote se rechaza)
  --max-rows-per-file <N>      divide el SQL en partes (cada una es una transacción completa)
  --out-dir <dir>              por defecto supabase/dist
  --sql-name <archivo.sql>     nombre del SQL (por defecto odepa_<sha8>.sql)
  --write-subset <csv>         escribe el subconjunto filtrado con el mismo formato del original
`;

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function sourceFromCkan(resourceJson, packageJson) {
  const r = resourceJson?.result ?? resourceJson ?? {};
  const p = packageJson?.result ?? packageJson ?? {};
  const licenseId = r.license_id ?? p.license_id ?? null;
  const licenseTitle = p.license_title ?? null;
  const conflict = r.license_id && p.license_id && r.license_id !== p.license_id
    ? `La licencia del recurso («${r.license_id}») difiere de la del conjunto de datos («${p.license_id}»): revisar antes de redistribuir.`
    : null;
  return {
    source_url: r.url ?? null,
    resource_id: r.id ?? null,
    license_id: licenseId,
    license_conflict: conflict,
    license: licenseTitle && licenseId ? `${licenseTitle} (${licenseId})` : licenseTitle ?? licenseId,
    license_url: p.license_url ?? null,
    source_last_modified: r.last_modified ? `${r.last_modified}${/Z|[+-]\d\d:?\d\d$/.test(r.last_modified) ? '' : 'Z'}` : null,
    md5_expected: r.hash && /^[0-9a-f]{32}$/i.test(r.hash) ? r.hash.toLowerCase() : null,
    size_expected: r.size ?? null,
    file_name: r.url ? decodeURIComponent(r.url.split('/').pop()) : null,
  };
}

export function runCli(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: {
      file: { type: 'string' },
      'from-download': { type: 'string' },
      'source-url': { type: 'string' },
      'resource-id': { type: 'string' },
      license: { type: 'string' },
      'license-url': { type: 'string' },
      'downloaded-at': { type: 'string' },
      'file-name': { type: 'string' },
      'ckan-resource': { type: 'string' },
      'ckan-package': { type: 'string' },
      'only-mapped': { type: 'boolean', default: false },
      subsector: { type: 'string', multiple: true },
      market: { type: 'string', multiple: true },
      product: { type: 'string', multiple: true },
      since: { type: 'string' },
      until: { type: 'string' },
      'last-weeks': { type: 'string' },
      'product-map': { type: 'string' },
      'max-quarantine-ratio': { type: 'string' },
      'max-rows-per-file': { type: 'string' },
      'out-dir': { type: 'string' },
      'sql-name': { type: 'string' },
      'write-subset': { type: 'string' },
      help: { type: 'boolean', default: false },
    },
    strict: true,
  });
  if (values['from-download']) {
    const dir = resolve(values['from-download']);
    const m = readJson(join(dir, 'download.json'));
    if (!m.archived_as || !m.downloaded_at) throw new Error('download.json incompleto: faltan archived_as o downloaded_at');
    values.file ??= join(dir, m.archived_as);
    values['downloaded-at'] ??= m.downloaded_at;
    if (m.resource_show) values['ckan-resource'] ??= join(dir, m.resource_show);
    if (m.package_show) values['ckan-package'] ??= join(dir, m.package_show);
    if (m.file_name) values['file-name'] ??= m.file_name;
  }
  if (values.help || !values.file) {
    process.stdout.write(HELP);
    return values.help ? 0 : 2;
  }
  for (const d of ['since', 'until']) {
    if (values[d] && !parseIsoDate(values[d])) throw new Error(`--${d} debe ser AAAA-MM-DD`);
  }
  for (const [flag, min] of [['last-weeks', 1], ['max-rows-per-file', 1], ['max-quarantine-ratio', 0]]) {
    const v = values[flag];
    if (v !== undefined && !(Number.isFinite(Number(v)) && Number(v) >= min)) throw new Error(`--${flag} debe ser un número ≥ ${min}`);
  }
  const ckan = values['ckan-resource'] || values['ckan-package']
    ? sourceFromCkan(values['ckan-resource'] ? readJson(values['ckan-resource']) : null, values['ckan-package'] ? readJson(values['ckan-package']) : null)
    : {};
  const source = {
    ...ckan,
    ...(values['source-url'] && { source_url: values['source-url'] }),
    ...(values['resource-id'] && { resource_id: values['resource-id'] }),
    ...(values.license && { license: values.license }),
    ...(values['license-url'] && { license_url: values['license-url'] }),
    ...(values['downloaded-at'] && { downloaded_at: values['downloaded-at'] }),
    ...(values['file-name'] && { file_name: values['file-name'] }),
  };
  source.file_name ??= basename(values.file).replace(/\.gz$/i, '');

  const buf = readFileSync(values.file);
  const a = analyze(buf, {
    source,
    productMap: loadProductMap(values['product-map'] ?? DEFAULT_PRODUCT_MAP),
    filters: {
      onlyMapped: values['only-mapped'],
      subsectors: values.subsector ?? [],
      markets: values.market ?? [],
      products: values.product ?? [],
      since: values.since ?? null,
      until: values.until ?? null,
      lastWeeks: values['last-weeks'] ? Number(values['last-weeks']) : null,
    },
    maxQuarantineRatio: values['max-quarantine-ratio'] ? Number(values['max-quarantine-ratio']) : 0.05,
  });
  const outDir = resolve(values['out-dir'] ?? DEFAULT_OUT_DIR);
  mkdirSync(outDir, { recursive: true });
  const files = buildSql(a, { maxRowsPerFile: values['max-rows-per-file'] ? Number(values['max-rows-per-file']) : 0 });
  if (values['sql-name'] && files.length === 1) files[0].name = values['sql-name'];
  const outputs = { sql: [], report: null, subset: null };
  for (const f of files) {
    const p = join(outDir, f.name);
    writeFileSync(p, f.sql);
    outputs.sql.push({ path: relative(process.cwd(), p), rows: f.rows, sha256: createHash('sha256').update(f.sql).digest('hex') });
  }
  if (values['write-subset']) {
    const csv = buildSubsetCsv(a, buf);
    const p = resolve(values['write-subset']);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, csv);
    outputs.subset = { path: relative(process.cwd(), p), rows: a.rows.length + a.quarantine.length, sha256: createHash('sha256').update(csv).digest('hex'), bytes: Buffer.byteLength(csv) };
  }
  const reportPath = join(outDir, files[0].name.replace(/(_part\d+)?\.sql$/, '.report.json'));
  outputs.report = relative(process.cwd(), reportPath);
  const report = buildReport(a, outputs);
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  const c = a.counts;
  process.stdout.write(
    `ODEPA ${a.status.toUpperCase()} · sha256 ${a.batch.sha256}\n`
      + `  filas: ${c.data_rows} · válidas: ${c.valid_rows} · cuarentena: ${c.quarantined_rows} · duplicadas idénticas: ${c.duplicates_in_file}\n`
      + `  en alcance: ${c.in_scope_valid} válidas (${c.in_scope_mapped} mapeadas, ${c.in_scope_unmapped} sin mapear) · ${c.in_scope_quarantined} en cuarentena\n`
      + `  fechas en alcance: ${a.dates.scope_min ?? '—'} … ${a.dates.scope_max ?? '—'}\n`
      + (a.errors.length ? `  ERRORES: ${a.errors.map((e) => `${e.code}: ${e.message}`).join(' | ')}\n` : '')
      + (a.warnings.length ? `  AVISOS: ${a.warnings.map((w) => `${w.code}: ${w.message}`).join(' | ')}\n` : '')
      + `  SQL: ${outputs.sql.map((s) => s.path).join(', ')}\n  informe: ${outputs.report}\n`
      + (outputs.subset ? `  subconjunto: ${outputs.subset.path} (${outputs.subset.rows} filas)\n` : ''),
  );
  return a.status === 'validated' ? 0 : 3;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = runCli();
  } catch (e) {
    process.stderr.write(`Error: ${e.message}\n`);
    process.exitCode = 1;
  }
}
