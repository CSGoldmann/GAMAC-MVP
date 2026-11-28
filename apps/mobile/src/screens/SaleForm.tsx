import React, { useState } from 'react';
import { View } from 'react-native';
import { CounterpartyPicker, DateField, ProductPicker, SaveErrorNotice, SavedNotice, TotalPreview, errorFor } from '../components/formParts';
import { BackButton, Button, Choices, Field, Notice, P, Screen, Title, Toggle } from '../components/ui';
import { createSaleCommand, createSettlementCommand, discardLocalChanges, formatCLP, lineTotalClp, unitLabel, type LocalRecord } from '../domain';
import { describeSaveError, type SaveFailure } from '../lib/commandErrors';
import { todayISO } from '../lib/dates';
import { METHOD_OPTIONS, UNIT_OPTIONS, isoToInput, parseAmount, parseDate, parseQuantity } from '../lib/forms';
import { joinedStore } from '../lib/joinedStore';
import { commandDeps } from '../lib/uuid';
import { useApp } from '../state/AppContext';
import { useFormDraft, useSnapshot } from '../state/hooks';
import { useNav } from '../state/nav';
import { space } from '../theme';

type Method = (typeof METHOD_OPTIONS)[number]['value'];

interface SaleValues extends Record<string, unknown> {
  occurred_on: string;
  counterparty: string;
  contactId: string | null;
  productId: string | null;
  concept: string;
  quantity: string;
  unit: string;
  price: string;
  due_on: string;
  notes: string;
  paidNow: boolean;
  method: Method;
  /** Registro en revisión que este formulario corrige (14.5). */
  replacesReview: { entity: string; id: string } | null;
  /** El borrador vino de la entrada rápida por reglas. */
  fromRules: boolean;
}

const initialValues = (): SaleValues => ({
  occurred_on: isoToInput(todayISO()),
  counterparty: '',
  contactId: null,
  productId: null,
  concept: '',
  quantity: '',
  unit: 'kg',
  price: '',
  due_on: '',
  notes: '',
  paidNow: false,
  method: 'cash',
  replacesReview: null,
  fromRules: false,
});

type Errors = Partial<Record<'occurred_on' | 'product' | 'quantity' | 'price' | 'due_on', string>>;

