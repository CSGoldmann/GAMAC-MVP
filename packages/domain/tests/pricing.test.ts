import { describe, expect, it } from 'vitest';
import { calculateTargetPrice } from '../src/index';

describe('CA18: costo 300.000 y 600 kg vendibles', () => {
  it('costo 500/kg; recargo 20 % → 600', () => {
    const r = calculateTargetPrice({ totalCostsClp: '300000', estimatedQuantity: '600', mode: 'markup', ratePercent: '20', unit: 'kg' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.costPerUnit).toBe('500.0000');
    expect(r.costPerUnitClp).toBe(500);
    expect(r.targetPrice).toBe(600);
  });
  it('margen 20 % → 625', () => {
    const r = calculateTargetPrice({ totalCostsClp: 300000, estimatedQuantity: 600, mode: 'margin', ratePercent: 20 });
    expect(r.ok && r.targetPrice).toBe(625);
  });
  it('con merma: 750 kg y 20 % de merma = 600 vendibles', () => {
    const r = calculateTargetPrice({ totalCostsClp: '300000', estimatedQuantity: '750', lossPercent: '20', mode: 'markup', ratePercent: '0' });
    expect(r.ok && r.sellableQuantity).toBe('600.0000');
    expect(r.ok && r.targetPrice).toBe(500);
  });
  it('fracciones se redondean hacia arriba al peso', () => {
    const r = calculateTargetPrice({ totalCostsClp: '100000', estimatedQuantity: '300', mode: 'markup', ratePercent: '0' });
    expect(r.ok && r.rawTargetPrice).toBe('333.3333');
    expect(r.ok && r.targetPrice).toBe(334);
  });
  it('advierte que no es precio de mercado', () => {
    const r = calculateTargetPrice({ totalCostsClp: '300000', estimatedQuantity: '600', mode: 'markup', ratePercent: '20' });
    expect(r.ok && r.warnings.join(' ')).toContain('No es un precio de mercado');
  });
});

describe('CA19: falta de información, sin división por cero', () => {
  it('cantidad vendible cero', () => {
    const r = calculateTargetPrice({ totalCostsClp: '300000', estimatedQuantity: '0', mode: 'markup', ratePercent: '20' });
    expect(r).toMatchObject({ ok: false, code: 'INSUFFICIENT_INFORMATION', field: 'estimatedQuantity' });
  });
  it('costos sin completar', () => {
    for (const c of [null, undefined, '', '  ', '0']) {
      const r = calculateTargetPrice({ totalCostsClp: c, estimatedQuantity: '600', mode: 'markup', ratePercent: '20' });
      expect(r).toMatchObject({ ok: false, code: 'INSUFFICIENT_INFORMATION', field: 'totalCostsClp' });
      if (!r.ok) expect(r.message).toMatch(/costo/i);
    }
  });
  it('merma de 100 % no divide por cero', () => {
    expect(calculateTargetPrice({ totalCostsClp: '1', estimatedQuantity: '600', lossPercent: '100', mode: 'markup', ratePercent: '1' })).toMatchObject({ ok: false, code: 'INVALID_LOSS' });
    expect(calculateTargetPrice({ totalCostsClp: '1', estimatedQuantity: '600', lossPercent: '-1', mode: 'markup', ratePercent: '1' })).toMatchObject({ ok: false, code: 'INVALID_LOSS' });
  });
  it('margen de 100 % o más no divide por cero', () => {
    expect(calculateTargetPrice({ totalCostsClp: '1', estimatedQuantity: '600', mode: 'margin', ratePercent: '100' })).toMatchObject({ ok: false, code: 'INVALID_MARGIN' });
  });
  it('recargo de 100 % sí es válido (no es margen)', () => {
    const r = calculateTargetPrice({ totalCostsClp: '300000', estimatedQuantity: '600', mode: 'markup', ratePercent: '100' });
    expect(r.ok && r.targetPrice).toBe(1000);
  });
  it('exige elegir modalidad', () => {
    expect(calculateTargetPrice({ totalCostsClp: '1', estimatedQuantity: '1', mode: null, ratePercent: '1' })).toMatchObject({ ok: false, code: 'MODE_REQUIRED' });
  });
  it('número inválido', () => {
    expect(calculateTargetPrice({ totalCostsClp: 'mucho', estimatedQuantity: '1', mode: 'markup', ratePercent: '1' })).toMatchObject({ ok: false, code: 'INVALID_NUMBER' });
  });
});
