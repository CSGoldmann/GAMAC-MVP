'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { formatDecimal, parseDecimalInput } from '@hortinexo/domain';
import { requireBuyer } from '@/lib/data/context';
import { cancelOrder, recordDeliveryEvent, type DeliveryEventInput } from '@/lib/data/orders';
import { RpcError, errorState, type ActionState } from '@/lib/errors';

function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === 'string' ? v.trim() : '';
}

function qty(raw: string): { ok: true; value?: string } | { ok: false } {
  if (!raw) return { ok: true };
  try {
    const scaled = parseDecimalInput(raw);
    if (scaled < 0n) return { ok: false };
    return { ok: true, value: formatDecimal(scaled) };
  } catch {
    return { ok: false };
  }
}

const KIND_OK: Record<DeliveryEventInput['kind'], string> = {
  received: 'Recepción registrada.',
  discrepancy: 'Discrepancia registrada. El pedido queda en controversia hasta resolverla con el proveedor.',
  note: 'Nota agregada al seguimiento.',
};

export async function recordEventAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireBuyer();
  const orderId = text(fd, 'order_id');
  const kindRaw = text(fd, 'kind');
  const kind: DeliveryEventInput['kind'] =
    kindRaw === 'discrepancy' ? 'discrepancy' : kindRaw === 'note' ? 'note' : 'received';
  const errors: Record<string, string> = {};
  const delivered = qty(text(fd, 'quantity_delivered'));
  const accepted = qty(text(fd, 'quantity_accepted'));
  if (!delivered.ok) errors.quantity_delivered = 'Cantidad no válida.';
  if (!accepted.ok) errors.quantity_accepted = 'Cantidad no válida.';
  const note = text(fd, 'note');
  if (note.length > 1000) errors.note = 'Máximo 1000 caracteres.';
  if (kind === 'discrepancy' && !note) errors.note = 'Describe la diferencia (cantidad, calidad, estado).';
  if (kind === 'note' && !note) errors.note = 'Escribe la nota.';
  if (Object.keys(errors).length) return { status: 'error', message: 'Revisa los campos.', fieldErrors: errors };

  try {
    await recordDeliveryEvent(orderId, {
      kind,
      quantity_delivered: delivered.ok ? delivered.value : undefined,
      quantity_accepted: accepted.ok ? accepted.value : undefined,
      note: note || undefined,
    });
  } catch (e) {
    if (e instanceof RpcError && e.isAuth) redirect('/login');
    return errorState(e);
  }
  revalidatePath(`/pedidos/${orderId}`);
  return { status: 'ok', message: KIND_OK[kind] };
}

export async function cancelOrderAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireBuyer();
  const orderId = text(fd, 'order_id');
  const reason = text(fd, 'reason');
  if (!reason) return { status: 'error', message: 'Indica el motivo de la cancelación.', fieldErrors: { reason: 'Obligatorio.' } };
  if (reason.length > 500) return { status: 'error', message: 'El motivo admite hasta 500 caracteres.' };
  try {
    await cancelOrder(orderId, reason);
  } catch (e) {
    if (e instanceof RpcError && e.isAuth) redirect('/login');
    return errorState(e);
  }
  revalidatePath(`/pedidos/${orderId}`);
  revalidatePath('/pedidos');
  return { status: 'ok', message: 'Pedido cancelado. Se conserva el motivo y el historial.' };
}
