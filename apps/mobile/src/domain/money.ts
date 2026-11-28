// GENERADO — no editar; fuente: packages/domain
/**
 * Dinero y decimales exactos (spec 9.2, D03).
 *
 * - Cantidades y precios unitarios: decimales con hasta 4 cifras, representados como `bigint`
 *   escalado ×10^4 (equivalente a `numeric(18,4)` en Postgres). Nunca se usan flotantes binarios
 *   para multiplicar o dividir.
 * - Totales CLP: pesos enteros. En el dominio se calculan con `bigint`; en JSON/payloads viajan
 *   como `number` entero seguro (|n| < 2^53) o como cadena.
 * - Regla de redondeo del total de línea: **mitad alejándose de cero** ("half away from zero"),
 *   que es exactamente lo que hace `round(numeric)` en PostgreSQL. Para importes positivos
 *   coincide con "half-up": 0,5 → 1; 2,5 → 3; 1,4999 → 1. El SQL debe usar
 *   `round(quantity * unit_price_clp)::bigint` sobre `numeric` (no sobre `double precision`,
 *   cuyo `round()` usa la regla del sistema).
 */

export const DECIMAL_PLACES = 4;
export const SCALE = 10_000n;

export class DecimalParseError extends Error {
  readonly code = 'INVALID_DECIMAL';
  constructor(message: string) {
    super(message);
    this.name = 'DecimalParseError';
  }
}

const DECIMAL_RE = /^([+-])?(\d+)(?:\.(\d+))?$/;

/**
 * Convierte una cadena decimal con punto ("200", "200.5", "-3.2500") a bigint escalado ×10^4.
 * Acepta `number` solo si es finito y su representación decimal tiene ≤ 4 decimales.
 * Rechaza más de 4 decimales (no redondea en silencio).
 */
export function parseDecimal(value: string | number | bigint): bigint {
  if (typeof value === 'bigint') return value * SCALE;
  let text: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new DecimalParseError('Número no finito.');
    text = String(value);
    if (/e/i.test(text)) throw new DecimalParseError(`Número fuera de rango: ${text}`);
  } else {
    text = value.trim();
  }
  const m = DECIMAL_RE.exec(text);
  if (!m) throw new DecimalParseError(`Decimal inválido: «${String(value)}»`);
  const sign = m[1] === '-' ? -1n : 1n;
  const intPart = m[2] ?? '0';
  const frac = m[3] ?? '';
  if (frac.length > DECIMAL_PLACES) {
    throw new DecimalParseError(`Se admiten hasta ${DECIMAL_PLACES} decimales: «${String(value)}»`);
  }
  const fracPadded = (frac + '0000').slice(0, DECIMAL_PLACES);
  return sign * (BigInt(intPart) * SCALE + BigInt(fracPadded));
}

/** Igual que parseDecimal pero acepta coma decimal (entrada de usuario es-CL: "1,5"). */
export function parseDecimalInput(value: string): bigint {
  const t = value.trim().replace(/\s+/g, '');
  if (t.includes(',') && t.includes('.')) {
    // "1.234,5" → miles con punto, decimal con coma
    return parseDecimal(t.replace(/\./g, '').replace(',', '.'));
  }
  return parseDecimal(t.replace(',', '.'));
}

/** Formatea un bigint escalado como cadena con punto y `places` decimales (por defecto 4). */
export function formatDecimal(scaled: bigint, places: number = DECIMAL_PLACES): string {
  if (places < 0 || places > DECIMAL_PLACES) throw new RangeError('places debe estar entre 0 y 4');
  const value = places === DECIMAL_PLACES ? scaled : roundHalfAwayFromZero(scaled, 10n ** BigInt(DECIMAL_PLACES - places));
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const unit = 10n ** BigInt(places);
  const int = abs / unit;
  const frac = abs % unit;
  const body = places === 0 ? int.toString() : `${int.toString()}.${frac.toString().padStart(places, '0')}`;
  return neg && abs !== 0n ? `-${body}` : body;
}

/** Normaliza a la forma canónica de 4 decimales usada en JSON ("200" → "200.0000"). */
export function normalizeDecimal(value: string | number): string {
  return formatDecimal(parseDecimal(value));
}

/**
 * División entera con redondeo "mitad alejándose de cero" (= round(numeric) de Postgres).
 * `divisor` debe ser > 0.
 */
export function roundHalfAwayFromZero(numerator: bigint, divisor: bigint): bigint {
  if (divisor <= 0n) throw new RangeError('El divisor debe ser positivo.');
  const neg = numerator < 0n;
  const abs = neg ? -numerator : numerator;
  const q = abs / divisor;
  const r = abs % divisor;
  const rounded = r * 2n >= divisor ? q + 1n : q;
  return neg ? -rounded : rounded;
}

/** Techo de numerator/divisor (divisor > 0). */
export function ceilDiv(numerator: bigint, divisor: bigint): bigint {
  if (divisor <= 0n) throw new RangeError('El divisor debe ser positivo.');
  const q = numerator / divisor;
  const r = numerator % divisor;
  return r > 0n ? q + 1n : q;
}

/**
 * Total de línea en pesos: round_half_away_from_zero(cantidad × precio_unitario).
 * Equivale a `round(quantity::numeric(18,4) * unit_price_clp::numeric(18,4))::bigint` en SQL.
 */
