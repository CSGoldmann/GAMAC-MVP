import type { Metadata } from 'next';
import Link from 'next/link';
import { statusLabel } from '@hortinexo/domain';
import { requireProducer } from '@/lib/session';
import { getOrder } from '@/lib/data/orders';
import { isUuid } from '@/lib/params';
import { formatDate, formatDateTime, isPast, money, qty, unitPrice } from '@/lib/format';
import { LOGISTICS_LABELS, TAX_LABELS, orderTone } from '@/lib/labels';
import { Alert, Card, Dl, EmptyState, ErrorAlert, LinkButton, PageHeader, SectionTitle, StatusBadge } from '@/components/ui';
import { OrderActions } from './order-actions';

export const metadata: Metadata = { title: 'Pedido' };

const EVENT_LABELS: Record<string, string> = {
  delivered: 'Entrega registrada',
  received: 'Recepción registrada por la empresa',
  discrepancy: 'Diferencia informada',
  note: 'Nota',
};

const RESERVATION_LABELS: Record<string, string> = {
  active: 'Stock reservado',
  consumed: 'Reserva convertida en salida de inventario',
  released: 'Reserva liberada',
};

function t(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireProducer();
  const { id } = await params;
  if (!isUuid(id)) return <EmptyState title="Pedido no encontrado." />;
  const r = await getOrder(s.sb, s.org.organization_id, id);
  if (!r.ok) return <ErrorAlert error={r.error} />;
  const o = r.data;
  if (!o || o.supplier_organization_id !== s.org.organization_id) {
    return (
      <EmptyState title="Pedido no encontrado.">
        <Link href="/pedidos">Volver a pedidos</Link>
      </EmptyState>
    );
  }
  const ts = (o.terms_snapshot ?? {}) as Record<string, unknown>;
  const deadlinePassed = o.status === 'awaiting_supplier' && isPast(o.confirm_deadline);

  return (
    <>
      <PageHeader
        title={`Pedido de ${o.product_name}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{o.buyer_trade_name ?? 'Empresa compradora'}</span>
            <StatusBadge tone={orderTone(o.status)}>{statusLabel('order', o.status)}</StatusBadge>
          </span>
        }
        actions={<LinkButton href="/pedidos" variant="secondary">Volver</LinkButton>}
      />

      {o.status === 'awaiting_supplier' ? (
        <div className="mb-4">
          <Alert tone={deadlinePassed ? 'error' : 'warning'} title={deadlinePassed ? 'El plazo de confirmación venció' : `Confirma antes de ${formatDateTime(o.confirm_deadline)}`}>
            {deadlinePassed ? 'Ya no se puede confirmar este pedido.' : 'Si no confirmas dentro del plazo, el pedido no podrá confirmarse.'}
          </Alert>
        </div>
      ) : null}
      {o.status === 'delivered' || o.status === 'completed' ? (
        <div className="mb-4">
          <Alert tone="info" title="«Entregado» no significa «cobrado»">
            {o.sale_document_id ? (
              <>
                Registra el cobro en la <Link href={`/registros/${o.sale_document_id}`} className="underline">venta generada por este pedido</Link>.
              </>
            ) : (
              'Al completar el pedido se genera la venta en tu cuaderno; allí registras el cobro.'
            )}
          </Alert>
        </div>
      ) : null}
      {o.status === 'cancelled' ? (
        <div className="mb-4">
          <Alert tone="neutral" title={`Cancelado el ${formatDateTime(o.cancelled_at)}`}>Motivo: {o.cancelled_reason ?? '—'}</Alert>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="flex flex-col gap-4 xl:col-span-2">
          <Card>
            <SectionTitle>Condiciones acordadas</SectionTitle>
            <p className="mb-3 text-sm text-ink-muted">Copia congelada de la oferta y la solicitud al momento de la selección ({formatDateTime(t(ts.captured_at))}).</p>
            <Dl
              items={[
                ['Producto', `${o.product_name}${t(ts.variety) ? ` · ${t(ts.variety)}` : ''}`],
                ['Cantidad', qty(o.quantity, o.unit_code)],
                ['Precio unitario', unitPrice(o.unit_price_clp, o.unit_code)],
                ['Total', <strong key="t">{money(o.total_clp)}</strong>],
                ['Transporte', ts.includes_transport === true ? 'Incluido en el precio' : 'No incluido'],
                ['Impuestos', TAX_LABELS[t(ts.tax_treatment) ?? ''] ?? '—'],
                ['Entrega propuesta', formatDate(t(ts.delivery_date))],
                ['Logística', LOGISTICS_LABELS[t(ts.logistics) ?? ''] ?? '—'],
                ['Destino', [t(ts.destination_comuna), t(ts.destination_region)].filter(Boolean).join(', ') || '—'],
                ['Ventana', t(ts.window_start) || t(ts.window_end) ? `${formatDate(t(ts.window_start))} – ${formatDate(t(ts.window_end))}` : '—'],
                ['Calidad ofrecida', t(ts.offer_quality) ?? '—'],
                ['Condiciones de la oferta', t(ts.offer_terms) ?? '—'],
                ['Condiciones de pago (empresa)', t(ts.payment_terms) ?? '—'],
              ]}
            />
          </Card>
          <Card>
            <SectionTitle>Historial</SectionTitle>
            <ol className="flex flex-col gap-2">
              <li>Creado: {formatDateTime(o.created_at)}</li>
              {o.confirmed_at ? <li>Confirmado: {formatDateTime(o.confirmed_at)}</li> : null}
              {o.delivered_at ? <li>Entregado: {formatDateTime(o.delivered_at)}</li> : null}
              {o.completed_at ? <li>Completado: {formatDateTime(o.completed_at)}</li> : null}
              {o.cancelled_at ? <li>Cancelado: {formatDateTime(o.cancelled_at)}</li> : null}
              {o.delivery_events.map((e) => (
                <li key={e.id} className="rounded-lg border border-line px-3 py-2">
                  <strong>{EVENT_LABELS[e.kind] ?? e.kind}</strong> · {e.actor_side === 'supplier' ? 'tu organización' : 'la empresa'} · {formatDateTime(e.created_at)}
                  {e.quantity_delivered ? <span className="block text-sm">Entregado: {qty(e.quantity_delivered, o.unit_code)}</span> : null}
                  {e.quantity_accepted ? <span className="block text-sm">Aceptado: {qty(e.quantity_accepted, o.unit_code)}</span> : null}
                  {e.note ? <span className="block text-sm text-ink-muted">{e.note}</span> : null}
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="flex flex-col gap-4">
          <Card>
            <SectionTitle>Estado</SectionTitle>
            <Dl
              items={[
                ['Estado', statusLabel('order', o.status)],
                ...(s.org.inventory_enabled
                  ? ([['Inventario', o.reservation_status ? RESERVATION_LABELS[o.reservation_status] ?? o.reservation_status : 'Sin reserva']] as Array<[string, string]>)
                  : ([['Inventario', 'No habilitado: solo compromiso comercial']] as Array<[string, string]>)),
                ['Venta generada', o.sale_document_id ? <Link key="v" href={`/registros/${o.sale_document_id}`} className="underline">Ver venta</Link> : 'Aún no'],
              ]}
            />
          </Card>
          {s.canWrite ? <OrderActions order={o} inventoryEnabled={s.org.inventory_enabled} /> : <Alert tone="info" title="Tu rol es de solo lectura." />}
        </div>
      </div>
    </>
  );
}
