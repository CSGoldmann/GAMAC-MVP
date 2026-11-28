/** Interpretación de entradas de formulario (es-CL) usando el dominio. Sin React Native. */

import { UNITS, formatDecimal, isIsoDate, isUnitCode, parseCLPInput, parseDecimalInput, validateQuantityForUnit } from '../domain';

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

/**
 * Cantidad física: acepta «12», «12,5», «12.5». Rechaza «1.200» (¿mil doscientos o 1,2?)
 * para no adivinar, y respeta los decimales de la unidad (cajones enteros, kg ≤ 3 decimales).
 */
export function parseQuantity(text: string, unit: string): Parsed<string> {
  const t = (text ?? '').trim().replace(/\s+/g, '');
  if (!t) return { ok: false, message: 'Ingresa la cantidad.' };
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    return { ok: false, message: `«${t}» es ambiguo: ¿${t.replace(/\./g, '')} o ${t.replace('.', ',')}? Escríbelo sin punto de miles (ej.: ${t.replace(/\./g, '')}) o con coma decimal.` };
  }
  let scaled: bigint;
  try {
    scaled = parseDecimalInput(t);
  } catch {
    return { ok: false, message: 'Cantidad inválida. Usa números, con coma para decimales (ej.: 12,5).' };
  }
  const value = formatDecimal(scaled);
  if (!isUnitCode(unit)) return { ok: false, message: 'Elige la unidad.' };
  const v = validateQuantityForUnit(value, unit);
  if (!v.ok) return { ok: false, message: v.message };
  return { ok: true, value };
}

/** Monto en pesos enteros: «35000», «35.000», «$35.000», «35 mil», «35 lucas». */
export function parseAmount(text: string): Parsed<number> {
  const r = parseCLPInput(text ?? '');
  return r.ok ? { ok: true, value: r.value } : { ok: false, message: r.message };
}

export function parseDate(text: string, label = 'Fecha'): Parsed<string> {
  const t = (text ?? '').trim();
  // Acepta DD-MM-AAAA (habitual en Chile) y AAAA-MM-DD.
  const cl = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(t);
  const iso = cl ? `${cl[3]}-${cl[2]!.padStart(2, '0')}-${cl[1]!.padStart(2, '0')}` : t;
  if (!isIsoDate(iso)) return { ok: false, message: `${label}: usa el formato DD-MM-AAAA.` };
  return { ok: true, value: iso };
}

/** 'AAAA-MM-DD' → 'DD-MM-AAAA' para mostrar en un campo editable. */
export function isoToInput(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : iso;
}

export const UNIT_OPTIONS = (Object.keys(UNITS) as Array<keyof typeof UNITS>).map((code) => ({ value: code, label: UNITS[code].name }));

export const METHOD_OPTIONS = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'transfer', label: 'Transferencia' },
  { value: 'other', label: 'Otro' },
] as const;

export const TAX_OPTIONS = [
  { value: 'not_specified', label: 'No especificado' },
  { value: 'included', label: 'IVA incluido' },
  { value: 'excluded', label: 'Más IVA' },
] as const;
