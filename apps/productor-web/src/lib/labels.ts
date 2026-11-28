/** Rótulos en español de valores técnicos (los estados siempre se muestran con texto, no solo color). */
export const ROLE_LABELS: Record<string, string> = {
  owner: 'Titular',
  collaborator: 'Colaborador/a',
  advisor: 'Asesor/a (solo lectura)',
  buyer_admin: 'Administrador/a de compras',
  buyer_member: 'Integrante de compras',
};

/** P-esc (contracts/rpc.md): owner | collaborator. */
export function canWrite(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'collaborator';
}

/** Exportar y administrar la presencia pública: solo titular. */
export function isOwner(role: string | null | undefined): boolean {
  return role === 'owner';
}

export const SOURCE_LABELS: Record<string, string> = {
  manual: 'Manual',
  mobile: 'App móvil',
  web: 'Web',
  order: 'Pedido',
};

export const KIND_LABELS: Record<string, string> = { sale: 'Venta', expense: 'Gasto' };

export const TAX_LABELS: Record<string, string> = {
  included: 'Impuestos incluidos',
  excluded: 'Impuestos excluidos',
  not_specified: 'Impuestos no informados',
};

export const METHOD_LABELS: Record<string, string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  other: 'Otro',
};

export const SETTLEMENT_STATUS_LABELS: Record<string, string> = {
  applied: 'Aplicado',
  in_review: 'En revisión (no suma al saldo)',
  reversed: 'Revertido',
};

export const LOGISTICS_LABELS: Record<string, string> = {
  pickup: 'Retiro por el comprador',
  delivery: 'Despacho del proveedor',
  either: 'Retiro o despacho',
};

export const MOVEMENT_LABELS: Record<string, string> = {
  harvest: 'Cosecha (entrada)',
  sale_out: 'Salida por venta',
  order_out: 'Salida por pedido',
  loss: 'Merma (salida)',
  return: 'Devolución (entrada)',
  adjustment_in: 'Ajuste de entrada',
  adjustment_out: 'Ajuste de salida',
};

export const PROFILE_STATUS_LABELS: Record<string, string> = {
  draft: 'Borrador (no visible para empresas)',
  published: 'Publicada en el directorio empresarial',
  withdrawn: 'Retirada (no visible para empresas)',
};

export const LISTING_KIND_LABELS: Record<string, string> = {
  in_stock: 'Existencia declarada',
  expected: 'Cosecha estimada (no es stock)',
};

export const CONFLICT_KIND_LABELS: Record<string, string> = {
  version_conflict: 'Edición simultánea',
  settlement_exceeds_balance: 'Abono mayor que el saldo',
};

export const ENTITY_LABELS: Record<string, string> = {
  contacts: 'Contacto',
  settlements: 'Abono',
  financial_documents: 'Documento',
};

export function docStatusLabel(status: string, role: string): string {
  if (role === 'reversal') return 'Reversa';
  if (status === 'reversed') return 'Revertido';
  if (role === 'replacement') return 'Vigente (sustituto)';
  return 'Vigente';
}

/** Tono visual de una oferta (siempre acompañado del texto de statusLabel). */
export function offerTone(status: string): 'success' | 'info' | 'neutral' {
  if (status === 'selected') return 'success';
  if (status === 'submitted') return 'info';
  return 'neutral';
}

export function orderTone(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  if (status === 'completed') return 'success';
  if (status === 'awaiting_supplier') return 'warning';
  if (status === 'disputed') return 'error';
  if (status === 'cancelled') return 'neutral';
  return 'info';
}
