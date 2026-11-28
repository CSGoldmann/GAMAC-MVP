// GENERADO — no editar; fuente: packages/domain
/**
 * Calculadora de precio objetivo (spec 9.4, RF15, CA18, CA19).
 *
 *   cantidad_vendible = cantidad_cosechada_estimada × (1 − fraccion_merma)
 *   costo_por_unidad  = costos_totales_asignados / cantidad_vendible
 *   precio_con_recargo = costo_por_unidad × (1 + recargo_sobre_costo)
 *   precio_con_margen  = costo_por_unidad / (1 − margen_sobre_venta)
 *
 * Aritmética racional exacta con bigint (sin flotantes). El precio objetivo se redondea
 * HACIA ARRIBA al peso. Merma y tasa se ingresan como porcentaje ("20" = 20 %).
 * No es un precio de mercado ni una recomendación garantizada.
 */

import { DecimalParseError, SCALE, ceilDiv, formatDecimal, parseCLPInput, parseDecimal, parseDecimalInput, roundHalfAwayFromZero, clpToNumber } from './money';

export type PricingMode = 'markup' | 'margin';

export interface PricingInput {
  /**
   * Costos totales asignados en CLP (puede tener decimales si vienen de prorrateos). Acepta
   * formato es-CL: «300.000» = trescientos mil (punto de miles), «1.234,5» con coma decimal.
   */
  totalCostsClp: string | number | null | undefined;
  /**
   * Cantidad cosechada estimada en `unit`. Decimales con coma o punto («12,5», «12.5»); una cifra
   * como «1.200» es ambigua (miles o decimal) y se rechaza con AMBIGUOUS_NUMBER.
   */
  estimatedQuantity: string | number | null | undefined;
  /** Merma en porcentaje: 0 ≤ merma < 100. Por defecto 0. */
  lossPercent?: string | number | null;
  /** Modalidad elegida por el usuario: recargo sobre costo o margen sobre venta. */
  mode: PricingMode | null | undefined;
  /** Recargo o margen en porcentaje ("20" = 20 %). */
  ratePercent: string | number | null | undefined;
  /** Unidad de venta (código del catálogo), solo para rotular el resultado. */
  unit?: string;
}

export type PricingErrorCode =
  | 'INSUFFICIENT_INFORMATION'
  | 'INVALID_NUMBER'
  | 'AMBIGUOUS_NUMBER'
  | 'INVALID_QUANTITY'
  | 'INVALID_LOSS'
  | 'INVALID_MARGIN'
  | 'INVALID_RATE'
  | 'MODE_REQUIRED';

export type PricingField = 'totalCostsClp' | 'estimatedQuantity' | 'lossPercent' | 'mode' | 'ratePercent';

export interface PricingSuccess {
  ok: true;
  mode: PricingMode;
  unit: string | null;
  /** Cantidad vendible con 4 decimales. */
  sellableQuantity: string;
  /** Costo por unidad vendible con 4 decimales (redondeo mitad alejándose de cero). */
  costPerUnit: string;
  /** Costo por unidad redondeado al peso (presentación). */
  costPerUnitClp: number;
  /** Precio objetivo exacto con 4 decimales (antes de redondear al peso). */
  rawTargetPrice: string;
  /** Precio objetivo redondeado hacia arriba al peso. */
  targetPrice: number;
  formula: string;
  warnings: string[];
}

export interface PricingFailure {
  ok: false;
  code: PricingErrorCode;
  field: PricingField;
  message: string;
}

export type PricingResult = PricingSuccess | PricingFailure;

/** Racional n/d con d > 0. */
interface Rational {
  n: bigint;
  d: bigint;
}

