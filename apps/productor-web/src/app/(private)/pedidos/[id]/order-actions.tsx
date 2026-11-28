'use client';
/**
 * Acciones del proveedor sobre un pedido (RF12), habilitadas según ORDER_TRANSITIONS del dominio:
 *   confirm_order(p_order_id)                        awaiting_supplier → confirmed (reserva si hay inventario)
 *   record_delivery_event(p_order_id, p)             delivered (confirmed|delivered) / discrepancy / note
 *   complete_order(p_order_id)                       delivered|disputed → completed (genera UNA venta)
 *   cancel_order(p_order_id, p_reason)               awaiting_supplier|confirmed|disputed → cancelled
 */
import { useId, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { canTransition, type OrderStatus } from '@hortinexo/domain';
import { Field, SelectInput, TextArea, TextInput } from '@/components/form';
import { RpcError, useRpcAction } from '@/components/feedback';
import { Alert, Button, Card, SectionTitle } from '@/components/ui';
import { getBrowserClient } from '@/lib/supabase/browser';
import { cancelOrder, completeOrder, confirmOrder, recordDeliveryEvent, type OrderJson } from '@/lib/data/orders';
import { parseQuantityInput } from '@/lib/numbers';

const EXPLAIN: Record<string, string> = {
  CONFIRMATION_EXPIRED: 'El plazo de confirmación venció: el pedido ya no se puede confirmar. La empresa puede elegir otra oferta.',
  REQUEST_EXPIRED: 'La solicitud de la empresa venció antes de la confirmación.',
  REQUEST_QUANTITY_EXCEEDED: 'La solicitud ya no tiene saldo suficiente para este pedido.',
  INSUFFICIENT_STOCK: 'No tienes disponible suficiente en inventario (existencia menos reservas) para este producto y unidad.',
  INVENTORY_DISCREPANCY: 'Tu inventario de este producto tiene una discrepancia (saldo negativo). Regulariza en «Cosechas e inventario» antes de confirmar.',
  INVALID_STATE: 'El pedido cambió de estado. Recarga la página para ver su estado actual.',
  FORBIDDEN: 'Tu rol no permite esta acción.',
};

export function OrderActions({ order, inventoryEnabled }: { order: OrderJson; inventoryEnabled: boolean }) {
  const uid = useId();
  const status = order.status as OrderStatus;
  const confirm = useRpcAction<OrderJson>();
  const event = useRpcAction<{ event_id: string; order: OrderJson }>();
  const complete = useRpcAction<{ order: OrderJson; document_id: string; duplicate: boolean }>();
  const cancel = useRpcAction<OrderJson>();
  const busy = confirm.sending || event.sending || complete.sending || cancel.sending;

  const [evKind, setEvKind] = useState<'delivered' | 'discrepancy' | 'note'>(canTransition('order', status, 'delivered') ? 'delivered' : 'note');
  const [delivered, setDelivered] = useState('');
  const [evNote, setEvNote] = useState('');
  const [evSubmitted, setEvSubmitted] = useState(false);
  const [reason, setReason] = useState('');
  const [cancelSubmitted, setCancelSubmitted] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const canConfirm = status === 'awaiting_supplier';
  const canDeliver = canTransition('order', status, 'delivered') || status === 'delivered';
  const canDispute = status === 'confirmed' || status === 'delivered';
  const canComplete = canTransition('order', status, 'completed');
  const canCancel = canTransition('order', status, 'cancelled');
  const canEvent = status !== 'cancelled';

  const dq = delivered.trim() ? parseQuantityInput(delivered, order.unit_code) : null;
  const evErrors = {
    qty: dq && !dq.ok ? dq.message : undefined,
    note: (evKind === 'note' || evKind === 'discrepancy') && !evNote.trim() ? 'Describe lo ocurrido.' : undefined,
  };

  async function onEvent(e: FormEvent) {
    e.preventDefault();
    setEvSubmitted(true);
    if (evErrors.qty || evErrors.note) return;
    const r = await event.run(() =>
      recordDeliveryEvent(getBrowserClient(), order.id, {
        kind: evKind,
        quantity_delivered: dq && dq.ok ? dq.value : null,
        note: evNote.trim() || null,
      }),
    );
    if (r?.ok) {
      setDelivered('');
      setEvNote('');
      setEvSubmitted(false);
    }
  }

  async function onCancel(e: FormEvent) {
    e.preventDefault();
    setCancelSubmitted(true);
    if (!reason.trim()) return;
    await cancel.run(() => cancelOrder(getBrowserClient(), order.id, reason.trim()));
  }

  const saleId = complete.data?.document_id;

  return (
    <div className="flex flex-col gap-4">
      {canConfirm ? (
        <Card>
          <SectionTitle>Confirmar pedido</SectionTitle>
          <p className="mb-3 text-ink-muted">
            {inventoryEnabled
              ? 'Al confirmar se reserva la cantidad en tu inventario (si tienes disponible suficiente).'
              : 'Tu organización no usa inventario: confirmar solo registra el compromiso comercial (no se reserva stock).'}
          </p>
          <RpcError error={confirm.error} title="No se confirmó el pedido" explain={EXPLAIN} />
          {confirm.data ? (
            <Alert tone="success" title="Pedido confirmado." live>
              {confirm.data.stock_reserved ? 'Se reservó la cantidad en tu inventario.' : inventoryEnabled ? '' : 'Se registró el compromiso comercial.'}
            </Alert>
          ) : null}
          <div className="mt-3">
            <Button onClick={() => confirm.run(() => confirmOrder(getBrowserClient(), order.id))} disabled={busy}>
              {confirm.sending ? 'Confirmando…' : 'Confirmar pedido'}
            </Button>
          </div>
        </Card>
      ) : null}

      {canEvent && (canDeliver || canDispute || status === 'completed' || status === 'disputed' || status === 'awaiting_supplier') ? (
        <Card>
          <SectionTitle>Registrar entrega o novedad</SectionTitle>
          <form onSubmit={onEvent} noValidate className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <Field id={`${uid}-k`} label="Tipo">
                <SelectInput id={`${uid}-k`} value={evKind} onChange={(e) => setEvKind(e.target.value as typeof evKind)}>
                  {canDeliver ? <option value="delivered">Entregué el pedido</option> : null}
                  {canDispute ? <option value="discrepancy">Hubo una diferencia (abre controversia)</option> : null}
                  <option value="note">Nota</option>
                </SelectInput>
              </Field>
              {evKind === 'delivered' ? (
                <Field id={`${uid}-q`} label="Cantidad entregada (opcional)" hint={`En ${order.unit_code}.`} error={evSubmitted ? evErrors.qty : undefined}>
                  <TextInput id={`${uid}-q`} inputMode="decimal" value={delivered} onChange={(e) => setDelivered(e.target.value)} hint error={evSubmitted ? evErrors.qty : undefined} />
                </Field>
              ) : null}
              <Field id={`${uid}-n`} label={evKind === 'delivered' ? 'Nota (opcional)' : 'Descripción'} required={evKind !== 'delivered'} error={evSubmitted ? evErrors.note : undefined} className={evKind === 'delivered' ? '' : 'md:col-span-2'}>
                <TextInput id={`${uid}-n`} value={evNote} maxLength={1000} onChange={(e) => setEvNote(e.target.value)} error={evSubmitted ? evErrors.note : undefined} />
              </Field>
            </div>
            {evKind === 'delivered' ? (
              <p className="text-sm text-ink-muted">
                Entregado no significa cobrado.{inventoryEnabled ? ' La reserva se convierte en salida de inventario.' : ''}
              </p>
            ) : null}
            <RpcError error={event.error} title="No se registró" explain={EXPLAIN} />
            {event.data ? <Alert tone="success" title="Registrado." live /> : null}
            <div>
              <Button type="submit" disabled={busy}>
                {event.sending ? 'Enviando…' : 'Registrar'}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {canComplete || saleId ? (
        <Card>
          <SectionTitle>Completar pedido</SectionTitle>
          <p className="mb-3 text-ink-muted">
            Completar genera <strong>una sola venta</strong> en tu cuaderno con los datos del pedido (si reintentas, se devuelve la misma).
            Luego registra el cobro sobre esa venta cuando recibas el dinero.
          </p>
          <RpcError error={complete.error} title="No se completó el pedido" explain={EXPLAIN} />
          {saleId ? (
            <Alert tone="success" title={complete.data?.duplicate ? 'El pedido ya estaba completado.' : 'Pedido completado: se generó la venta.'} live>
              <Link href={`/registros/${saleId}`} className="font-semibold underline">
                Ver la venta generada y registrar el cobro
              </Link>
            </Alert>
          ) : (
            <Button onClick={() => complete.run(() => completeOrder(getBrowserClient(), order.id))} disabled={busy}>
              {complete.sending ? 'Completando…' : 'Completar y generar venta'}
            </Button>
          )}
        </Card>
      ) : status === 'confirmed' ? (
        <p className="text-sm text-ink-muted">Para completar el pedido, primero registra la entrega.</p>
      ) : null}

      {canCancel ? (
        <Card>
          <SectionTitle>Cancelar pedido</SectionTitle>
          {!cancelOpen ? (
            <Button variant="danger" onClick={() => setCancelOpen(true)}>
              Cancelar pedido…
            </Button>
          ) : (
            <form onSubmit={onCancel} noValidate className="flex flex-col gap-3">
              <p className="text-ink-muted">
                Se conserva el motivo y el historial de entregas, se liberan las reservas y, si no hubo entrega física, la cantidad vuelve a la
                solicitud de la empresa.
              </p>
              <Field id={`${uid}-r`} label="Motivo" required error={cancelSubmitted && !reason.trim() ? 'Indica el motivo.' : undefined}>
                <TextArea id={`${uid}-r`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} error={cancelSubmitted && !reason.trim() ? 'Indica el motivo.' : undefined} />
              </Field>
              <RpcError error={cancel.error} title="No se canceló" explain={EXPLAIN} />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="danger" disabled={busy}>
                  {cancel.sending ? 'Cancelando…' : 'Confirmar cancelación'}
                </Button>
                <Button variant="ghost" onClick={() => setCancelOpen(false)} disabled={busy}>
                  Volver
                </Button>
              </div>
            </form>
          )}
        </Card>
      ) : null}
    </div>
  );
}
