import React, { useState } from 'react';
import { DateField, ProductPicker, SaveErrorNotice, SavedNotice, errorFor } from '../components/formParts';
import { BackButton, Button, Choices, Field, Notice, Screen, Title } from '../components/ui';
import { recordHarvestCommand, unitLabel, type LocalRecord } from '../domain';
import { describeSaveError, type SaveFailure } from '../lib/commandErrors';
import { todayISO } from '../lib/dates';
import { UNIT_OPTIONS, isoToInput, parseDate, parseQuantity } from '../lib/forms';
import { commandDeps } from '../lib/uuid';
import { useApp } from '../state/AppContext';
import { useFormDraft, useSnapshot } from '../state/hooks';
import { useNav } from '../state/nav';

interface HarvestValues extends Record<string, unknown> {
  productId: string | null;
  quantity: string;
  unit: string;
  occurred_on: string;
  quality: string;
  lot_code: string;
}

const initialValues = (): HarvestValues => ({ productId: null, quantity: '', unit: 'kg', occurred_on: isoToInput(todayISO()), quality: '', lot_code: '' });

/** Cosecha REAL (lo efectivamente cosechado). Una estimación de cosecha no es existencia. */
export function HarvestForm() {
  const app = useApp();
  const nav = useNav();
  const { snap } = useSnapshot();
  const form = useFormDraft<HarvestValues>('harvest', initialValues());
  const v = form.value;
  const [errors, setErrors] = useState<{ product?: string; quantity?: string; date?: string }>({});
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<LocalRecord | null>(null);

  async function save() {
    setFailure(null);
    const q = parseQuantity(v.quantity, v.unit);
    const d = parseDate(v.occurred_on, 'Fecha de cosecha');
    const e: typeof errors = {};
    if (!v.productId) e.product = 'Elige el producto cosechado.';
    if (!q.ok) e.quantity = q.message;
    if (!d.ok) e.date = d.message;
    setErrors(e);
    if (!v.productId || !q.ok || !d.ok) return;
    const store = app.storage?.store;
    if (!store) return;
    setSaving(true);
    try {
      const res = await recordHarvestCommand(
        store,
        { product_id: v.productId, quantity: q.value, unit: v.unit, occurred_on: d.value, quality: v.quality.trim() || null, lot_code: v.lot_code.trim() || null },
        commandDeps,
      );
      setSaved(res.record);
      form.clear();
      app.afterLocalWrite();
    } catch (err) {
      setFailure(describeSaveError(err));
    } finally {
      setSaving(false);
    }
  }

  const inventoryNote = app.inventoryEnabled
    ? 'Tu organización lleva inventario: cuando el servidor confirme esta cosecha, sumará a la existencia.'
    : 'Tu organización no lleva inventario: la cosecha queda como registro, no como existencia disponible.';

  if (saved) {
    return (
      <Screen>
        <Title>Cosecha</Title>
        <SavedNotice record={saved} extra={inventoryNote}>
          <Button label="Anotar otra cosecha" icon="plus" onPress={() => setSaved(null)} />
          <Button label="Volver a Anotar" variant="ghost" icon="arrow-left" onPress={() => nav.reset()} />
        </SavedNotice>
      </Screen>
    );
  }

  return (
    <Screen>
      <BackButton onPress={nav.pop} />
      <Title>Anotar cosecha</Title>
      <Notice kind="info" title="Solo lo cosechado">
        {`Anota lo que efectivamente cosechaste. Una cosecha estimada no es existencia. ${inventoryNote}`}
      </Notice>
      {form.restored ? <Notice kind="info" title="Borrador recuperado">Se recuperó lo que habías escrito. Aún no está guardado.</Notice> : null}
      <ProductPicker products={snap?.products ?? []} value={v.productId} onChange={(id) => form.update({ productId: id })} error={errors.product ?? errorFor(failure, 'product_id')} />
      <Choices label="Unidad" options={UNIT_OPTIONS} value={v.unit} onChange={(u) => form.update({ unit: u })} />
      <Field
        label="Cantidad cosechada"
        value={v.quantity}
        onChangeText={(t) => form.update({ quantity: t })}
        keyboardType="decimal-pad"
        inputMode="decimal"
        suffix={unitLabel(v.unit, v.quantity || '2')}
        placeholder="Ej.: 300"
        error={errors.quantity ?? errorFor(failure, 'quantity', 'unit')}
      />
      <DateField label="Fecha de cosecha" value={v.occurred_on} onChange={(t) => form.update({ occurred_on: t })} error={errors.date ?? errorFor(failure, 'occurred_on')} />
      <Field label="Calidad" value={v.quality} onChangeText={(t) => form.update({ quality: t })} placeholder="Opcional. Ej.: primera" maxLength={60} error={errorFor(failure, 'quality')} />
      <Field label="Código de lote" value={v.lot_code} onChangeText={(t) => form.update({ lot_code: t })} placeholder="Opcional" maxLength={60} autoCapitalize="characters" error={errorFor(failure, 'lot_code')} />
      <SaveErrorNotice failure={failure} />
      <Button label="Guardar cosecha" icon="content-save" onPress={() => void save()} loading={saving} disabled={!snap || snap.products.length === 0} />
    </Screen>
  );
}