const fromScaled = (scaled: bigint): Rational => ({ n: scaled, d: SCALE });
const mul = (a: Rational, b: Rational): Rational => ({ n: a.n * b.n, d: a.d * b.d });
const div = (a: Rational, b: Rational): Rational => {
  if (b.n === 0n) throw new RangeError('División por cero');
  const sign = b.n < 0n ? -1n : 1n;
  return { n: a.n * b.d * sign, d: a.d * b.n * sign };
};
const sub = (a: Rational, b: Rational): Rational => ({ n: a.n * b.d - b.n * a.d, d: a.d * b.d });
const add = (a: Rational, b: Rational): Rational => ({ n: a.n * b.d + b.n * a.d, d: a.d * b.d });
const ONE: Rational = { n: 1n, d: 1n };
const HUNDRED: Rational = { n: 100n, d: 1n };
const toScaled = (r: Rational): bigint => roundHalfAwayFromZero(r.n * SCALE, r.d);
const ceilInt = (r: Rational): bigint => ceilDiv(r.n, r.d);
const roundInt = (r: Rational): bigint => roundHalfAwayFromZero(r.n, r.d);

function isBlank(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
}

/** «1.234», «12.500», «1.234.567»: en es-CL el punto separa miles, pero también podría ser decimal. */
const DOT_THOUSANDS_RE = /^-?\d{1,3}(?:\.\d{3})+$/;
/** «300.000», «1.234.567,5»: punto de miles y coma decimal opcional (formato es-CL). */
const CLP_GROUPED_RE = /^-?\d{1,3}(?:\.\d{3})+(?:,\d{1,4})?$/;

/**
 * Costos en CLP. Acepta el formato chileno («300.000», «$300.000», «1.234.567,5»), las formas
 * de parseCLPInput («300 mil», «1,5 millones») y decimales con coma o punto («1234,5», «1234.5»).
 * Un número JS se toma tal cual (sin ambigüedad).
 */
function parseCostsField(v: string | number, field: PricingField, label: string): bigint | PricingFailure {
  if (typeof v === 'number') return parseField(v, field, label);
  const t = v.trim().replace(/^\$\s*/, '').replace(/\s+/g, ' ');
  if (CLP_GROUPED_RE.test(t)) {
    try {
      return parseDecimal(t.replace(/\./g, '').replace(',', '.'));
    } catch {
      return fail('INVALID_NUMBER', field, `${label}: ingresa un monto válido (máximo 4 decimales).`);
    }
  }
  if (/[a-z]/i.test(t)) {
    const clp = parseCLPInput(t);
    if (clp.ok) return BigInt(clp.value) * SCALE;
    return fail('INVALID_NUMBER', field, `${label}: ${clp.message}`);
  }
  return parseField(t, field, label);
}

function parseField(v: string | number, field: PricingField, label: string): bigint | PricingFailure {
  if (typeof v === 'string' && DOT_THOUSANDS_RE.test(v.trim())) {
    // «1.200» puede ser mil doscientos o uno coma dos: no se adivina (CA19, sin resultados falsos).
    const t = v.trim();
    return fail(
      'AMBIGUOUS_NUMBER',
      field,
      `${label}: «${t}» es ambiguo. Escribe ${t.replace(/\./g, '')} si son miles, o usa coma para decimales (ej.: ${t.replace('.', ',')}).`,
    );
  }
  try {
    return typeof v === 'number' ? parseDecimalInput(String(v)) : parseDecimalInput(v);
  } catch (e) {
    const detail = e instanceof DecimalParseError ? ' (máximo 4 decimales)' : '';
    return { ok: false, code: 'INVALID_NUMBER', field, message: `${label}: ingresa un número válido${detail}.` };
  }
}

const fail = (code: PricingErrorCode, field: PricingField, message: string): PricingFailure => ({ ok: false, code, field, message });

