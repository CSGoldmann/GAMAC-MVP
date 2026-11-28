import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { DateField } from '../components/formParts';
import { BackButton, Button, Card, Choices, Field, H2, Notice, P, Row, Screen, Title, Toggle } from '../components/ui';
import { formatCLP, formatQuantity, statusLabel, unitLabel } from '../domain';
import { endOfDaySantiagoISO, formatDate, formatDateTime } from '../lib/dates';
import { TAX_OPTIONS, parseAmount, parseDate, parseQuantity } from '../lib/forms';
import {
  getOfferDraft,
  isRequestExpired,
  offerTotalText,
  readCached,
  rememberSubmittedOffer,
  removeOfferDraft,
  saveOfferDraft,
  submitOffer,
  type MarketClient,
} from '../lib/market';
import { getSupabase } from '../lib/supabase';
import { uuid } from '../lib/uuid';
import { useApp } from '../state/AppContext';
import { useNav } from '../state/nav';
import { KV, type OfferDraft, type SupplierRequest } from '../state/types';
import { space } from '../theme';

type Tax = OfferDraft['tax_treatment'];

function qty(q: string | null | undefined): string {
  if (!q) return '—';
  try {
    return formatQuantity(q);
  } catch {
    return q;
  }
}

const LOGISTICS: Record<string, string> = { pickup: 'Retiro por la empresa', delivery: 'Despacho del proveedor', either: 'Retiro o despacho' };

