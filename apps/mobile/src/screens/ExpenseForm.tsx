import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { CounterpartyPicker, DateField, SaveErrorNotice, SavedNotice, errorFor } from '../components/formParts';
import { BackButton, Button, Card, Choices, Field, Notice, P, Screen, Title, Toggle } from '../components/ui';
import {
  EXPENSE_CATEGORIES,
  RULES_LABEL,
  createExpenseCommand,
  createSettlementCommand,
  discardLocalChanges,
  expenseCategoryLabel,
  formatCLP,
  isExpenseCategory,
  suggestExpenseCategory,
  type ExpenseCategory,
  type LocalRecord,
} from '../domain';
import { describeSaveError, type SaveFailure } from '../lib/commandErrors';
import { todayISO } from '../lib/dates';
import { METHOD_OPTIONS, isoToInput, parseAmount, parseDate } from '../lib/forms';
import { joinedStore } from '../lib/joinedStore';
import { commandDeps } from '../lib/uuid';
import { useApp } from '../state/AppContext';
import { useFormDraft, useSnapshot } from '../state/hooks';
import { useNav } from '../state/nav';
import { space } from '../theme';

type Method = (typeof METHOD_OPTIONS)[number]['value'];

interface ExpenseValues extends Record<string, unknown> {
  occurred_on: string;
  amount: string;
  concept: string;
  category: ExpenseCategory | null;
  /** La categoría actual la propuso la regla (el usuario debe revisarla). */
  categoryFromRules: boolean;
  counterparty: string;
  contactId: string | null;
  due_on: string;
  notes: string;
  paidNow: boolean;
  method: Method;
  replacesReview: { entity: string; id: string } | null;
  fromRules: boolean;
}

const initialValues = (): ExpenseValues => ({
  occurred_on: isoToInput(todayISO()),
  amount: '',
  concept: '',
  category: null,
  categoryFromRules: false,
  counterparty: '',
  contactId: null,
  due_on: '',
  notes: '',
  paidNow: true,
  method: 'cash',
  replacesReview: null,
  fromRules: false,
});

const CATEGORY_OPTIONS = EXPENSE_CATEGORIES.map((c) => ({ value: c.code, label: c.label }));

type Errors = Partial<Record<'occurred_on' | 'amount' | 'category' | 'due_on', string>>;

