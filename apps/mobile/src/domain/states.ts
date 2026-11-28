// GENERADO — no editar; fuente: packages/domain
/**
 * Máquinas de estado comerciales (spec 8.1).
 *
 * - Solicitud: draft → published → closed | expired | cancelled. Además draft → cancelled
 *   (descartar borrador). `published` = enviada a su audiencia autorizada (open o direct),
 *   no publicación abierta en internet.
 * - Oferta: draft → submitted → selected | rejected | withdrawn | expired. Además
 *   draft → withdrawn (descartar borrador).
 * - Pedido: awaiting_supplier → confirmed → delivered → completed; cancelled o disputed según
 *   transición autorizada. Pago y entrega son dimensiones independientes: «Entregado» no
 *   significa «cobrado».
 *
 * El servidor arbitra las transiciones (RPC); esto sirve a la UI para habilitar acciones.
 */

export type RequestStatus = 'draft' | 'published' | 'closed' | 'expired' | 'cancelled';
export type OfferStatus = 'draft' | 'submitted' | 'selected' | 'rejected' | 'withdrawn' | 'expired';
export type OrderStatus = 'awaiting_supplier' | 'confirmed' | 'delivered' | 'completed' | 'cancelled' | 'disputed';

export type MachineName = 'request' | 'offer' | 'order';

type Transitions<S extends string> = Readonly<Record<S, readonly S[]>>;

export const REQUEST_TRANSITIONS: Transitions<RequestStatus> = {
  draft: ['published', 'cancelled'],
  published: ['closed', 'expired', 'cancelled'],
  closed: [],
  expired: [],
  cancelled: [],
};

export const OFFER_TRANSITIONS: Transitions<OfferStatus> = {
  draft: ['submitted', 'withdrawn'],
  submitted: ['selected', 'rejected', 'withdrawn', 'expired'],
  selected: [],
  rejected: [],
  withdrawn: [],
  expired: [],
};

export const ORDER_TRANSITIONS: Transitions<OrderStatus> = {
  awaiting_supplier: ['confirmed', 'cancelled'],
  confirmed: ['delivered', 'cancelled', 'disputed'],
  delivered: ['completed', 'disputed'],
  disputed: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export const STATUS_LABELS = {
  request: {
    draft: 'Borrador',
    published: 'Enviada',
    closed: 'Cerrada',
    expired: 'Vencida',
    cancelled: 'Cancelada',
  } satisfies Record<RequestStatus, string>,
  offer: {
    draft: 'Borrador',
    submitted: 'Enviada',
    selected: 'Seleccionada',
    rejected: 'No seleccionada',
    withdrawn: 'Retirada',
    expired: 'Vencida',
  } satisfies Record<OfferStatus, string>,
  order: {
    awaiting_supplier: 'Esperando confirmación del proveedor',
    confirmed: 'Confirmado',
    delivered: 'Entregado (no implica cobrado)',
    completed: 'Completado',
    cancelled: 'Cancelado',
    disputed: 'En controversia',
  } satisfies Record<OrderStatus, string>,
} as const;

interface MachineMap {
  request: RequestStatus;
  offer: OfferStatus;
  order: OrderStatus;
}

const MACHINES: { [K in MachineName]: Transitions<MachineMap[K]> } = {
  request: REQUEST_TRANSITIONS,
  offer: OFFER_TRANSITIONS,
  order: ORDER_TRANSITIONS,
};

export function allowedTransitions<M extends MachineName>(machine: M, from: MachineMap[M]): readonly MachineMap[M][] {
  const table = MACHINES[machine] as Transitions<MachineMap[M]>;
  return table[from] ?? [];
}

export function canTransition<M extends MachineName>(machine: M, from: string, to: string): boolean {
  const table = MACHINES[machine] as Readonly<Record<string, readonly string[]>>;
  const next = table[from];
  return Array.isArray(next) && next.includes(to);
}

export function isTerminal<M extends MachineName>(machine: M, status: string): boolean {
  const table = MACHINES[machine] as Readonly<Record<string, readonly string[]>>;
  const next = table[status];
  return Array.isArray(next) && next.length === 0;
}

export function statusLabel(machine: MachineName, status: string): string {
  const labels = STATUS_LABELS[machine] as Readonly<Record<string, string>>;
  return labels[status] ?? status;
}

export class InvalidTransitionError extends Error {
  readonly code = 'INVALID_TRANSITION';
  constructor(machine: MachineName, from: string, to: string) {
    super(`No se puede pasar de «${statusLabel(machine, from)}» a «${statusLabel(machine, to)}».`);
    this.name = 'InvalidTransitionError';
  }
}

export function assertTransition(machine: MachineName, from: string, to: string): void {
  if (!canTransition(machine, from, to)) throw new InvalidTransitionError(machine, from, to);
}
