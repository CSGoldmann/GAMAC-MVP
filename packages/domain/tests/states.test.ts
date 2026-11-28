import { describe, expect, it } from 'vitest';
import { allowedTransitions, assertTransition, canTransition, isTerminal, statusLabel } from '../src/index';

describe('máquinas de estado (8.1)', () => {
  it('solicitud', () => {
    expect(canTransition('request', 'draft', 'published')).toBe(true);
    expect(canTransition('request', 'published', 'expired')).toBe(true);
    expect(canTransition('request', 'closed', 'published')).toBe(false);
    expect(canTransition('request', 'expired', 'published')).toBe(false);
    expect(isTerminal('request', 'cancelled')).toBe(true);
    expect(statusLabel('request', 'published')).toBe('Enviada');
  });
  it('oferta', () => {
    expect(canTransition('offer', 'submitted', 'selected')).toBe(true);
    expect(canTransition('offer', 'draft', 'selected')).toBe(false);
    expect(canTransition('offer', 'selected', 'withdrawn')).toBe(false);
  });
  it('pedido', () => {
    expect(allowedTransitions('order', 'awaiting_supplier')).toEqual(['confirmed', 'cancelled']);
    expect(canTransition('order', 'confirmed', 'delivered')).toBe(true);
    expect(canTransition('order', 'awaiting_supplier', 'delivered')).toBe(false);
    expect(canTransition('order', 'completed', 'cancelled')).toBe(false);
    expect(statusLabel('order', 'delivered')).toContain('no implica cobrado');
    expect(() => assertTransition('order', 'completed', 'confirmed')).toThrow(/No se puede pasar/);
  });
  it('estado desconocido', () => {
    expect(canTransition('order', 'nope', 'confirmed')).toBe(false);
  });
});
