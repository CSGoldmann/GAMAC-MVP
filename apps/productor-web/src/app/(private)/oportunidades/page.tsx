import type { Metadata } from 'next';
import Link from 'next/link';
import { lineTotalClp, statusLabel } from '@hortinexo/domain';
import { requireProducer } from '@/lib/session';
import { effectiveOfferStatus, listMyOffers, listRequestsForSupplier, type RequestJson } from '@/lib/data/opportunities';
import { dec, formatDate, formatDateTime, money, qty, unitPrice } from '@/lib/format';
import { LOGISTICS_LABELS, offerTone } from '@/lib/labels';
import { Alert, DataTable, EmptyState, ErrorAlert, PageHeader, SectionTitle, StatusBadge, td, th } from '@/components/ui';

export const metadata: Metadata = { title: 'Oportunidades' };

function RequestCard({ r }: { r: RequestJson }) {
  const offer = r.my_offer ?? null;
  return (
    <li className="rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold">
            <Link href={`/oportunidades/${r.id}`} className="underline">
              {r.product_name}
              {r.variety ? ` · ${r.variety}` : ''}
            </Link>
          </h3>
          <p className="text-ink-muted">{r.buyer_trade_name ?? 'Empresa compradora'}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          {r.is_direct_to_me ? (
            <StatusBadge tone="warning" icon="info">
              Dirigida a tu organización
            </StatusBadge>
          ) : (
            <StatusBadge tone="neutral">Abierta</StatusBadge>
          )}
          {offer ? <StatusBadge tone={offerTone(offer.status)}>Tu oferta: {statusLabel('offer', offer.status)}</StatusBadge> : null}
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="inline text-ink-muted">Pendiente: </dt>
          <dd className="inline font-semibold">
            {qty(r.remaining_quantity, r.unit_code)} de {qty(r.quantity, r.unit_code)}
          </dd>
        </div>
        <div>
          <dt className="inline text-ink-muted">Destino: </dt>
          <dd className="inline">{[r.destination_comuna, r.destination_region].filter(Boolean).join(', ') || '—'}</dd>
        </div>
        <div>
          <dt className="inline text-ink-muted">Entrega: </dt>
          <dd className="inline">
            {r.window_start || r.window_end ? `${formatDate(r.window_start)} – ${formatDate(r.window_end)}` : 'Sin ventana indicada'} · {LOGISTICS_LABELS[r.logistics] ?? r.logistics}
          </dd>
        </div>
        <div>
          <dt className="inline text-ink-muted">Vence: </dt>
          <dd className="inline font-semibold">{formatDateTime(r.expires_at)}</dd>
        </div>
      </dl>
    </li>
  );
}

export default async function OpportunitiesPage() {
  const s = await requireProducer();
  const orgId = s.org.organization_id;
  const [reqs, offers] = await Promise.all([listRequestsForSupplier(s.sb, orgId), listMyOffers(s.sb, orgId)]);
  const direct = reqs.ok ? reqs.data.filter((r) => r.is_direct_to_me) : [];
  const open = reqs.ok ? reqs.data.filter((r) => !r.is_direct_to_me) : [];
  const needsProfile = s.org.supplier_profile_status !== 'published';

  return (
    <>
      <PageHeader
        title="Oportunidades"
        description="Solicitudes de compra vigentes de empresas: las abiertas a todos los proveedores y las dirigidas a tu organización. Las empresas no ven tu cuaderno ni tus costos."
      />
      {needsProfile ? (
        <div className="mb-4">
          <Alert tone="info" title="Tu ficha comercial no está publicada">
            Puedes ofertar en solicitudes abiertas, pero las empresas solo pueden dirigirte solicitudes si tu ficha está publicada.{' '}
            <Link href="/perfil" className="underline">
              Ir al perfil comercial
            </Link>
            .
          </Alert>
        </div>
      ) : null}
      {!reqs.ok ? (
        <ErrorAlert error={reqs.error} />
      ) : (
        <div className="flex flex-col gap-8">
          <section aria-labelledby="dirigidas">
            <SectionTitle id="dirigidas">Dirigidas a tu organización ({direct.length})</SectionTitle>
            {direct.length === 0 ? <EmptyState title="No hay solicitudes dirigidas a ti." /> : <ul className="grid grid-cols-1 gap-3 xl:grid-cols-2">{direct.map((r) => <RequestCard key={r.id} r={r} />)}</ul>}
          </section>
          <section aria-labelledby="abiertas">
            <SectionTitle id="abiertas">Abiertas ({open.length})</SectionTitle>
            {open.length === 0 ? <EmptyState title="No hay solicitudes abiertas vigentes." /> : <ul className="grid grid-cols-1 gap-3 xl:grid-cols-2">{open.map((r) => <RequestCard key={r.id} r={r} />)}</ul>}
          </section>
        </div>
      )}

      <section className="mt-8" aria-labelledby="mis-ofertas">
        <SectionTitle id="mis-ofertas">Mis ofertas</SectionTitle>
        {!offers.ok ? (
          <ErrorAlert error={offers.error} />
        ) : offers.data.length === 0 ? (
          <EmptyState title="Aún no has enviado ofertas." />
        ) : (
          <DataTable caption="Ofertas enviadas por tu organización">
            <thead>
              <tr>
                <th scope="col" className={th}>Enviada</th>
                <th scope="col" className={`${th} text-right`}>Cantidad</th>
                <th scope="col" className={`${th} text-right`}>Precio</th>
                <th scope="col" className={`${th} text-right`}>Total</th>
                <th scope="col" className={th}>Vigencia</th>
                <th scope="col" className={th}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {offers.data.map((o) => {
                const st = effectiveOfferStatus(o);
                return (
                  <tr key={o.id}>
                    <td className={td}>
                      <Link href={`/oportunidades/${o.request_id}`} className="font-semibold underline">
                        {formatDateTime(o.submitted_at ?? o.created_at)}
                      </Link>
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{qty(o.quantity, o.unit_code)}</td>
                    <td className={`${td} text-right tabular-nums`}>{unitPrice(o.unit_price_clp, o.unit_code)}</td>
                    <td className={`${td} text-right tabular-nums`}>{money(lineTotalClp(dec(o.quantity), dec(o.unit_price_clp)))}</td>
                    <td className={td}>{o.valid_until ? formatDateTime(o.valid_until) : 'Sin fecha'}</td>
                    <td className={td}>
                      <StatusBadge tone={offerTone(st)}>{statusLabel('offer', st)}</StatusBadge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        )}
      </section>
    </>
  );
}