export function calculateTargetPrice(input: PricingInput): PricingResult {
  if (input.mode !== 'markup' && input.mode !== 'margin') {
    return fail('MODE_REQUIRED', 'mode', 'Elige la modalidad: recargo sobre el costo o margen sobre el precio de venta. No son lo mismo.');
  }
  if (isBlank(input.totalCostsClp)) {
    return fail('INSUFFICIENT_INFORMATION', 'totalCostsClp', 'Faltan los costos totales asignados. Sin costos no se puede calcular un precio objetivo.');
  }
  if (isBlank(input.estimatedQuantity)) {
    return fail('INSUFFICIENT_INFORMATION', 'estimatedQuantity', 'Falta la cantidad cosechada estimada.');
  }
  if (isBlank(input.ratePercent)) {
    return fail(
      'INSUFFICIENT_INFORMATION',
      'ratePercent',
      input.mode === 'markup' ? 'Falta el porcentaje de recargo sobre el costo.' : 'Falta el porcentaje de margen sobre la venta.',
    );
  }

  const costs = parseCostsField(input.totalCostsClp as string | number, 'totalCostsClp', 'Costos');
  if (typeof costs !== 'bigint') return costs;
  const qty = parseField(input.estimatedQuantity as string | number, 'estimatedQuantity', 'Cantidad');
  if (typeof qty !== 'bigint') return qty;
  const loss = isBlank(input.lossPercent) ? 0n : parseField(input.lossPercent as string | number, 'lossPercent', 'Merma');
  if (typeof loss !== 'bigint') return loss;
  const rate = parseField(input.ratePercent as string | number, 'ratePercent', input.mode === 'markup' ? 'Recargo' : 'Margen');
  if (typeof rate !== 'bigint') return rate;

  if (costs <= 0n) {
    return fail(
      'INSUFFICIENT_INFORMATION',
      'totalCostsClp',
      'Los costos deben ser mayores que cero. Completa semillas, insumos, mano de obra, energía, arriendo, transporte, envases y comisiones que correspondan.',
    );
  }
  if (qty < 0n) return fail('INVALID_QUANTITY', 'estimatedQuantity', 'La cantidad no puede ser negativa.');
  if (qty === 0n) {
    return fail('INSUFFICIENT_INFORMATION', 'estimatedQuantity', 'La cantidad vendible es cero: no se puede repartir el costo. Ingresa la cantidad estimada.');
  }
  const lossFraction = div(fromScaled(loss), HUNDRED);
  if (loss < 0n || loss >= 100n * SCALE) {
    return fail('INVALID_LOSS', 'lossPercent', 'La merma debe estar entre 0 % y menos de 100 %.');
  }
  const rateFraction = div(fromScaled(rate), HUNDRED);
  if (rate < 0n) {
    return fail('INVALID_RATE', 'ratePercent', 'El porcentaje no puede ser negativo.');
  }
  if (input.mode === 'margin' && rate >= 100n * SCALE) {
    return fail('INVALID_MARGIN', 'ratePercent', 'El margen sobre la venta debe ser menor que 100 %.');
  }

  const sellable = mul(fromScaled(qty), sub(ONE, lossFraction));
  if (sellable.n <= 0n) {
    return fail('INSUFFICIENT_INFORMATION', 'estimatedQuantity', 'La cantidad vendible resultante es cero.');
  }
  const costPerUnit = div(fromScaled(costs), sellable);
  const price = input.mode === 'markup' ? mul(costPerUnit, add(ONE, rateFraction)) : div(costPerUnit, sub(ONE, rateFraction));

  const formula =
    input.mode === 'markup'
      ? 'precio = (costos ÷ (cantidad × (1 − merma))) × (1 + recargo), redondeado hacia arriba al peso'
      : 'precio = (costos ÷ (cantidad × (1 − merma))) ÷ (1 − margen), redondeado hacia arriba al peso';

  const warnings = [
    'No es un precio de mercado ni una recomendación garantizada.',
    'No incluye impuestos ni comisiones salvo que los hayas sumado a los costos.',
  ];
  if (loss === 0n) warnings.push('Merma en 0 %: revisa si hubo pérdidas de selección o descarte.');

  return {
    ok: true,
    mode: input.mode,
    unit: input.unit ?? null,
    sellableQuantity: formatDecimal(toScaled(sellable)),
    costPerUnit: formatDecimal(toScaled(costPerUnit)),
    costPerUnitClp: clpToNumber(roundInt(costPerUnit)),
    rawTargetPrice: formatDecimal(toScaled(price)),
    targetPrice: clpToNumber(ceilInt(price)),
    formula,
    warnings,
  };
}
