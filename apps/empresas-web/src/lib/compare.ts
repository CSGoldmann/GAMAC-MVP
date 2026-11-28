import { canCompare, parseDecimal, statusLabel } from '@hortinexo/domain';
import type { Offer, PurchaseRequest } from './data/types';
import { TAX_LABELS } from './format';

export interface OfferRow {
  offer: Offer;
  expired: boolean;
  /** Unidad igual a la de la solicitud → el total estimado es comparable. */
  sameUnitAsRequest: boolean;
  selectable: boolean;
  blockedReason: string | null;
}

export interface ComparisonWarning {
  kind: 'units' | 'tax' | 'transport' | 'expired' | 'quality' | 'tax_unknown';
  message: string;
}

function isPast(ts: string | null, now: Date): boolean {
  if (!ts) return false;
  const t = new Date(ts).getTime();
  return !Number.isNaN(t) && t <= now.getTime();
}

/**
 * Prepara la comparación de ofertas (6.4): advierte condiciones no comparables en vez de ocultarlas.
 * Sin equivalencias registradas visibles para el comprador, `canCompare` solo acepta la misma unidad
 * o docena↔unidad; nunca convierte cajón→kg (CA17).
 */
export function compareOffers(request: PurchaseRequest, offers: Offer[], now: Date = new Date()) {
  const requestOpen = request.status === 'published' && !isPast(request.expires_at, now);
  let remaining: bigint | null = null;
  try {
    remaining = parseDecimal(request.remaining_quantity);
  } catch {
    remaining = null;
  }

  const rows: OfferRow[] = offers.map((offer) => {
    const expired = offer.status === 'expired' || (offer.status === 'submitted' && isPast(offer.valid_until, now));
    let blockedReason: string | null = null;
    if (offer.status !== 'submitted') blockedReason = `Oferta ${statusLabel('offer', expired ? 'expired' : offer.status).toLowerCase()}.`;
    else if (expired) blockedReason = 'La vigencia de la oferta terminó.';
    else if (!requestOpen) blockedReason = 'La solicitud ya no admite selección.';
    else if (remaining !== null) {
      try {
        if (parseDecimal(offer.quantity) > remaining) blockedReason = 'Supera la cantidad pendiente de la solicitud.';
      } catch {
        /* cantidad ilegible: el servidor decide */
      }
    }
    return {
      offer,
      expired,
      sameUnitAsRequest: offer.unit_code === request.unit_code,
      selectable: blockedReason === null,
      blockedReason,
    };
  });

  const active = rows.filter((r) => !r.expired && (r.offer.status === 'submitted' || r.offer.status === 'selected'));
  const warnings: ComparisonWarning[] = [];

  // Unidades: cada par de unidades distintas sin equivalencia se advierte.
  const units = [...new Set(active.map((r) => r.offer.unit_code).concat(request.unit_code))];
  const unitMessages = new Set<string>();
  for (let i = 0; i < units.length; i++) {
    for (let j = i + 1; j < units.length; j++) {
      const c = canCompare(units[i]!, units[j]!, [], request.product_id);
      if (!c.comparable) unitMessages.add(c.message);
      else if (c.via !== 'same_unit') {
        unitMessages.add('Hay ofertas en docenas y en unidades: compara usando la equivalencia fija 1 docena = 12 unidades.');
      }
    }
  }
  for (const m of unitMessages) warnings.push({ kind: 'units', message: m });

  const taxes = new Set(active.map((r) => r.offer.tax_treatment));
  if (taxes.size > 1) {
    warnings.push({
      kind: 'tax',
      message: `Los impuestos se informan de forma distinta (${[...taxes].map((t) => TAX_LABELS[t] ?? t).join(' / ').toLowerCase()}): los precios no son directamente comparables.`,
    });
  } else if (taxes.has('not_specified')) {
    warnings.push({ kind: 'tax_unknown', message: 'Hay ofertas que no especifican si el precio incluye impuestos. Confírmalo antes de seleccionar.' });
  }

  const transport = new Set(active.map((r) => r.offer.includes_transport));
  if (transport.size > 1) {
    warnings.push({
      kind: 'transport',
      message: 'Algunas ofertas incluyen transporte y otras no: el precio por unidad no es directamente comparable.',
    });
  }

  const qualities = new Set(active.map((r) => (r.offer.quality ?? '').trim().toLowerCase()).filter(Boolean));
  if (qualities.size > 1) {
    warnings.push({ kind: 'quality', message: 'Las ofertas declaran calidades distintas; revisa la columna «Calidad».' });
  }

  const expiredCount = rows.filter((r) => r.expired).length;
  if (expiredCount > 0) {
    warnings.push({
      kind: 'expired',
      message: `${expiredCount === 1 ? 'Una oferta está vencida' : `${expiredCount} ofertas están vencidas`}: se muestran como referencia y no se pueden seleccionar.`,
    });
  }

  return { rows, warnings, requestOpen };
}