/** Detalle de una solicitud descargada + borrador local de oferta + publicación en línea. */
export function RequestScreen({ id }: { id: string }) {
  const app = useApp();
  const nav = useNav();
  const kv = app.storage?.kv ?? null;
  const orgId = app.meta.organizationId;
  const [req, setReq] = useState<SupplierRequest | null>(null);
  const [downloadedAt, setDownloadedAt] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<OfferDraft | null>(null);
  const [errors, setErrors] = useState<Partial<Record<'quantity' | 'price' | 'delivery' | 'valid', string>>>({});
  const [msg, setMsg] = useState<{ kind: 'success' | 'error' | 'warning' | 'info'; title: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!kv || !orgId) return;
    void (async () => {
      const c = await readCached<SupplierRequest[]>(kv, KV.opportunities, orgId);
      const r = c?.data.find((x) => x.id === id) ?? null;
      setReq(r);
      setDownloadedAt(c?.downloaded_at ?? null);
      if (r) {
        const existing = await getOfferDraft(kv, id, orgId);
        setDraft(
          existing ?? {
            id: uuid(),
            request_id: id,
            organization_id: orgId,
            quantity: qty(r.remaining_quantity).replace(/\./g, ''),
            unit_code: r.unit_code,
            unit_price_text: '',
            includes_transport: r.logistics === 'delivery',
            tax_treatment: 'not_specified',
            delivery_date: '',
            valid_until: '',
            quality: r.quality ?? '',
            terms: '',
            saved_at: '',
            last_attempt: null,
            server_status: null,
          },
        );
      }
      setLoaded(true);
    })();
  }, [kv, orgId, id]);

  if (!loaded) {
    return (
      <Screen>
        <BackButton onPress={nav.pop} />
        <P muted>Cargando…</P>
      </Screen>
    );
  }
  if (!req || !draft || !kv || !orgId) {
    return (
      <Screen>
        <BackButton onPress={nav.pop} />
        <Notice kind="info" title="Solicitud no disponible">
          No está en la copia descargada en este teléfono. Actualiza las oportunidades con conexión.
        </Notice>
      </Screen>
    );
  }

  const expired = isRequestExpired(req);
  const activeOffer = req.my_offer && ['submitted', 'selected', 'draft'].includes(req.my_offer.status) && req.my_offer.id !== draft.id ? req.my_offer : null;
  const published = draft.server_status === 'submitted' || draft.server_status === 'selected';
  const q = parseQuantity(draft.quantity, draft.unit_code);
  const price = parseAmount(draft.unit_price_text);
  const total = q.ok && price.ok ? offerTotalText(q.value, String(price.value)) : null;
  const set = (patch: Partial<OfferDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  function validate() {
    const e: typeof errors = {};
    if (!q.ok) e.quantity = q.message;
    if (!price.ok) e.price = price.message;
    else if (price.value <= 0) e.price = 'El precio debe ser mayor que cero.';
    const dd = draft!.delivery_date.trim() ? parseDate(draft!.delivery_date, 'Fecha de entrega') : null;
    if (dd && !dd.ok) e.delivery = dd.message;
    const vu = draft!.valid_until.trim() ? parseDate(draft!.valid_until, 'Vigencia') : null;
    if (vu && !vu.ok) e.valid = vu.message;
    setErrors(e);
    return {
      ok: Object.keys(e).length === 0 && q.ok && price.ok,
      delivery: dd && dd.ok ? dd.value : null,
      valid: vu && vu.ok ? endOfDaySantiagoISO(vu.value) : null,
    };
  }

  async function saveDraft(silent = false): Promise<OfferDraft | null> {
    const next: OfferDraft = { ...draft!, saved_at: new Date().toISOString() };
    try {
      await saveOfferDraft(kv!, next);
      setDraft(next);
      if (!silent) setMsg({ kind: 'success', title: 'Borrador guardado en este teléfono', text: 'La oferta NO se envió. Publícala cuando tengas conexión.' });
      return next;
    } catch (e) {
      setMsg({ kind: 'error', title: 'No se guardó el borrador', text: e instanceof Error ? e.message : String(e) });
      return null;
    }
  }

  async function publish() {
    setMsg(null);
    const v = validate();
    if (!v.ok) return;
    const saved = await saveDraft(true);
    if (!saved) return;
    setBusy(true);
    try {
      const sb = getSupabase();
      if (!sb || !app.session) {
        setMsg({ kind: 'warning', title: 'La oferta no se envió', text: 'Publicar requiere iniciar sesión con conexión. Tu borrador sigue guardado en este teléfono.' });
        return;
      }
      const online = await app.checkOnline();
      if (!online) {
        const text = 'Publicar una oferta requiere conexión con el servidor. Tu borrador sigue guardado en este teléfono; publícalo cuando tengas señal.';
        await saveOfferDraft(kv!, { ...saved, last_attempt: { at: new Date().toISOString(), ok: false, message: text } });
        setMsg({ kind: 'warning', title: 'Sin conexión: la oferta NO se envió', text });
        return;
      }
      const r = await submitOffer(sb as unknown as MarketClient, { draft: saved, quantity: q.ok ? q.value : '', unitPrice: price.ok ? String(price.value) : '', validUntilIso: v.valid, deliveryDate: v.delivery });
      if (r.ok) {
        const next: OfferDraft = { ...saved, server_status: r.value.status, last_attempt: { at: new Date().toISOString(), ok: true, message: 'Oferta enviada.' } };
        await saveOfferDraft(kv!, next);
        await rememberSubmittedOffer(kv!, r.value);
        setDraft(next);
        setReq({ ...req!, my_offer: r.value });
        setMsg({
          kind: 'success',
          title: r.value.duplicate ? 'La oferta ya estaba enviada' : 'Oferta enviada',
          text: `Estado: ${statusLabel('offer', r.value.status)}. La empresa compradora decide; enviar una oferta no crea un pedido.`,
        });
      } else {
        const next: OfferDraft = { ...saved, last_attempt: { at: new Date().toISOString(), ok: false, message: r.message } };
        await saveOfferDraft(kv!, next);
        setDraft(next);
        setMsg({ kind: 'error', title: 'La oferta no se envió', text: r.message });
      }
    } finally {
      setBusy(false);
    }
  }

  async function discardDraft() {
    await removeOfferDraft(kv!, id);
    setMsg({ kind: 'info', title: 'Borrador eliminado', text: 'Se eliminó el borrador de este teléfono.' });
    setDraft({ ...draft!, id: uuid(), unit_price_text: '', terms: '', saved_at: '', last_attempt: null, server_status: null });
  }

  return (
    <Screen>
      <BackButton onPress={nav.pop} />
      <Title>{`${req.product_name ?? 'Producto'}${req.variety ? ' ' + req.variety : ''}`}</Title>
      <P small muted>{downloadedAt ? `Datos de la copia descargada el ${formatDateTime(downloadedAt)}.` : ''}</P>
      {expired ? (
        <Notice kind="warning" title="Solicitud vencida">
          {`Venció el ${formatDateTime(req.expires_at)}. Ya no recibe ofertas; tu borrador se conserva en este teléfono.`}
        </Notice>
      ) : null}
      <Card>
        <Row label="Empresa" value={req.buyer_trade_name ?? '—'} />
        <Row label="Cantidad solicitada" value={`${qty(req.quantity)} ${unitLabel(req.unit_code, req.quantity)}`} />
        <Row label="Falta por cubrir" value={`${qty(req.remaining_quantity)} ${unitLabel(req.unit_code, req.remaining_quantity)}`} strong />
        {req.quality ? <Row label="Calidad" value={req.quality} /> : null}
        <Row label="Destino" value={[req.destination_comuna, req.destination_region].filter(Boolean).join(', ') || '—'} />
        {req.window_start || req.window_end ? <Row label="Ventana de entrega" value={`${formatDate(req.window_start)} a ${formatDate(req.window_end)}`} /> : null}
        {req.logistics ? <Row label="Logística" value={LOGISTICS[req.logistics] ?? req.logistics} /> : null}
        {req.payment_terms ? <Row label="Condiciones de pago" value={req.payment_terms} /> : null}
        <Row label="Recibe ofertas hasta" value={formatDateTime(req.expires_at)} />
        {req.notes ? <P small>{req.notes}</P> : null}
        {req.is_direct_to_me ? <P small style={{ fontWeight: '700' }}>Solicitud dirigida a tu organización.</P> : null}
      </Card>

      {activeOffer ? (
        <Card>
          <H2>Tu oferta enviada</H2>
          <Row label="Estado" value={statusLabel('offer', activeOffer.status)} strong />
          <Row label="Cantidad" value={`${qty(activeOffer.quantity)} ${unitLabel(activeOffer.unit_code, activeOffer.quantity)}`} />
          <Row label="Precio unitario" value={formatCLP(Math.round(Number(activeOffer.unit_price_clp)))} />
          {activeOffer.total_clp !== null ? <Row label="Total" value={formatCLP(activeOffer.total_clp)} /> : null}
          <P small muted>Ya tienes una oferta para esta solicitud. Para cambiarla, retírala desde la web del productor.</P>
        </Card>
      ) : (
        <Card>
          <H2>{published ? 'Oferta enviada' : 'Tu oferta (borrador)'}</H2>
          <Notice kind="info" title="Borrador local">
            Puedes redactar sin señal: se guarda solo en este teléfono. Publicar requiere conexión.
          </Notice>
          <Field
            label="Cantidad que ofreces"
            value={draft.quantity}
            onChangeText={(t) => set({ quantity: t })}
            keyboardType="decimal-pad"
            inputMode="decimal"
            suffix={unitLabel(draft.unit_code, draft.quantity || '2')}
            help={`Misma unidad de la solicitud (${unitLabel(draft.unit_code, '2')}); no se convierte.`}
            error={errors.quantity}
          />
          <Field
            label={`Precio por ${unitLabel(draft.unit_code, '1')}`}
            value={draft.unit_price_text}
            onChangeText={(t) => set({ unit_price_text: t })}
            keyboardType="number-pad"
            inputMode="numeric"
            suffix="$"
            placeholder="Ej.: 850"
            error={errors.price}
          />
          {total ? <P>{`Total estimado: ${total} (el servidor lo recalcula)`}</P> : null}
          <Choices<Tax> label="Impuestos" options={TAX_OPTIONS} value={draft.tax_treatment} onChange={(t) => set({ tax_treatment: t })} />
          <Toggle label="El precio incluye transporte" value={draft.includes_transport} onChange={(b) => set({ includes_transport: b })} />
          <DateField label="Fecha de entrega propuesta" optional value={draft.delivery_date} onChange={(t) => set({ delivery_date: t })} error={errors.delivery} />
          <DateField label="Oferta vigente hasta" optional value={draft.valid_until} onChange={(t) => set({ valid_until: t })} error={errors.valid} help="Opcional. Hasta las 23:59 de ese día (hora de Chile)." />
          <Field label="Calidad" value={draft.quality} onChangeText={(t) => set({ quality: t })} maxLength={120} placeholder="Opcional" />
          <Field label="Condiciones" value={draft.terms} onChangeText={(t) => set({ terms: t })} multiline maxLength={1000} placeholder="Opcional" />
          {draft.saved_at ? <P small muted>{`Borrador guardado el ${formatDateTime(draft.saved_at)}.`}</P> : null}
          {draft.last_attempt && !draft.last_attempt.ok ? <P small muted>{`Último intento de publicar (${formatDateTime(draft.last_attempt.at)}): ${draft.last_attempt.message}`}</P> : null}
          <View style={{ gap: space.sm }}>
            <Button label="Guardar borrador en este teléfono" icon="content-save-outline" variant="secondary" onPress={() => void saveDraft()} disabled={busy || published} />
            <Button label="Publicar oferta (requiere conexión)" icon="send" onPress={() => void publish()} loading={busy} disabled={published || expired || !app.backendConfigured} />
            {draft.saved_at && !published ? <Button label="Eliminar borrador" icon="delete-outline" variant="ghost" onPress={() => void discardDraft()} /> : null}
          </View>
        </Card>
      )}
      {msg ? (
        <Notice kind={msg.kind} title={msg.title}>
          {msg.text}
        </Notice>
      ) : null}
    </Screen>
  );
}
