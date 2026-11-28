import type { Metadata } from 'next';
import Link from 'next/link';
import { statusLabel } from '@hortinexo/domain';
import { requireProducer } from '@/lib/session';
import { listOrders } from '@/lib/data/orders';
import { formatDateTime, isPast, money, qty } from '@/lib/format';
import { orderTone } from '@/lib/labels';
import { Alert, DataTable, EmptyState, ErrorAlert, PageHeader, StatusBadge, td, th } from '@/components/ui';

export const metadata: Metadata = { title: 'Pedidos' };

export default async function OrdersPage() {
  const s = await requireProducer();
  const r = await listOrders(s.sb, s.org.organization_id);
  const orders = r.ok ? r.data.filter((o) => o.supplier_organization_id === s.org.organization_id) : [];
  const awaiting = orders.filter((o) => o.status === 'awaiting_supplier' && !isPast(o.confirm_deadline));

  return (
    <>
      <PageHeader title="Pedidos" description="Pedidos creados cuando una empresa selecciona tu oferta. «Entregado» no significa «cobrado»: el cobro se registra en el cuaderno." />
      {awaiting.length > 0 ? (
        <div className="mb-4">
          <Alert tone="warning" title={`${awaiting.length} pedido(s) esperan tu confirmación`}>
            Si no confirmas antes del plazo, el pedido ya no podrá confirmarse.
          </Alert>
        </div>
      ) : null}
      {!r.ok ? (
        <ErrorAlert error={r.error} />
      ) : orders.length === 0 ? (
        <EmptyState title="Aún no tienes pedidos.">
          Aparecen aquí cuando una empresa selecciona una de tus <Link href="/oportunidades">ofertas</Link>.
        </EmptyState>
      ) : (
        <DataTable caption="Pedidos recibidos">
          <thead>
            <tr>
              <th scope="col" className={th}>Creado</th>
              <th scope="col" className={th}>Empresa</th>
              <th scope="col" className={th}>Producto</th>
              <th scope="col" className={`${th} text-right`}>Cantidad</th>
              <th scope="col" className={`${th} text-right`}>Total</th>
              <th scope="col" className={th}>Estado</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td className={td}>
                  <Link href={`/pedidos/${o.id}`} className="font-semibold underline">
                    {formatDateTime(o.created_at)}
                  </Link>
                </td>
                <td className={td}>{o.buyer_trade_name ?? '—'}</td>
                <td className={td}>{o.product_name}</td>
                <td className={`${td} text-right tabular-nums`}>{qty(o.quantity, o.unit_code)}</td>
                <td className={`${td} text-right tabular-nums`}>{money(o.total_clp)}</td>
                <td className={td}>
                  <span className="flex flex-col gap-1">
                    <StatusBadge tone={orderTone(o.status)}>{statusLabel('order', o.status)}</StatusBadge>
                    {o.status === 'awaiting_supplier' ? (
                      <span className={`text-sm ${isPast(o.confirm_deadline) ? 'font-semibold text-error' : 'text-ink-muted'}`}>
                        {isPast(o.confirm_deadline) ? 'Plazo vencido' : `Confirmar antes de ${formatDateTime(o.confirm_deadline)}`}
                      </span>
                    ) : null}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </>
  );
}
