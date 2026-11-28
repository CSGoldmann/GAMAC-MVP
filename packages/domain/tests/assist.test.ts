import { describe, expect, it } from 'vitest';
import { parseQuickEntry, suggestExpenseCategory } from '../src/index';

describe('suggestExpenseCategory (reglas, vocabulario chileno)', () => {
  it.each([
    ['2 sacos de guano', 'fertilizantes'],
    ['urea para el tomate', 'fertilizantes'],
    ['bencina camioneta', 'combustible_energia'],
    ['flete a la Vega', 'transporte'],
    ['jornal cosecha', 'mano_obra'],
    ['almácigos de lechuga', 'semillas_plantas'],
    ['plántulas de tomate', 'semillas_plantas'],
    ['fungicida para el oídio', 'otros_insumos'],
    ['mantención de la motobomba', 'mantenimiento'],
  ])('«%s» → %s', (text, cat) => {
    const s = suggestExpenseCategory(text);
    expect(s.kind).toBe('rules');
    expect(s.label).toBe('Sugerencia por reglas');
    expect(s.category).toBe(cat);
    expect(s.needsReview).toBe(true);
  });
  it('sin coincidencias: no inventa categoría', () => {
    const s = suggestExpenseCategory('cosas varias');
    expect(s.category).toBeNull();
    expect(s.confidence).toBe('none');
  });
  it('empate entre categorías: pide elegir', () => {
    const s = suggestExpenseCategory('bencina y flete');
    expect(s.category).toBeNull();
    expect(s.alternatives.sort()).toEqual(['combustible_energia', 'transporte']);
  });
  it('«abono» es ambiguo (fertilizante o pago parcial): confianza baja', () => {
    const s = suggestExpenseCategory('abono');
    expect(s.category).toBe('fertilizantes');
    expect(s.confidence).toBe('low');
  });
});

describe('parseQuickEntry → borrador, nunca confirma (CA23)', () => {
  it('«gasté 35 mil en fertilizante»', () => {
    const d = parseQuickEntry('gasté 35 mil en fertilizante');
    expect(d).toMatchObject({ kind: 'expense', amount_clp: 35000, category: 'fertilizantes', needsReview: true, source: 'rules' });
    expect(d).not.toHaveProperty('operation_id');
    expect(d).not.toHaveProperty('confirmed');
  });
  it.each([
    ['pagué $12.500 de flete', 12500, 'transporte'],
    ['compré 2 sacos de guano en 18.000', 18000, 'fertilizantes'],
    ['gaste 20 lucas en bencina', 20000, 'combustible_energia'],
    ['pagué 3 jornales 75000', 75000, 'mano_obra'],
  ])('«%s»', (text, amount, cat) => {
    expect(parseQuickEntry(text)).toMatchObject({ kind: 'expense', amount_clp: amount, category: cat, needsReview: true });
  });
  it('monto ambiguo («35» sin marca) → sin monto inventado', () => {
    const d = parseQuickEntry('gasté 35 en guano');
    expect(d.amount_clp).toBeNull();
    expect(d.needsReview).toBe(true);
    expect(d.issues.join(' ')).toMatch(/No está claro el monto/);
  });
  it('varios montos → no elige', () => {
    const d = parseQuickEntry('gasté 35 mil en guano y 10 mil en flete');
    expect(d.amount_clp).toBeNull();
    expect(d.issues.join(' ')).toMatch(/más de un monto/);
  });
  it('sin tipo claro → unknown', () => {
    const d = parseQuickEntry('35 mil guano');
    expect(d.kind).toBe('unknown');
    expect(d.amount_clp).toBe(35000);
    expect(d.needsReview).toBe(true);
  });
  it('venta', () => {
    expect(parseQuickEntry('vendí tomates por 120.000')).toMatchObject({ kind: 'sale', amount_clp: 120000, category: null });
  });
  it('sin monto', () => {
    expect(parseQuickEntry('compré urea').amount_clp).toBeNull();
  });
});
