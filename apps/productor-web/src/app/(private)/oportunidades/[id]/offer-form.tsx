'use client';
/**
 * Enviar / retirar oferta (RF11):
 *   rpc('submit_offer', { p: { id (generado en el navegador), supplier_organization_id, request_id, quantity, unit_code,
 *        unit_price_clp, includes_transport, tax_treatment, delivery_date, valid_until, quality, terms } })
 *   rpc('withdraw_offer', { p_offer_id })
 * El mismo id se reutiliza en reintentos → el servidor no duplica (duplicate:true).
 * REQUEST_EXPIRED: el formulario conserva lo escrito (borrador local, CA16).
 */
import { useId, useState, type FormEvent } from 'react';
import { UNITS, defaultUuid, formatCLP, lineTotalClp } from '@hortinexo/domain';
import { Choice, Field, Fieldset, TextArea, TextInput } from '@/components/form';
import { RpcError, useRpcAction } from '@/components/feedback';
import { Alert, Button } from '@/components/ui';
import { getBrowserClient } from '@/lib/supabase/browser';
import { submitOffer, withdrawOffer, type OfferJson } from '@/lib/data/opportunities';
import { parseQuantityInput, parseUnitPriceInput, toInputDecimal } from '@/lib/numbers';
import { endOfDayCL } from '@/lib/format';
import { TAX_LABELS } from '@/lib/labels';

const EXPLAIN: Record<string, string> = {
  REQUEST_EXPIRED: 'La solicitud venció: la oferta no se envió. Lo que escribiste sigue en el formulario por si la empresa publica una nueva.',
  REQUEST_NOT_OPEN: 'La solicitud ya no recibe ofertas (fue cerrada o cancelada).',
  NOT_FOUND: 'La solicitud ya no está disponible para tu organización.',
  UNIT_MISMATCH: 'La oferta debe expresarse en la misma unidad de la solicitud (no hay conversión automática).',
  REQUEST_QUANTITY_EXCEEDED: 'La cantidad supera el saldo pendiente de la solicitud.',
  OFFER_ALREADY_EXISTS: 'Ya tienes una oferta vigente para esta solicitud. Retírala antes de enviar otra.',
  INVALID_QUANTITY: 'La cantidad no es válida para esa unidad.',
  FORBIDDEN: 'Tu rol no permite enviar ofertas.',
};