export function lineTotalClp(quantity: string | number, unitPrice: string | number): bigint {
  const q = parseDecimal(quantity);
  const p = parseDecimal(unitPrice);
  return roundHalfAwayFromZero(q * p, SCALE * SCALE);
}

/** Convierte un bigint CLP a number, verificando que sea un entero seguro. */
export function clpToNumber(value: bigint): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new RangeError('Importe CLP fuera del rango seguro.');
  return n;
}

/** Convierte un importe CLP (number entero, bigint o cadena entera) a bigint. */
export function toClpBigint(value: number | bigint | string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new RangeError(`Importe CLP no entero: ${value}`);
    return BigInt(value);
  }
  const t = value.trim();
  if (!/^-?\d+$/.test(t)) throw new RangeError(`Importe CLP no entero: «${value}»`);
  return BigInt(t);
}

function groupThousands(digits: string): string {
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += '.';
    out += digits[i];
  }
  return out;
}

/**
 * Formato es-CL de pesos: 120000 → "$120.000"; -3500 → "-$3.500".
 * Implementación manual (sin Intl) para que sea idéntica en Hermes, navegador y Node.
 */
export function formatCLP(value: bigint | number): string {
  const v = typeof value === 'bigint' ? value : toClpBigint(Number.isInteger(value) ? value : roundNumberHalfAway(value));
  const neg = v < 0n;
  const digits = (neg ? -v : v).toString();
  return `${neg ? '-' : ''}$${groupThousands(digits)}`;
}

function roundNumberHalfAway(n: number): number {
  // Solo para presentar valores no enteros recibidos por error; no se usa en cálculos.
  return n < 0 ? -Math.round(-n) : Math.round(n);
}

/** Formatea una cantidad decimal para mostrar en es-CL ("1234.5000" → "1.234,5"). */
export function formatQuantity(value: string | bigint, maxDecimals = 4): string {
  const scaled = typeof value === 'bigint' ? value : parseDecimal(value);
  const fixed = formatDecimal(scaled, maxDecimals);
  const neg = fixed.startsWith('-');
  const [int = '0', frac = ''] = (neg ? fixed.slice(1) : fixed).split('.');
  const trimmed = frac.replace(/0+$/, '');
  return `${neg ? '-' : ''}${groupThousands(int)}${trimmed ? ',' + trimmed : ''}`;
}

export type ParseClpResult =
  | { ok: true; value: number }
  | { ok: false; code: 'EMPTY' | 'INVALID_AMOUNT' | 'FRACTIONAL_PESOS' | 'NOT_POSITIVE' | 'OUT_OF_RANGE'; message: string };

const MULTIPLIERS: Array<{ re: RegExp; factor: bigint }> = [
  { re: /^(millones|millon|palos|palo|mm)$/, factor: 1_000_000n },
  { re: /^(mil|lucas|luca|k)$/, factor: 1_000n },
  { re: /^(pesos|peso|clp)$/, factor: 1n },
];

function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Interpreta un monto en pesos escrito por una persona en Chile.
 * Acepta: "35000", "35.000", "$35.000", "35 mil", "35mil", "35 lucas", "1,5 millones",
 * "2 palos", "1.200.000". El punto es separador de miles; la coma, decimal (solo útil con
 * multiplicador: "1,5 mil" = 1.500). No inventa: "35.5" o "35,5" sin multiplicador se rechazan.
 */
export function parseCLPInput(input: string): ParseClpResult {
  const raw = stripAccents(String(input ?? '').toLowerCase()).trim();
  if (!raw) return { ok: false, code: 'EMPTY', message: 'Ingresa un monto.' };
  let t = raw.replace(/^\$\s*/, '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^clp\s*/, '');
  // Separar número de palabra multiplicadora: "35mil" → "35 mil"
  const m = /^(\d[\d.,]*)\s*([a-z]+)?$/.exec(t);
  if (!m) return { ok: false, code: 'INVALID_AMOUNT', message: `No entendí el monto «${input}».` };
  const numText = m[1] ?? '';
  const word = m[2];
  let factor = 1n;
  if (word) {
    const mult = MULTIPLIERS.find((x) => x.re.test(word));
    if (!mult) return { ok: false, code: 'INVALID_AMOUNT', message: `No entendí «${word}» en el monto.` };
    factor = mult.factor;
  }
  // Validar grupos de miles: "1.234.567" o "1234567"; coma decimal opcional al final.
  const nm = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,4}))?$/.exec(numText);
  if (!nm) {
    return { ok: false, code: 'INVALID_AMOUNT', message: `«${input}» no es un monto válido. Usa punto para miles (ej.: 35.000).` };
  }
  const intDigits = (nm[1] ?? '0').replace(/\./g, '');
  const frac = nm[2] ?? '';
  const scaled = BigInt(intDigits) * SCALE + BigInt((frac + '0000').slice(0, 4));
  const totalScaled = scaled * factor;
  if (totalScaled % SCALE !== 0n) {
    return { ok: false, code: 'FRACTIONAL_PESOS', message: 'El monto en pesos no admite decimales.' };
  }
  const value = totalScaled / SCALE;
  if (value <= 0n) return { ok: false, code: 'NOT_POSITIVE', message: 'El monto debe ser mayor que cero.' };
  const n = Number(value);
  if (!Number.isSafeInteger(n)) return { ok: false, code: 'OUT_OF_RANGE', message: 'El monto es demasiado grande.' };
  return { ok: true, value: n };
}
