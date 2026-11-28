import type { Metadata } from 'next';
import Link from 'next/link';
import { statusLabel } from '@hortinexo/domain';
import { requireBuyer } from '@/lib/data/context';
import { getBuyerDashboard } from '@/lib/data/account';
import { load } from '@/lib/data/load';
import type { OrderStatus, RequestStatus } from '@/lib/data/types';
import { formatDateTime, formatMoney, formatQty, isConfirmDeadlinePassed } from '@/lib/format';
import { DeadlinePassedBadge, EmptyState, LoadError, Notice, PageHeader, StatusBadge } from '@/components/ui';
import { IconAlert, IconSearch } from '@/components/icons';

export const metadata: Metadata = { title: 'Inicio de compras' };
export const dynamic = 'force-dynamic';

const REQUEST_ORDER: RequestStatus[] = ['published', 'draft', 'closed', 'expired', 'cancelled'];
const ORDER_ORDER: OrderStatus[] = ['awaiting_supplier', 'confirmed', 'delivered', 'disputed', 'completed', 'cancelled'];

function Stat({
  label,
  value,
  href,
  hint,
  alert = false,
}: {
  label: string;
  value: number;
  href: string;
  hint?: string;
  alert?: boolean;
}) {
  return (
    <Link href={href} className="card block text-ink no-underline hover:border-leaf">
      <p className="text-sm font-semibold text-ink-2">{label}</p>
      <p className="mt-1 text-3xl font-bold">{value}</p>
      {hint ? (
        <p className={`mt-1 flex items-start gap-1 text-sm ${alert ? 'font-semibold text-err' : 'text-ink-2'}`}>
          {alert ? <IconAlert size={16} className="mt-0.5 shrink-0" /> : null}
          {hint}
        </p>
      ) : null}
    </Link>
  );
}

export default async function DashboardPage() {
  const { org } = await requireBuyer();
  const res = await load(() => getBuyerDashboard(org.organization_id));
  const now = Date.now();
  // buyer_dashboard cuenta en el servidor los pedidos con plazo de confirmación vencido.
  const overdueCount = res.ok ? (res.data.awaiting_supplier_overdue_count ?? null) : null;

  return (
    <>
      <PageHeader
        title="Inicio de compras"
        description={`Resumen de ${org.name}: solicitudes, respuestas de proveedores y pedidos.`}
        actions={
          <>
            <Link href="/proveedores" className="btn btn-primary">
              <IconSearch /> Buscar proveedores
            </Link>
            <Link href="/solicitudes/nueva" className="btn btn-secondary">
              Nueva solicitud abierta
            </Link>
          </>
        }
      />
      {!res.ok ? (
        <LoadError message={res.message} />
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="resumen">
            <h2 id="resumen" className="sr-only">
              Resumen
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Solicitudes vigentes" value={res.data.open_requests_count} href="/solicitudes?estado=published" />
              <Stat
                label="Respuestas por revisar"
                value={res.data.offers_received_count}
                href="/solicitudes?estado=published"
                hint="Ofertas vigentes, sin seleccionar, de solicitudes vigentes"
              />
              <Stat
                label="Pedidos esperando al proveedor"
                value={res.data.orders_by_status.awaiting_supplier ?? 0}
                href="/pedidos?estado=awaiting_supplier"
                hint={
                  overdueCount
                    ? `${overdueCount} con plazo de confirmación vencido`
                    : overdueCount === 0
                      ? 'Todos dentro del plazo de confirmación'
                      : undefined
                }
                alert={!!overdueCount}
              />
              <Stat label="Proveedores favoritos" value={res.data.favorites_count} href="/favoritos" />
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section aria-labelledby="sol-estado" className="card">
              <h2 id="sol-estado" className="text-lg font-bold">
                Solicitudes por estado
              </h2>
              {res.data.requests.length === 0 ? (
                <p className="mt-2 text-ink-2">Aún no has creado solicitudes.</p>
              ) : (
                <ul className="mt-3 divide-y divide-line">
                  {REQUEST_ORDER.map((s) => {
                    const n = res.data.requests.filter((r) => r.status === s).length;
                    if (!n) return null;
                    return (
                      <li key={s} className="flex items-center justify-between py-2">
                        <Link href={`/solicitudes?estado=${s}`} className="font-semibold text-leaf">
                          {statusLabel('request', s)}
                        </Link>
                        <span className="font-bold">{n}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            <section aria-labelledby="ped-estado" className="card">
              <h2 id="ped-estado" className="text-lg font-bold">
                Pedidos por estado
              </h2>
              {Object.keys(res.data.orders_by_status).length === 0 ? (
                <p className="mt-2 text-ink-2">Aún no tienes pedidos.</p>
              ) : (
                <ul className="mt-3 divide-y divide-line">
                  {ORDER_ORDER.map((s) => {
                    const n = res.data.orders_by_status[s];
                    if (!n) return null;
                    return (
                      <li key={s} className="flex items-center justify-between py-2">
                        <Link href={`/pedidos?estado=${s}`} className="font-semibold text-leaf">
                          {statusLabel('order', s)}
                        </Link>
                        <span className="font-bold">{n}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-3 text-sm text-ink-2">«Entregado» no significa «pagado»: el pago se acuerda aparte.</p>
            </section>
          </div>

          <section aria-labelledby="recientes-sol">
            <h2 id="recientes-sol" className="mb-3 text-xl font-bold">
              Solicitudes recientes
            </h2>
            {res.data.requests.length === 0 ? (
              <EmptyState title="Sin solicitudes">
                Busca un proveedor y solicita una cotización dirigida, o publica una solicitud abierta.
              </EmptyState>
            ) : (
              <ul className="grid gap-3">
                {res.data.requests.slice(0, 5).map((r) => (
                  <li key={r.id} className="card flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <Link href={`/solicitudes/${r.id}`} className="text-lg font-semibold text-leaf">
                        {r.product_name}
                        {r.variety ? ` · ${r.variety}` : ''} — {formatQty(r.quantity, r.unit_code)}
                      </Link>
                      <p className="text-sm text-ink-2">
                        {r.audience === 'direct' ? `Dirigida a ${r.target_supplier_trade_name ?? 'un proveedor'}` : 'Abierta'} · vence{' '}
                        {formatDateTime(r.expires_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge machine="request" status={r.status} />
                      <span className="text-sm font-semibold">
                        {r.offers_count ?? 0} {r.offers_count === 1 ? 'oferta' : 'ofertas'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="recientes-ped">
            <h2 id="recientes-ped" className="mb-3 text-xl font-bold">
              Pedidos recientes
            </h2>
            {res.data.recent_orders.length === 0 ? (
              <Notice tone="info">Cuando selecciones una oferta, el pedido aparecerá aquí para su seguimiento.</Notice>
            ) : (
              <ul className="grid gap-3">
                {res.data.recent_orders.slice(0, 5).map((o) => (
                  <li key={o.id} className="card flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <Link href={`/pedidos/${o.id}`} className="text-lg font-semibold text-leaf">
                        {o.product_name} — {formatQty(o.quantity, o.unit_code)}
                      </Link>
                      <p className="text-sm text-ink-2">
                        {o.supplier_trade_name ?? 'Proveedor'} · total acordado {formatMoney(o.total_clp)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge machine="order" status={o.status} />
                      {isConfirmDeadlinePassed(o, now) ? <DeadlinePassedBadge /> : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}
