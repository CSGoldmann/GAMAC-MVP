/**
 * Reglas de la UI sobre la oferta propia en una solicitud (RF11).
 *
 * El servidor devuelve el estado EFECTIVO (offer_effective_status): una oferta 'submitted' cuya vigencia
 * (valid_until) pasó se informa como 'expired'. Desde la migración 20261127000200, submit_offer guarda ese
 * vencimiento antes de validar, así que una oferta vencida ya NO bloquea enviar una nueva y no hace falta
 * retirarla (tampoco se puede: ya no está vigente).
 */
import type { OfferJson } from './data/opportunities';

type OfferStatus = OfferJson['status'];

/** Estados de la oferta propia que impiden enviar otra en la misma solicitud. */
export const OFFER_BLOCKING_STATUSES: ReadonlySet<OfferStatus> = new Set<OfferStatus>(['draft', 'submitted', 'selected']);

/** Estados de la oferta propia que se pueden retirar. */
export const OFFER_WITHDRAWABLE_STATUSES: ReadonlySet<OfferStatus> = new Set<OfferStatus>(['draft', 'submitted']);

export function offerBlocksNewOffer(status: OfferStatus | null | undefined): boolean {
  return status != null && OFFER_BLOCKING_STATUSES.has(status);
}

export function canWithdrawOffer(status: OfferStatus | null | undefined): boolean {
  return status != null && OFFER_WITHDRAWABLE_STATUSES.has(status);
}
