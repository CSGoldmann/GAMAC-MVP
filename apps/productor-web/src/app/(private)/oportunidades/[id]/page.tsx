import type { Metadata } from 'next';
import Link from 'next/link';
import { statusLabel } from '@hortinexo/domain';
import { requireProducer } from '@/lib/session';
import { getPurchaseRequest } from '@/lib/data/opportunities';
import { isUuid } from '@/lib/params';
import { formatDate, formatDateTime, isPast, money, qty, todayCL, unitPrice } from '@/lib/format';
import { LOGISTICS_LABELS, TAX_LABELS, offerTone } from '@/lib/labels';
import { Alert, Card, Dl, EmptyState, ErrorAlert, LinkButton, PageHeader, SectionTitle, StatusBadge } from '@/components/ui';
import { canWithdrawOffer, offerBlocksNewOffer } from '@/lib/offer-rules';
import { OfferForm, WithdrawOfferButton } from './offer-form';

export const metadata: Metadata = { title: 'Solicitud de compra' };

export default async function RequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireProducer();
  const { id } = await params;
  if (!isUuid(id)) return <EmptyState title="Solicitud no encontrada." />;
  const r = await getPurchaseRequest(s.sb, id);
  if (!r.ok) {
    if (r.error.code === 'NOT_FOUND') {
      return (
        <EmptyState title="Solicitud no disponible">
          No existe, fue dirigida a otro proveedor o ya no está publicada. <Link href="/oportunidades">Volver a oportunidades</Link>.
        </EmptyState>
      );
    }
    return <ErrorAlert error={r.error} />;
  }
  const req = r.data;
  const offer = req.my_offer ?? null;
  const expired = req.status === 'expired' || (req.status === 'published' && isPast(req.expires_at));
  const openForOffers = req.status === 'published' && !expired;
  // Una oferta vencida (estado efectivo 'expired') no bloquea: se puede enviar una nueva (submit_offer la cierra).
  const canOffer = s.canWrite && openForOffers && !offerBlocksNewOffer(offer?.status);
  const offerExpired = openForOffers && offer?.status === 'expired';

  return (
    <>
      <PageHeader
        title={`${req.product_name}${req.variety ? ` · ${req.variety}` : ''}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{req.buyer_trade_name ?? 'Empresa compradora'}</span>
            {req.audience === 'direct' ? <StatusBadge tone="warning">Dirigida a tu organización</StatusBadge> : <StatusBadge tone="neutral">Abierta</StatusBadge>}
            <StatusBadge tone={expired ? 'error' : req.status === 'published' ? 'info' : 'neutral'} icon={expired ? 'clock' : undefined}>
              Solicitud: {statusLabel('request', expired ? 'expired' : req.status)}
            </StatusBadge>
          </span>
        }
        actions={<LinkButton href="/oportunidades" variant="secondary">Volver</LinkButton>}
      />

      <Card className="mb-6">
        <SectionTitle>Qué necesita la empresa</SectionTitle>
        <Dl
          items={[
            ['Cantidad solicitada', qty(req.quantity, req.unit_code)],
            ['Saldo pendiente', <strong key="r">{qty(req.remaining_quantity, req.unit_code)}</strong>],
            ['Calidad', req.quality ?? '—'],
            ['Destino', [req.destination_comuna, req.destination_region].filter(Boolean).join(', ') || '—'],
            ['Ventana de entrega', req.window_start || req.window_end ? `${formatDate(req.window_start)} – ${formatDate(req.window_end)}` : 'Sin ventana indicada'],
            ['Logística', LOGISTICS_LABELS[req.logistics] ?? req.logistics],
            ['Condiciones de pago', req.payment_terms ?? '—'],
            ['Vence', formatDateTime(req.expires_at)],
            ['Notas', req.notes ?? '—'],
          ]}
        />
      </Card>

      {offer ? (
        <Card className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionTitle>Tu oferta</SectionTitle>
            <StatusBadge tone={offerTone(offer.status)}>{statusLabel('offer', offer.status)}</StatusBadge>
          </div>
          <Dl
            items={[
              ['Cantidad', qty(offer.quantity, offer.unit_code)],
              ['Precio unitario', unitPrice(offer.unit_price_clp, offer.unit_code)],
              ['Total', <strong key="t">{money(offer.total_clp)}</strong>],
              ['Transporte', offer.includes_transport ? 'Incluido' : 'No incluido'],
              ['Impuestos', TAX_LABELS[offer.tax_treatment] ?? offer.tax_treatment],
              ['Entrega propuesta', formatDate(offer.delivery_date)],
              ['Válida hasta', offer.valid_until ? formatDateTime(offer.valid_until) : 'Sin fecha'],
              ['Calidad', offer.quality ?? '—'],
              ['Condiciones', offer.terms ?? '—'],
              ['Enviada', formatDateTime(offer.submitted_at)],
            ]}
          />
          {offer.status === 'selected' ? (
            <div className="mt-4">
              <Alert tone="success" title="La empresa seleccionó tu oferta">
                Se creó un pedido que debes confirmar dentro del plazo. <Link href="/pedidos" className="underline">Ver pedidos</Link>.
              </Alert>
            </div>
          ) : null}
          {offerExpired ? (
            <div className="mt-4">
              <Alert tone="warning" title="Tu oferta venció">
                La empresa ya no puede seleccionarla.{s.canWrite ? ' Si la solicitud sigue vigente, puedes enviar una nueva oferta más abajo.' : ''}
              </Alert>
            </div>
          ) : null}
          {s.canWrite && canWithdrawOffer(offer.status) ? (
            <div className="mt-4">
              <WithdrawOfferButton offerId={offer.id} />
            </div>
          ) : null}
        </Card>
      ) : null}

      {canOffer ? (
        <Card>
          <SectionTitle>{offer ? 'Enviar una nueva oferta' : 'Enviar oferta'}</SectionTitle>
          <OfferForm orgId={s.org.organization_id} requestId={req.id} unitCode={req.unit_code} remaining={req.remaining_quantity} today={todayCL()} />
        </Card>
      ) : !openForOffers ? (
        <Alert tone="warning" title="Esta solicitud ya no recibe ofertas." />
      ) : !s.canWrite ? (
        <Alert tone="info" title="Tu rol es de solo lectura: no puedes ofertar." />
      ) : null}
    </>
  );
}