export function SaleForm({ prefill }: { prefill: Record<string, unknown> | null }) {
  const app = useApp();
  const nav = useNav();
  const { snap } = useSnapshot();
  const form = useFormDraft<SaleValues>('sale', initialValues(), prefill as Partial<SaleValues> | null);
  const v = form.value;
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ record: LocalRecord; extra: string | null; replaced: { entity: string; id: string } | null } | null>(null);
  const [discardMsg, setDiscardMsg] = useState<string | null>(null);

  const qty = parseQuantity(v.quantity, v.unit);
  const price = parseAmount(v.price);
  let total: string | null = null;
  if (qty.ok && price.ok) {
    try {
      total = formatCLP(lineTotalClp(qty.value, String(price.value)));
    } catch {
      total = null;
    }
  }

  async function save() {
    setFailure(null);
    const e: Errors = {};
    const date = parseDate(v.occurred_on, 'Fecha');
    if (!date.ok) e.occurred_on = date.message;
    const due = v.due_on.trim() ? parseDate(v.due_on, 'Vencimiento') : null;
    if (due && !due.ok) e.due_on = due.message;
    if (!v.productId && !v.concept.trim()) e.product = 'Elige un producto o escribe qué vendiste.';
    if (!qty.ok) e.quantity = qty.message;
    if (!price.ok) e.price = price.message;
    setErrors(e);
    if (Object.keys(e).length > 0 || !date.ok || !qty.ok || !price.ok || (due && !due.ok)) return;
    const store = app.storage?.store;
    if (!store) return;
    setSaving(true);
    try {
      // Documento y abono completo en UNA transacción local (14.2/14.3): todo o nada (L3).
      const res = await store.transaction(async (tx) => {
        const joined = joinedStore(tx);
        const doc = await createSaleCommand(
          joined,
          {
            occurred_on: date.value,
            due_on: due && due.ok ? due.value : null,
            contact_id: v.contactId,
            counterparty_name: v.contactId ? null : v.counterparty.trim() || null,
            notes: v.notes.trim() || null,
            source: 'mobile',
            lines: [{ product_id: v.productId, concept: v.productId ? null : v.concept.trim(), quantity: qty.value, unit: v.unit, unit_price_clp: String(price.value) }],
          },
          commandDeps,
        );
        if (v.paidNow) {
          await createSettlementCommand(
            joined,
            { document_id: doc.record.id, kind: 'receipt', occurred_on: date.value, amount_clp: doc.record.data.total_clp, method: v.method },
            commandDeps,
          );
        }
        return doc;
      });
      const extra = v.paidNow
        ? `También se guardó el cobro completo (${formatCLP(res.record.data.total_clp)}).`
        : 'Queda como «por cobrar» hasta que registres el cobro. Una venta no es un cobro.';
      setSaved({ record: res.record as unknown as LocalRecord, extra, replaced: v.replacesReview });
      form.clear();
      setErrors({});
      app.afterLocalWrite();
    } catch (err) {
      // No se muestra «Guardado»: el formulario conserva lo escrito (CA10).
      setFailure(describeSaveError(err));
    } finally {
      setSaving(false);
    }
  }

  async function discardReplaced() {
    if (!saved?.replaced || !app.storage) return;
    try {
      await discardLocalChanges(app.storage.store, saved.replaced.entity, saved.replaced.id);
      setDiscardMsg('El registro original en revisión se descartó (queda copia en la cola como «descartado»).');
      setSaved({ ...saved, replaced: null });
      app.afterLocalWrite();
    } catch (err) {
      setDiscardMsg(describeSaveError(err).message);
    }
  }

  if (saved) {
    return (
      <Screen>
        <Title>Venta</Title>
        <SavedNotice record={saved.record} extra={saved.extra}>
          {saved.replaced ? (
            <Notice kind="warning" title="Registro original en revisión">
              <View style={{ gap: space.sm }}>
                <P small>La corrección se guardó como un registro nuevo. ¿Descartar el registro original que requería revisión?</P>
                <Button label="Descartar el original" variant="secondary" icon="delete-outline" onPress={() => void discardReplaced()} />
              </View>
            </Notice>
          ) : null}
          {discardMsg ? <Notice kind="info">{discardMsg}</Notice> : null}
          <Button label="Anotar otra venta" icon="plus" onPress={() => setSaved(null)} />
          <Button label="Ver en el historial" variant="secondary" icon="history" onPress={() => nav.open('home', { name: 'record', entity: 'financial_documents', id: saved.record.id })} />
          <Button label="Volver a Anotar" variant="ghost" icon="arrow-left" onPress={() => nav.reset()} />
        </SavedNotice>
      </Screen>
    );
  }

  return (
    <Screen>
      <BackButton onPress={nav.pop} />
      <Title>Anotar venta</Title>
      {form.restored ? <Notice kind="info" title="Borrador recuperado">Se recuperó lo que habías escrito. No está guardado como venta hasta que toques «Guardar venta».</Notice> : null}
      {v.fromRules ? (
        <Notice kind="warning" title="Sugerencia por reglas">
          Este borrador salió de la entrada rápida. Revisa cada dato antes de guardar: nada se guardó todavía.
        </Notice>
      ) : null}
      {v.replacesReview ? <Notice kind="info" title="Corrección">Estás corrigiendo un registro en revisión: se guardará como un registro NUEVO.</Notice> : null}

      <DateField label="Fecha de la venta" value={v.occurred_on} onChange={(t) => form.update({ occurred_on: t })} error={errors.occurred_on ?? errorFor(failure, 'occurred_on')} />
      <CounterpartyPicker
        snap={snap}
        kind="sale"
        label="Cliente"
        name={v.counterparty}
        contactId={v.contactId}
        onChange={(c) => form.update({ counterparty: c.name, contactId: c.contactId })}
        error={errorFor(failure, 'counterparty_name', 'contact_id')}
      />
      <ProductPicker
        products={snap?.products ?? []}
        value={v.productId}
        onChange={(id) => form.update({ productId: id })}
        allowOther
        error={errors.product ?? errorFor(failure, 'product_id')}
      />
      {!v.productId ? (
        <Field label="Qué vendiste (si no está en el catálogo)" value={v.concept} onChangeText={(t) => form.update({ concept: t })} placeholder="Ej.: tomate cherry" maxLength={200} error={errorFor(failure, 'concept')} />
      ) : null}
      <Choices label="Unidad" options={UNIT_OPTIONS} value={v.unit} onChange={(u) => form.update({ unit: u })} help="Las unidades no se convierten solas (un cajón no equivale a kilos)." />
      <Field
        label="Cantidad"
        value={v.quantity}
        onChangeText={(t) => form.update({ quantity: t })}
        keyboardType="decimal-pad"
        inputMode="decimal"
        suffix={unitLabel(v.unit, v.quantity || '2')}
        placeholder="Ej.: 120"
        error={errors.quantity ?? errorFor(failure, 'quantity', 'unit')}
      />
      <Field
        label={`Precio por ${unitLabel(v.unit, '1')}`}
        value={v.price}
        onChangeText={(t) => form.update({ price: t })}
        keyboardType="number-pad"
        inputMode="numeric"
        suffix="$"
        placeholder="Ej.: 850"
        help="En pesos chilenos, sin decimales."
        error={errors.price ?? errorFor(failure, 'unit_price_clp')}
      />
      <TotalPreview label="Total de la venta" value={total ?? '—'} note="Cantidad × precio, redondeado al peso. El servidor lo recalcula al respaldar." />
      <DateField label="Vencimiento del pago" optional value={v.due_on} onChange={(t) => form.update({ due_on: t })} error={errors.due_on ?? errorFor(failure, 'due_on')} help="Opcional: hasta cuándo tiene plazo para pagarte." />
      <Toggle label="Ya me pagaron todo (registrar el cobro ahora)" value={v.paidNow} onChange={(b) => form.update({ paidNow: b })} />
      {v.paidNow ? <Choices label="Medio de cobro" options={METHOD_OPTIONS} value={v.method} onChange={(m) => form.update({ method: m })} /> : null}
      <Field label="Notas" value={v.notes} onChangeText={(t) => form.update({ notes: t })} multiline maxLength={1000} placeholder="Opcional" error={errorFor(failure, 'notes')} />

      <SaveErrorNotice failure={failure} />
      <Button label="Guardar venta" icon="content-save" onPress={() => void save()} loading={saving} accessibilityHint="Guarda la venta en este teléfono" />
      <Button label="Borrar formulario" variant="ghost" icon="eraser" onPress={() => (form.clear(), setErrors({}), setFailure(null))} />
    </Screen>
  );
}
