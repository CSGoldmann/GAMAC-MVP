import type { Metadata } from 'next';
import Link from 'next/link';
import { statusLabel } from '@hortinexo/domain';
import { requireBuyer } from '@/lib/data/context';
import { getBuyerDashboard } from '@/lib/data/account';
import { load } from '@/lib/data/load';
import type { RequestStatus } from '@/lib/data/types';
import { formatDateTime, formatQty, LOGISTICS_LABELS } from '@/lib/format';
import { EmptyState, LoadError, PageHeader, StatusBadge } from '@/components/ui';

export const metadata: Metadata = { title: 'Solicitudes' };
export const dynamic = 'force-dynamic';

const FILTERS: Array<RequestStatus | 'all'> = ['all', 'published', 'draft', 'closed', 'expired', 'cancelled'];

export default async function RequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { org } = await requireBuyer();
  const sp = await searchParams;
  const estado = typeof sp.estado === 'string' && (FILTERS as string[]).includes(sp.estado) ? sp.estado : 'all';
  const res = await load(() => getBuyerDashboard(org.organization_id));

  return (
    <>
      <PageHeader
        title="Solicitudes de compra"
        description="Solicitudes abiertas y cotizaciones dirigidas de tu organización, con sus respuestas."
        actions={
          <>
            <Link href="/solicitudes/nueva" className="btn btn-primary">
              Nueva solicitud abierta
            </Link>
            <Link href="/proveedores" className="btn btn-secondary">
              Cotizar a un proveedor
            </Link>
          </>
        }
      />
      <nav aria-label="Filtrar por estado" className="mb-4">
        <ul className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <li key={f}>
              <Link
                href={f === 'all' ? '/solicitudes' : `/solicitudes?estado=${f}`}
                aria-current={estado === f ? 'page' : undefined}
                className={`inline-flex min-h-[44px] items-center rounded-full border px-4 font-semibold no-underline ${
                  estado === f ? 'border-leaf bg-leaf text-white' : 'border-line bg-surface text-ink hover:border-leaf'
                }`}
              >
                {f === 'all' ? 'Todas' : statusLabel('request', f)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {!res.ok ? (
        <LoadError message={res.message} />
      ) : (
        (() => {
          const items = res.data.requests.filter((r) => estado === 'all' || r.status === estado);
          if (items.length === 0) return <EmptyState title="No hay solicitudes en este estado" />;
          return (
            <ul className="grid gap-3">
              {items.map((r) => (
                <li key={r.id} className="card flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <Link href={`/solicitudes/${r.id}`} className="text-lg font-semibold text-leaf">
                      {r.product_name}
                      {r.variety ? ` · ${r.variety}` : ''} — {formatQty(r.quantity, r.unit_code)}
                    </Link>
                    <p className="text-sm text-ink-2">
                      {r.audience === 'direct' ? `Cotización dirigida a ${r.target_supplier_trade_name ?? 'un proveedor'}` : 'Solicitud abierta'} ·{' '}
                      {LOGISTICS_LABELS[r.logistics] ?? r.logistics}
                    </p>
                    <p className="text-sm text-ink-2">Recibe ofertas hasta {formatDateTime(r.expires_at)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <StatusBadge machine="request" status={r.status} />
                    <span className="font-semibold">
                      {r.offers_count ?? 0} {r.offers_count === 1 ? 'oferta' : 'ofertas'}
                    </span>
                    {r.orders_count ? (
                      <span className="font-semibold">
                        {r.orders_count} {r.orders_count === 1 ? 'pedido' : 'pedidos'}
                      </span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          );
        })()
      )}
    </>
  );
}