export function ExpenseForm({ prefill }: { prefill: Record<string, unknown> | null }) {
  const app = useApp();
  const nav = useNav();
  const { snap } = useSnapshot();
  const normalizedPrefill = useMemo(() => {
    if (!prefill) return null;
    const p = { ...prefill } as Partial<ExpenseValues> & { category?: unknown };
    if (p.category !== undefined && !isExpenseCategory(p.category)) p.category = null;
    return p as Partial<ExpenseValues>;
  }, [prefill]);
  const form = useFormDraft<ExpenseValues>('expense', initialValues(), normalizedPrefill);
  const v = form.value;
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ record: LocalRecord; extra: string | null; replaced: { entity: string; id: string } | null } | null>(null);
  const [discardMsg, setDiscardMsg] = useState<string | null>(null);

  const suggestion = useMemo(() => (v.concept.trim().length >= 3 ? suggestExpenseCategory(v.concept) : null), [v.concept]);
  const amount = parseAmount(v.amount);

  async function save() {
    setFailure(null);
    const e: Errors = {};
    const date = parseDate(v.occurred_on, 'Fecha');
    if (!date.ok) e.occurred_on = date.message;
    const due = !v.paidNow && v.due_on.trim() ? parseDate(v.due_on, 'Vencimiento') : null;
    if (due && !due.ok) e.due_on = due.message;
    if (!amount.ok) e.amount = amount.message;
    if (!v.category) e.category = 'Elige una categoría (puedes usar «Otros»).';
    setErrors(e);
    const category = v.category;
    if (!date.ok || !amount.ok || !category || (due && !due.ok)) return;
    const store = app.storage?.store;
    if (!store) return;
    setSaving(true);
    try {
      // Documento y abono completo en UNA transacción local (14.2/14.3): todo o nada (L3).
      const res = await store.transaction(async (tx) => {
        const joined = joinedStore(tx);
        const doc = await createExpenseCommand(
          joined,
          {
            occurred_on: date.value,
            due_on: due && due.ok ? due.value : null,
            category,
            amount_clp: amount.value,
            concept: v.concept.trim() || expenseCategoryLabel(category),
            contact_id: v.contactId,
            counterparty_name: v.contactId ? null : v.counterparty.trim() || null,
            notes: v.notes.trim() || null,
            source: 'mobile',
          },
          commandDeps,
        );
        if (v.paidNow) {
          await createSettlementCommand(
            joined,
            { document_id: doc.record.id, kind: 'payment', occurred_on: date.value, amount_clp: doc.record.data.total_clp, method: v.method },
            commandDeps,
          );
        }
        return doc;
      });
      const extra = v.paidNow ? `También se guardó el pago completo (${formatCLP(res.record.data.total_clp)}).` : 'Queda como «por pagar» hasta que registres el pago.';
      setSaved({ record: res.record as unknown as LocalRecord, extra, replaced: v.replacesReview });
      form.clear();
      setErrors({});
      app.afterLocalWrite();
    } catch (err) {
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
        <Title>Gasto</Title>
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
          <Button label="Anotar otro gasto" icon="plus" onPress={() => setSaved(null)} />
          <Button label="Ver en el historial" variant="secondary" icon="history" onPress={() => nav.open('home', { name: 'record', entity: 'financial_documents', id: saved.record.id })} />
          <Button label="Volver a Anotar" variant="ghost" icon="arrow-left" onPress={() => nav.reset()} />
        </SavedNotice>
      </Screen>
    );
  }

  const showSuggestion = suggestion && suggestion.category && suggestion.category !== v.category;

  return (
    <Screen>
      <BackButton onPress={nav.pop} />
      <Title>Anotar gasto</Title>
      {form.restored ? <Notice kind="info" title="Borrador recuperado">Se recuperó lo que habías escrito. No está guardado como gasto hasta que toques «Guardar gasto».</Notice> : null}
      {v.fromRules ? (
        <Notice kind="warning" title={RULES_LABEL}>
          Este borrador salió de la entrada rápida. Revisa monto y categoría antes de guardar: nada se guardó todavía.
        </Notice>
      ) : null}
      {v.replacesReview ? <Notice kind="info" title="Corrección">Estás corrigiendo un registro en revisión: se guardará como un registro NUEVO.</Notice> : null}

      <DateField label="Fecha del gasto" value={v.occurred_on} onChange={(t) => form.update({ occurred_on: t })} error={errors.occurred_on ?? errorFor(failure, 'occurred_on')} />
      <Field
        label="Monto"
        value={v.amount}
        onChangeText={(t) => form.update({ amount: t })}
        keyboardType="number-pad"
        inputMode="numeric"
        suffix="$"
        placeholder="Ej.: 35000"
        help={amount.ok ? `Se guardará ${formatCLP(amount.value)}.` : 'En pesos chilenos, sin decimales.'}
        error={errors.amount ?? errorFor(failure, 'amount_clp', 'unit_price_clp')}
      />
      <Field
        label="En qué gastaste"
        value={v.concept}
        onChangeText={(t) => form.update({ concept: t })}
        placeholder="Ej.: fertilizante para tomates"
        maxLength={200}
        error={errorFor(failure, 'concept')}
      />
      {showSuggestion ? (
        <Card>
          <P small muted>{RULES_LABEL} (no es inteligencia artificial)</P>
          <P>{suggestion!.message}</P>
          <Button label={`Usar «${expenseCategoryLabel(suggestion!.category!)}»`} variant="secondary" icon="tag-check-outline" onPress={() => form.update({ category: suggestion!.category, categoryFromRules: true })} />
        </Card>
      ) : null}
      <Choices
        label="Categoría"
        options={CATEGORY_OPTIONS}
        value={v.category}
        onChange={(c) => form.update({ category: c, categoryFromRules: false })}
        help={v.categoryFromRules && v.category ? `${RULES_LABEL}: revisa que «${expenseCategoryLabel(v.category)}» sea correcta.` : undefined}
        error={errors.category ?? errorFor(failure, 'category')}
      />
      <CounterpartyPicker
        snap={snap}
        kind="expense"
        label="Proveedor o persona"
        name={v.counterparty}
        contactId={v.contactId}
        onChange={(c) => form.update({ counterparty: c.name, contactId: c.contactId })}
        error={errorFor(failure, 'counterparty_name', 'contact_id')}
      />
      <Toggle label="Ya lo pagué completo (registrar el pago ahora)" value={v.paidNow} onChange={(b) => form.update({ paidNow: b })} />
      {v.paidNow ? (
        <Choices label="Medio de pago" options={METHOD_OPTIONS} value={v.method} onChange={(m) => form.update({ method: m })} />
      ) : (
        <DateField label="Vencimiento del pago" optional value={v.due_on} onChange={(t) => form.update({ due_on: t })} error={errors.due_on ?? errorFor(failure, 'due_on')} help="Opcional: hasta cuándo tienes plazo para pagar." />
      )}
      <Field label="Notas" value={v.notes} onChangeText={(t) => form.update({ notes: t })} multiline maxLength={1000} placeholder="Opcional" error={errorFor(failure, 'notes')} />

      <SaveErrorNotice failure={failure} />
      <Button label="Guardar gasto" icon="content-save" onPress={() => void save()} loading={saving} accessibilityHint="Guarda el gasto en este teléfono" />
      <Button label="Borrar formulario" variant="ghost" icon="eraser" onPress={() => (form.clear(), setErrors({}), setFailure(null))} />
    </Screen>
  );
}
