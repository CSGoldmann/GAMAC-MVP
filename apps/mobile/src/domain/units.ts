// GENERADO — no editar; fuente: packages/domain
/**
 * Catálogo de unidades y comparabilidad (spec 8.2, RF02, CA17).
 *
 * Regla: NUNCA convertir automáticamente cajón, saco, malla, atado o bandeja a kg (ni a unidades).
 * La equivalencia debe estar registrada por producto/presentación (packaging_conversions) y
 * conservarse en la operación. La única conversión fija es docena ↔ unidad (12), que no depende
 * del producto.
 */

import { SCALE, formatDecimal, parseDecimal, roundHalfAwayFromZero } from './money';

export type UnitDimension = 'mass' | 'count' | 'package';
export type UnitCode = 'kg' | 'unidad' | 'cajon' | 'saco' | 'malla' | 'atado' | 'bandeja' | 'docena';

export interface UnitDefinition {
  code: UnitCode;
  name: string;
  plural: string;
  dimension: UnitDimension;
  /** Decimales permitidos al registrar cantidades. */
  decimals: number;
}

export const UNITS: Readonly<Record<UnitCode, UnitDefinition>> = {
  kg: { code: 'kg', name: 'kilo', plural: 'kilos', dimension: 'mass', decimals: 3 },
  unidad: { code: 'unidad', name: 'unidad', plural: 'unidades', dimension: 'count', decimals: 0 },
  docena: { code: 'docena', name: 'docena', plural: 'docenas', dimension: 'count', decimals: 0 },
  cajon: { code: 'cajon', name: 'cajón', plural: 'cajones', dimension: 'package', decimals: 0 },
  saco: { code: 'saco', name: 'saco', plural: 'sacos', dimension: 'package', decimals: 0 },
  malla: { code: 'malla', name: 'malla', plural: 'mallas', dimension: 'package', decimals: 0 },
  atado: { code: 'atado', name: 'atado', plural: 'atados', dimension: 'package', decimals: 0 },
  bandeja: { code: 'bandeja', name: 'bandeja', plural: 'bandejas', dimension: 'package', decimals: 0 },
};

export const UNIT_CODES = Object.keys(UNITS) as UnitCode[];

export function isUnitCode(code: unknown): code is UnitCode {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(UNITS, code);
}

export function unitLabel(code: string, quantity?: string | number): string {
  if (!isUnitCode(code)) return code;
  const u = UNITS[code];
  if (quantity === undefined) return u.name;
  try {
    return parseDecimal(quantity) === SCALE ? u.name : u.plural;
  } catch {
    return u.plural;
  }
}

/** Verifica que una cantidad respete los decimales de su unidad (p. ej., 1,5 cajones no). */
export function validateQuantityForUnit(quantity: string | number, unit: string): { ok: true } | { ok: false; message: string } {
  if (!isUnitCode(unit)) return { ok: false, message: `Unidad desconocida: «${unit}».` };
  let scaled: bigint;
  try {
    scaled = parseDecimal(quantity);
  } catch {
    return { ok: false, message: 'Cantidad inválida.' };
  }
  if (scaled <= 0n) return { ok: false, message: 'La cantidad debe ser mayor que cero.' };
  const step = 10n ** BigInt(4 - UNITS[unit].decimals);
  if (scaled % step !== 0n) {
    return {
      ok: false,
      message: UNITS[unit].decimals === 0 ? `La cantidad en ${UNITS[unit].plural} debe ser entera.` : `Máximo ${UNITS[unit].decimals} decimales para ${UNITS[unit].plural}.`,
    };
  }
  return { ok: true };
}

/** Equivalencia registrada (packaging_conversions): 1 `from_unit` = `factor` `to_unit`. */
export interface PackagingConversion {
  id?: string;
  product_id?: string | null;
  from_unit: string;
  to_unit: string;
  factor: string;
}

const FIXED: Array<{ from: UnitCode; to: UnitCode; factor: bigint }> = [{ from: 'docena', to: 'unidad', factor: 12n * SCALE }];

export type ComparabilityResult =
  | { comparable: true; via: 'same_unit' | 'fixed' | 'registered'; /** 1 a = factor b (4 decimales) */ factor: string; conversion?: PackagingConversion }
  | { comparable: false; reason: 'NO_EQUIVALENCE' | 'UNKNOWN_UNIT'; message: string };

