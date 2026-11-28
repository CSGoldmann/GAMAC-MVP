import type { Metadata } from 'next';
import Link from 'next/link';
import { statusLabel } from '@hortinexo/domain';
import { requireBuyer } from '@/lib/data/context';
import { listOrders } from '@/lib/data/orders';
import { load } from '@/lib/data/load';
import type { OrderStatus } from '@/lib/data/types';
import { formatDateTime, formatMoney, formatQty, isConfirmDeadlinePassed } from '@/lib/format';
import { DeadlinePassedBadge, EmptyState, LoadError, Notice, PageHeader, StatusBadge } from '@/components/ui';

export const metadata: Metadata = { title: 'Pedidos' };
export const dynamic = 'force-dynamic';

const FILTERS: Array<OrderStatus | 'all'> = ['all', 'awaiting_supplier', 'confirmed', 'delivered', 'disputed', 'completed', 'cancelled'];

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { org } = await requireBuyer();
  const sp = await searchParams;
  const estado = typeof sp.estado === 'string' && (FILTERS as string[]).includes(sp.estado) ? sp.estado : 'all';
  const res = await load(() => listOrders(org.organization_id));

  return (
    <>
      <PageHeader title="Pedidos" description="Seguimiento de los pedidos acordados con proveedores: confirmación, entrega y controversias." />
      <div className="mb-4">
        <Notice tone="info">
          «Entregado» no significa «pagado». El pago se acuerda y registra aparte entre las partes; este portal no procesa
          pagos.
        </Notice>
      </div>
      <nav aria-label="Filtrar por estado" className="mb-4">
        <ul className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <li key={f}>
              <Link
                href={f === 'all' ? '/pedidos' : `/pedidos?estado=${f}`}
                aria-current={estado === f ? 'page' : undefined}
                className={`inline-flex min-h-[44px] items-center rounded-full border px-4 font-semibold no-underline ${
                  estado === f ? 'border-leaf bg-leaf text-white' : 'border-line bg-surface text-ink hover:border-leaf'
                }`}
              >
                {f === 'all' ? 'Todos' : statusLabel('order', f)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {!res.ok ? (
        <LoadError message={res.message} />
      ) : (
        (() => {
          const items = res.data.filter((o) => estado === 'all' || o.status === estado);
          const now = Date.now();
          const overdue = items.filter((o) => isConfirmDeadlinePassed(o, now)).length;
          if (items.length === 0) {
            return (
              <EmptyState title="No hay pedidos en este estado">
                Los pedidos se crean al seleccionar una oferta en una solicitud.
              </EmptyState>
            );
          }
          return (
            <>
            {overdue ? (
              <div className="mb-4">
                <Notice tone="warn" title={overdue === 1 ? '1 pedido con plazo vencido' : `${overdue} pedidos con plazo vencido`}>
                  El proveedor no confirmó a tiempo y ya no puede hacerlo. Revisa el pedido para cancelarlo y elegir otra oferta.
                </Notice>
              </div>
            ) : null}
            <ul className="grid gap-3">
              {items.map((o) => {
                const overdueOrder = isConfirmDeadlinePassed(o, now);
                return (
                <li key={o.id} className="card flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <Link href={`/pedidos/${o.id}`} className="text-lg font-semibold text-leaf">
                      {o.product_name} — {formatQty(o.quantity, o.unit_code)}
                    </Link>
                    <p className="text-sm text-ink-2">
                      {o.supplier_trade_name ?? 'Proveedor'} · total acordado {formatMoney(o.total_clp)}
                    </p>
                    {o.status === 'awaiting_supplier' ? (
                      <p className="text-sm text-ink-2">
                        {overdueOrder ? 'Plazo de confirmación venció el' : 'Plazo de confirmación:'}{' '}
                        {formatDateTime(o.confirm_deadline)}
                      </p>
                    ) : (
                      <p className="text-sm text-ink-2">Actualizado: {formatDateTime(o.updated_at)}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <StatusBadge machine="order" status={o.status} />
                    {overdueOrder ? <DeadlinePassedBadge /> : null}
                  </div>
                </li>
                );
              })}
            </ul>
            </>
          );
        })()
      )}
    </>
  );
}
