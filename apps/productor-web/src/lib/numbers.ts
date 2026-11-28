/**
 * Entrada numérica de personas en Chile, sobre las primitivas exactas del dominio (sin flotantes).
 * - Cantidades: coma decimal («12,5»); «1.200» es ambiguo y se rechaza (igual que la calculadora).
 * - Precios unitarios en pesos: punto de miles («1.200» = mil doscientos) y coma decimal opcional.
 * - Montos en pesos: parseCLPInput del dominio («35.000», «35 mil»).
 */
import { formatDecimal, parseCLPInput, parseDecimal, validateQuantityForUnit } from '@hortinexo/domain';

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

const DOT_THOUSANDS_RE = /^\d{1,3}(?:\.\d{3})+$/;
const CLP_GROUPED_RE = /^\d{1,3}(?:\.\d{3})+(?:,\d{1,4})?$/;

/** Cantidad → cadena canónica «200.0000», validando los decimales de la unidad. */
export function parseQuantityInput(input: string, unit: string): Parsed<string> {
  const t = input.trim().replace(/\s+/g, '');
  if (!t) return { ok: false, message: 'Ingresa la cantidad.' };
  if (DOT_THOUSANDS_RE.test(t)) {
    return {
      ok: false,
      message: `«${t}» es ambiguo. Escribe ${t.replace(/\./g, '')} si son miles, o usa coma para decimales (ej.: ${t.replace('.', ',')}).`,
    };
  }
  let canonical: string;
  try {
    canonical = formatDecimal(parseDecimal(t.replace(',', '.')));
  } catch {
    return { ok: false, message: 'Cantidad inválida (usa coma para decimales, máximo 4).' };
  }
  const v = validateQuantityForUnit(canonical, unit);
  if (!v.ok) return { ok: false, message: v.message };
  return { ok: true, value: canonical };
}

/** Precio unitario en pesos (puede tener hasta 4 decimales) → «600.0000». */
export function parseUnitPriceInput(input: string, { allowZero = true } = {}): Parsed<string> {
  const t = input.trim().replace(/^\$\s*/, '').replace(/\s+/g, '');
  if (!t) return { ok: false, message: 'Ingresa el precio unitario.' };
  let scaled: bigint;
  try {
    scaled = CLP_GROUPED_RE.test(t) ? parseDecimal(t.replace(/\./g, '').replace(',', '.')) : parseDecimal(t.replace(',', '.'));
  } catch {
    return { ok: false, message: 'Precio inválido. Ejemplos: 600, 1.200 o 1.250,5.' };
  }
  if (scaled < 0n) return { ok: false, message: 'El precio no puede ser negativo.' };
  if (!allowZero && scaled === 0n) return { ok: false, message: 'El precio debe ser mayor que cero.' };
  return { ok: true, value: formatDecimal(scaled) };
}

/** Monto entero en pesos (abonos). */
export function parseAmountInput(input: string): Parsed<number> {
  const r = parseCLPInput(input);
  return r.ok ? { ok: true, value: r.value } : { ok: false, message: r.message };
}

/** Decimal de la base («300.0000») → texto editable es-CL («300», «12,5»). */
export function toInputDecimal(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s.replace('.', ',');
}
