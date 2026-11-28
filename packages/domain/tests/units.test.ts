import { describe, expect, it } from 'vitest';
import { canCompare, convertQuantity, convertUnitPrice, UNITS, validateQuantityForUnit } from '../src/index';

const TOMATE = '00000000-0000-4000-8000-000000000101';
const LECHUGA = '00000000-0000-4000-8000-000000000102';

describe('catálogo', () => {
  it('incluye las 8 unidades con dimensión', () => {
    expect(Object.keys(UNITS).sort()).toEqual(['atado', 'bandeja', 'cajon', 'docena', 'kg', 'malla', 'saco', 'unidad']);
    expect(UNITS.cajon.dimension).toBe('package');
    expect(UNITS.kg.dimension).toBe('mass');
  });
  it('valida decimales por unidad', () => {
    expect(validateQuantityForUnit('1.5', 'cajon').ok).toBe(false);
    expect(validateQuantityForUnit('1.5', 'kg').ok).toBe(true);
    expect(validateQuantityForUnit('0', 'kg').ok).toBe(false);
  });
});

describe('CA17: cajones sin equivalencia registrada', () => {
  it('no convierte cajón a kg ni compara con precio por kg', () => {
    const r = canCompare('cajon', 'kg', []);
    expect(r.comparable).toBe(false);
    if (!r.comparable) {
      expect(r.reason).toBe('NO_EQUIVALENCE');
      expect(r.message).toContain('No hay equivalencia registrada');
    }
    expect(convertQuantity('10', 'cajon', 'kg').ok).toBe(false);
    expect(convertUnitPrice('9000', 'cajon', 'kg').ok).toBe(false);
  });
  it('tampoco saco, malla, atado ni bandeja → kg o unidad', () => {
    for (const u of ['saco', 'malla', 'atado', 'bandeja']) {
      expect(canCompare(u, 'kg').comparable).toBe(false);
      expect(canCompare(u, 'unidad').comparable).toBe(false);
    }
  });
  it('la equivalencia de otro producto no sirve', () => {
    const conv = [{ product_id: LECHUGA, from_unit: 'cajon', to_unit: 'kg', factor: '10' }];
    expect(canCompare('cajon', 'kg', conv, TOMATE).comparable).toBe(false);
  });
  it('con equivalencia registrada para el producto sí compara', () => {
    const conv = [{ product_id: TOMATE, from_unit: 'cajon', to_unit: 'kg', factor: '18' }];
    expect(canCompare('cajon', 'kg', conv, TOMATE)).toMatchObject({ comparable: true, via: 'registered', factor: '18.0000' });
    expect(convertQuantity('10', 'cajon', 'kg', conv, TOMATE)).toMatchObject({ ok: true, quantity: '180.0000' });
    expect(convertQuantity('36', 'kg', 'cajon', conv, TOMATE)).toMatchObject({ ok: true, quantity: '2.0000' });
    expect(convertUnitPrice('9000', 'cajon', 'kg', conv, TOMATE)).toMatchObject({ ok: true, price: '500.0000' });
  });
  it('misma unidad y docena↔unidad son comparables', () => {
    expect(canCompare('kg', 'kg').comparable).toBe(true);
    expect(convertQuantity('2', 'docena', 'unidad')).toMatchObject({ ok: true, quantity: '24.0000' });
    expect(convertQuantity('6', 'unidad', 'docena')).toMatchObject({ ok: true, quantity: '0.5000' });
  });
});
