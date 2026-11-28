import { describe, expect, it } from 'vitest';
import { formatCLP, formatDecimal, formatQuantity, lineTotalClp, normalizeDecimal, parseCLPInput, parseDecimal, parseDecimalInput, roundHalfAwayFromZero } from '../src/index';

describe('decimales exactos', () => {
  it('parsea y formatea con escala 10^4', () => {
    expect(parseDecimal('200')).toBe(2_000_000n);
    expect(parseDecimal('200.5')).toBe(2_005_000n);
    expect(parseDecimal('-3.2500')).toBe(-32_500n);
    expect(formatDecimal(2_005_000n)).toBe('200.5000');
    expect(normalizeDecimal('600')).toBe('600.0000');
    expect(parseDecimalInput('1,5')).toBe(15_000n);
    expect(formatQuantity('1234.5000')).toBe('1.234,5');
  });
  it('rechaza más de 4 decimales y texto inválido', () => {
    expect(() => parseDecimal('1.23456')).toThrow();
    expect(() => parseDecimal('abc')).toThrow();
    expect(() => parseDecimal(1e21)).toThrow();
  });
  it('0.1 + 0.2 exacto (sin flotantes binarios)', () => {
    expect(formatDecimal(parseDecimal('0.1') + parseDecimal('0.2'))).toBe('0.3000');
  });
});

describe('lineTotalClp: mitad alejándose de cero (= round(numeric) de Postgres)', () => {
  it('200 kg × 600 = 120.000', () => {
    expect(lineTotalClp('200.0000', '600.0000')).toBe(120_000n);
  });
  it('redondea .5 hacia arriba (no bancario)', () => {
    expect(lineTotalClp('0.5', '1')).toBe(1n);
    expect(lineTotalClp('2.5', '1')).toBe(3n);
    expect(lineTotalClp('1.5', '1')).toBe(2n);
    expect(lineTotalClp('1.4999', '1')).toBe(1n);
    expect(lineTotalClp('0.3333', '3')).toBe(1n);
    expect(lineTotalClp('1.25', '333.3333')).toBe(417n); // 416,666625
  });
  it('negativos se alejan de cero', () => {
    expect(roundHalfAwayFromZero(-25n, 10n)).toBe(-3n);
    expect(roundHalfAwayFromZero(-24n, 10n)).toBe(-2n);
  });
});

describe('formatCLP es-CL', () => {
  it('formatea con punto de miles', () => {
    expect(formatCLP(120000)).toBe('$120.000');
    expect(formatCLP(120000n)).toBe('$120.000');
    expect(formatCLP(0)).toBe('$0');
    expect(formatCLP(999)).toBe('$999');
    expect(formatCLP(1234567)).toBe('$1.234.567');
    expect(formatCLP(-3500)).toBe('-$3.500');
  });
});

describe('parseCLPInput', () => {
  it.each([
    ['35 mil', 35000],
    ['35mil', 35000],
    ['35.000', 35000],
    ['35000', 35000],
    ['$35.000', 35000],
    ['$ 35000', 35000],
    ['35 lucas', 35000],
    ['1,5 mil', 1500],
    ['1,5 millones', 1500000],
    ['2 palos', 2000000],
    ['1.200.000', 1200000],
  ])('%s → %d', (input, expected) => {
    expect(parseCLPInput(input)).toEqual({ ok: true, value: expected });
  });
  it.each(['', 'treinta', '35.5', '35,5', '0', '35 dolares', '3.50.000'])('rechaza «%s»', (input) => {
    const r = parseCLPInput(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message.length).toBeGreaterThan(0);
  });
});
