import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canTransition, unitLabel } from '@hortinexo/domain';
import { requireBuyer } from '@/lib/data/context';
import { getOrder } from '@/lib/data/orders';
import { load } from '@/lib/data/load';
import type { DeliveryEvent, Order } from '@/lib/data/types';
import {
  LOGISTICS_LABELS,
  TAX_LABELS,
  formatDate,
  formatDateTime,
  formatMoney,
  formatQty,
  formatUnitPrice,
  isConfirmDeadlinePassed,
} from '@/lib/format';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { DefList, LoadError, Notice, PageHeader, StatusBadge } from '@/components/ui';
import { cancelOrderAction, recordEventAction } from '../actions';

export const metadata: Metadata = { title: 'Pedido' };
export const dynamic = 'force-dynamic';

const EVENT_LABELS: Record<DeliveryEvent['kind'], string> = {
  delivered: 'Entrega declarada',
  received: 'Recepción registrada',
  discrepancy: 'Discrepancia',
  note: 'Nota',
};

const RECEIVABLE = new Set(['confirmed', 'delivered', 'disputed', 'completed']);

function Timeline({ order }: { order: Order }) {
  const events = order.delivery_events;
  if (!events.length) return <p className="text-ink-2">Sin eventos de entrega registrados.</p>;
  return (
    <ol className="space-y-3">
      {events.map((e) => (
        <li key={e.id} className="rounded-lg border border-line p-3">
          <p className="font-semibold">
            {EVENT_LABELS[e.kind] ?? e.kind} · {e.actor_side === 'supplier' ? (order.supplier_trade_name ?? 'Proveedor') : 'Tu empresa'}
          </p>
          <p className="text-sm text-ink-2">{formatDateTime(e.created_at)}</p>
          {e.quantity_delivered ? <p>Cantidad entregada: {formatQty(e.quantity_delivered, order.unit_code)}</p> : null}
          {e.quantity_accepted ? <p>Cantidad aceptada: {formatQty(e.quantity_accepted, order.unit_code)}</p> : null}
          {e.note ? <p className="mt-1 whitespace-pre-line">{e.note}</p> : null}
        </li>
      ))}
    </ol>
  );
}

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { org } = await requireBuyer();
  const { id } = await params;
  const sp = await searchParams;
  const res = await load(() => getOrder(org.organization_id, id));
  if (!res.ok) return <LoadError message={res.message} />;
  const o = res.data;
  if (!o) notFound();

  const t = o.terms_snapshot ?? {};
  const deadlinePassed = isConfirmDeadlinePassed(o);
  const canReceive = RECEIVABLE.has(o.status);
  const canCancel = canTransition('order', o.status, 'cancelled');
  const disputeChangesState = canTransition('order', o.status, 'disputed');
  const unit = unitLabel(o.unit_code, '2');

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/pedidos" className="text-leaf">
          ← Todos los pedidos
        </Link>
      </p>
      <PageHeader
        title={`${o.product_name} — ${formatQty(o.quantity, o.unit_code)}`}
        description={`Pedido con ${o.supplier_trade_name ?? 'el proveedor'} · creado ${formatDateTime(o.created_at)}`}
        actions={<StatusBadge machine="order" status={o.status} />}
      />

      <div className="space-y-6">
        {sp.nuevo === '1' ? (
          <Notice tone="ok" role="status" title="Oferta seleccionada">
            Se creó el pedido. Ahora el proveedor debe confirmarlo dentro del plazo.
          </Notice>
        ) : null}
        {o.status === 'awaiting_supplier' ? (
          deadlinePassed ? (
            <Notice tone="warn" title="Plazo de confirmación vencido">
              El proveedor no confirmó antes de {formatDateTime(o.confirm_deadline)} y ya no puede hacerlo. Puedes cancelar
              el pedido y elegir otra oferta.
            </Notice>
          ) : (
            <Notice tone="warn" title="Esperando confirmación del proveedor">
              El proveedor tiene hasta el {formatDateTime(o.confirm_deadline)} para confirmar disponibilidad y condiciones.
              Mientras tanto el pedido no es un compromiso firme.
            </Notice>
          )
        ) : null}
        <Notice tone="info">«Entregado» no significa «pagado»: el pago se acuerda y registra aparte entre las partes.</Notice>

        <section aria-labelledby="condiciones" className="card space-y-4">
          <h2 id="condiciones" className="text-xl font-bold">
            Condiciones acordadas
          </h2>
          <p className="text-sm text-ink-2">Copia congelada al seleccionar la oferta{t.captured_at ? ` (${formatDateTime(t.captured_at)})` : ''}.</p>
          <DefList
            items={[
              ['Producto', `${o.product_name}${t.variety ? ` · ${t.variety}` : ''}`],
              ['Cantidad', formatQty(o.quantity, o.unit_code)],
              ['Precio unitario', formatUnitPrice(o.unit_price_clp, o.unit_code)],
              ['Total acordado', formatMoney(o.total_clp)],
              ['Impuestos', t.tax_treatment ? (TAX_LABELS[t.tax_treatment] ?? t.tax_treatment) : '—'],
              ['Transporte', t.includes_transport === undefined ? '—' : t.includes_transport ? 'Incluido' : 'No incluido'],
              ['Fecha de entrega ofrecida', formatDate(t.delivery_date ?? null)],
              ['Calidad ofrecida', t.offer_quality || '—'],
              ['Calidad solicitada', t.request_quality || '—'],
              ['Logística', t.logistics ? (LOGISTICS_LABELS[t.logistics] ?? t.logistics) : '—'],
              ['Destino', [t.destination_comuna, t.destination_region].filter(Boolean).join(', ') || '—'],
              ['Condiciones de pago', t.payment_terms || '—'],
              ['Condiciones del proveedor', t.offer_terms || '—'],
              ['Plazo de confirmación', formatDateTime(o.confirm_deadline)],
              ['Confirmado', formatDateTime(o.confirmed_at)],
              ['Entregado', formatDateTime(o.delivered_at)],
              ['Completado', formatDateTime(o.completed_at)],
              ...(o.status === 'cancelled'
                ? ([
                    ['Cancelado', formatDateTime(o.cancelled_at)],
                    ['Motivo de cancelación', o.cancelled_reason || '—'],
                  ] as Array<[string, string]>)
                : []),
            ]}
          />
          <p className="text-sm">
            <Link href={`/solicitudes/${o.request_id}`} className="text-leaf">
              Ver la solicitud de origen
            </Link>
          </p>
        </section>

        <section aria-labelledby="entrega" className="card space-y-4">
          <h2 id="entrega" className="text-xl font-bold">
            Seguimiento de la entrega
          </h2>
          <Timeline order={o} />
        </section>

        {canReceive ? (
          <section aria-labelledby="registrar" className="card space-y-4">
            <h2 id="registrar" className="text-xl font-bold">
              Registrar recepción o discrepancia
            </h2>
            <ActionForm
              action={recordEventAction}
              fieldLabels={{ quantity_delivered: 'Cantidad recibida', quantity_accepted: 'Cantidad aceptada', note: 'Detalle' }}
              submit={<SubmitButton pendingText="Registrando…">Registrar</SubmitButton>}
            >
              <input type="hidden" name="order_id" value={o.id} />
              <fieldset>
                <legend className="field-label">Qué quieres registrar</legend>
                <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
                  <label className="flex min-h-[44px] items-center gap-3">
                    <input type="radio" name="kind" value="received" defaultChecked className="h-5 w-5 accent-leaf" />
                    Recibido conforme
                  </label>
                  <label className="flex min-h-[44px] items-center gap-3">
                    <input type="radio" name="kind" value="discrepancy" className="h-5 w-5 accent-leaf" />
                    Discrepancia (faltante, calidad, daño)
                  </label>
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="quantity_delivered" className="field-label">
                    Cantidad recibida ({unit})
                  </label>
                  <input id="quantity_delivered" name="quantity_delivered" inputMode="decimal" className="input" />
                </div>
                <div>
                  <label htmlFor="quantity_accepted" className="field-label">
                    Cantidad aceptada ({unit})
                  </label>
                  <input id="quantity_accepted" name="quantity_accepted" inputMode="decimal" className="input" />
                </div>
              </div>
              <div>
                <label htmlFor="note" className="field-label">
                  Detalle
                </label>
                <span id="note-hint" className="field-hint">
                  Obligatorio para una discrepancia.
                </span>
                <textarea id="note" name="note" rows={3} maxLength={1000} className="input" aria-describedby="note-hint" />
              </div>
              {disputeChangesState ? (
                <p className="text-sm text-ink-2">Una discrepancia deja el pedido «En controversia» hasta que las partes lo resuelvan.</p>
              ) : null}
            </ActionForm>
          </section>
        ) : null}

        {canCancel ? (
          <section aria-labelledby="cancelar" className="card space-y-3">
            <h2 id="cancelar" className="text-xl font-bold">
              Cancelar pedido
            </h2>
            <details className="rounded-lg border border-line p-3">
              <summary className="inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-err">Quiero cancelar este pedido</summary>
              <ActionForm
                action={cancelOrderAction}
                className="mt-3 space-y-3"
                fieldLabels={{ reason: 'Motivo' }}
                submit={
                  <SubmitButton variant="danger" pendingText="Cancelando…">
                    Confirmar cancelación
                  </SubmitButton>
                }
              >
                <input type="hidden" name="order_id" value={o.id} />
                <p>Se conservan el motivo, el autor y el historial de entrega. La acción no se puede deshacer.</p>
                <div>
                  <label htmlFor="reason" className="field-label">
                    Motivo <span aria-hidden="true">*</span>
                  </label>
                  <textarea id="reason" name="reason" rows={2} maxLength={500} required className="input" />
                </div>
              </ActionForm>
            </details>
          </section>
        ) : null}
      </div>
    </>
  );
}