export function OfferForm({
  orgId,
  requestId,
  unitCode,
  remaining,
  today,
}: {
  orgId: string;
  requestId: string;
  unitCode: string;
  remaining: string;
  today: string;
}) {
  const uid = useId();
  const rpc = useRpcAction<OfferJson>();
  const [offerId] = useState(() => defaultUuid());
  const [quantity, setQuantity] = useState(toInputDecimal(remaining));
  const [price, setPrice] = useState('');
  const [transport, setTransport] = useState(false);
  const [tax, setTax] = useState<'included' | 'excluded' | 'not_specified'>('not_specified');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [quality, setQuality] = useState('');
  const [terms, setTerms] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const q = parseQuantityInput(quantity, unitCode);
  const p = parseUnitPriceInput(price, { allowZero: false });
  const errors = {
    quantity: q.ok ? undefined : q.message,
    price: p.ok ? undefined : p.message,
    valid: validUntil && validUntil < today ? 'La vigencia no puede ser anterior a hoy.' : undefined,
  };
  let total: bigint | null = null;
  if (q.ok && p.ok) {
    try {
      total = lineTotalClp(q.value, p.value);
    } catch {
      total = null;
    }
  }
  const unitName = UNITS[unitCode as keyof typeof UNITS]?.name ?? unitCode;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (errors.quantity || errors.price || errors.valid || !q.ok || !p.ok) return;
    await rpc.run(() =>
      submitOffer(getBrowserClient(), orgId, {
        id: offerId,
        request_id: requestId,
        quantity: q.value,
        unit_code: unitCode,
        unit_price_clp: p.value,
        includes_transport: transport,
        tax_treatment: tax,
        delivery_date: deliveryDate || null,
        valid_until: validUntil ? endOfDayCL(validUntil) : null,
        quality: quality.trim() || null,
        terms: terms.trim() || null,
      }),
    );
  }

  const sent = rpc.data;
  if (sent) {
    return (
      <Alert tone="success" title={sent.duplicate ? 'La oferta ya estaba enviada: no se duplicó.' : 'Oferta enviada.'} live>
        Total ofertado {formatCLP(sent.total_clp)}. La empresa la verá junto a las demás; te avisaremos aquí si la selecciona.
      </Alert>
    );
  }

  const show = (m: string | undefined) => (submitted ? m : undefined);
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field id={`${uid}-q`} label={`Cantidad (${unitName})`} required hint={`Unidad fijada por la solicitud. Saldo pendiente: ${toInputDecimal(remaining)}.`} error={show(errors.quantity)}>
          <TextInput id={`${uid}-q`} inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} hint error={show(errors.quantity)} />
        </Field>
        <Field id={`${uid}-p`} label={`Precio por ${unitName} ($)`} required error={show(errors.price)}>
          <TextInput id={`${uid}-p`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} error={show(errors.price)} />
        </Field>
        <Field id={`${uid}-d`} label="Fecha de entrega propuesta (opcional)">
          <TextInput id={`${uid}-d`} type="date" min={today} value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} />
        </Field>
        <Field id={`${uid}-v`} label="Oferta válida hasta (opcional)" hint="Hasta las 23:59 de ese día, hora de Chile." error={show(errors.valid)}>
          <TextInput id={`${uid}-v`} type="date" min={today} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} hint error={show(errors.valid)} />
        </Field>
      </div>
      <Fieldset id={`${uid}-tr`} legend="Transporte">
        <Choice type="checkbox" label="El precio incluye transporte hasta el destino" checked={transport} onChange={(e) => setTransport(e.target.checked)} />
      </Fieldset>
      <Fieldset id={`${uid}-tx`} legend="Impuestos">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          {(['included', 'excluded', 'not_specified'] as const).map((t) => (
            <Choice key={t} name={`${uid}-tax`} label={TAX_LABELS[t]} checked={tax === t} onChange={() => setTax(t)} />
          ))}
        </div>
      </Fieldset>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field id={`${uid}-ql`} label="Calidad ofrecida (opcional)">
          <TextInput id={`${uid}-ql`} value={quality} maxLength={120} onChange={(e) => setQuality(e.target.value)} />
        </Field>
        <Field id={`${uid}-t`} label="Condiciones (opcional)" hint="Forma de pago, envases, horarios…">
          <TextArea id={`${uid}-t`} value={terms} maxLength={1000} onChange={(e) => setTerms(e.target.value)} hint />
        </Field>
      </div>
      <p className="text-lg">
        Total (vista previa): <strong className="tabular-nums">{total !== null ? formatCLP(total) : '—'}</strong>
        <span className="block text-sm text-ink-muted">El servidor recalcula el total. Tus costos y tu cuaderno no se comparten con la empresa.</span>
      </p>
      <RpcError error={rpc.error} title="La oferta no se envió" explain={EXPLAIN} />
      <div>
        <Button type="submit" disabled={rpc.sending}>
          {rpc.sending ? 'Enviando…' : 'Enviar oferta'}
        </Button>
      </div>
    </form>
  );
}

export function WithdrawOfferButton({ offerId, expired = false }: { offerId: string; expired?: boolean }) {
  const rpc = useRpcAction<OfferJson>();
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <Button variant="danger" onClick={() => setConfirming(true)}>
        {expired ? 'Retirar oferta vencida' : 'Retirar oferta'}
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-canvas p-3">
      <p>
        {expired
          ? 'La oferta vencida quedará como retirada. Después podrás enviar una nueva mientras la solicitud siga vigente.'
          : 'La empresa dejará de ver tu oferta. Podrás enviar una nueva mientras la solicitud siga vigente.'}
      </p>
      <RpcError error={rpc.error} explain={{ INVALID_STATE: 'La oferta ya no se puede retirar (fue seleccionada o rechazada).' }} />
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" onClick={() => rpc.run(() => withdrawOffer(getBrowserClient(), offerId))} disabled={rpc.sending}>
          {rpc.sending ? 'Retirando…' : 'Sí, retirar'}
        </Button>
        <Button variant="ghost" onClick={() => setConfirming(false)} disabled={rpc.sending}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