/**
 * ¿Se pueden comparar cantidades o precios en `a` con `b`?
 * Solo con la misma unidad, la conversión fija docena↔unidad o una equivalencia registrada para
 * el producto (o genérica sin product_id). Nunca infiere cajón→kg.
 */
export function canCompare(
  a: string,
  b: string,
  conversions: readonly PackagingConversion[] = [],
  productId?: string | null,
): ComparabilityResult {
  if (!isUnitCode(a) || !isUnitCode(b)) {
    return { comparable: false, reason: 'UNKNOWN_UNIT', message: `Unidad desconocida: «${!isUnitCode(a) ? a : b}».` };
  }
  if (a === b) return { comparable: true, via: 'same_unit', factor: formatDecimal(SCALE) };
  for (const f of FIXED) {
    if (f.from === a && f.to === b) return { comparable: true, via: 'fixed', factor: formatDecimal(f.factor) };
    if (f.from === b && f.to === a) return { comparable: true, via: 'fixed', factor: formatDecimal(roundHalfAwayFromZero(SCALE * SCALE, f.factor)) };
  }
  const applicable = conversions.filter((c) => !c.product_id || !productId || c.product_id === productId);
  // Preferir la equivalencia específica del producto sobre una genérica.
  applicable.sort((x, y) => Number(Boolean(y.product_id)) - Number(Boolean(x.product_id)));
  for (const c of applicable) {
    let factor: bigint;
    try {
      factor = parseDecimal(c.factor);
    } catch {
      continue;
    }
    if (factor <= 0n) continue;
    if (c.from_unit === a && c.to_unit === b) return { comparable: true, via: 'registered', factor: formatDecimal(factor), conversion: c };
    if (c.from_unit === b && c.to_unit === a) {
      return { comparable: true, via: 'registered', factor: formatDecimal(roundHalfAwayFromZero(SCALE * SCALE, factor)), conversion: c };
    }
  }
  return {
    comparable: false,
    reason: 'NO_EQUIVALENCE',
    message: `No hay equivalencia registrada entre ${UNITS[a].name} y ${UNITS[b].name} para este producto. No se convierte ni se compara con precios por ${UNITS[b].name}.`,
  };
}

/** Convierte una cantidad de `from` a `to` solo si canCompare lo permite. */
export function convertQuantity(
  quantity: string,
  from: string,
  to: string,
  conversions: readonly PackagingConversion[] = [],
  productId?: string | null,
): { ok: true; quantity: string; via: string } | { ok: false; reason: string; message: string } {
  const c = canCompare(from, to, conversions, productId);
  if (!c.comparable) return { ok: false, reason: c.reason, message: c.message };
  const q = parseDecimal(quantity);
  // Usar el factor exacto en la dirección registrada para no acumular redondeos.
  let out: bigint;
  if (c.via === 'registered' && c.conversion && c.conversion.from_unit === to) {
    out = roundHalfAwayFromZero(q * SCALE, parseDecimal(c.conversion.factor));
  } else if (c.via === 'fixed' && from === 'unidad') {
    out = roundHalfAwayFromZero(q, 12n);
  } else {
    out = roundHalfAwayFromZero(q * parseDecimal(c.factor), SCALE);
  }
  return { ok: true, quantity: formatDecimal(out), via: c.via };
}

/** Convierte un precio unitario (CLP por `from`) a CLP por `to`, si es comparable. */
export function convertUnitPrice(
  pricePerFrom: string,
  from: string,
  to: string,
  conversions: readonly PackagingConversion[] = [],
  productId?: string | null,
): { ok: true; price: string } | { ok: false; reason: string; message: string } {
  // precio por `to` = precio por `from` ÷ (cuántos `to` hay en 1 `from`)
  const c = canCompare(from, to, conversions, productId);
  if (!c.comparable) return { ok: false, reason: c.reason, message: c.message };
  const qtyInTo = convertQuantity('1', from, to, conversions, productId);
  if (!qtyInTo.ok) return qtyInTo;
  const denom = parseDecimal(qtyInTo.quantity);
  if (denom <= 0n) return { ok: false, reason: 'NO_EQUIVALENCE', message: 'Equivalencia inválida.' };
  return { ok: true, price: formatDecimal(roundHalfAwayFromZero(parseDecimal(pricePerFrom) * SCALE, denom)) };
}
