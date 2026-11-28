import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { DateField, SaveErrorNotice, SavedNotice, errorFor } from '../components/formParts';
import { BackButton, Button, Card, Choices, Field, ListItem, Notice, P, Row, Screen, Title } from '../components/ui';
import { createSettlementCommand, formatCLP, type LocalRecord } from '../domain';
import { describeSaveError, type SaveFailure } from '../lib/commandErrors';
import { formatDate, todayISO } from '../lib/dates';
import { METHOD_OPTIONS, isoToInput, parseAmount, parseDate } from '../lib/forms';
import { counterpartyLabel, describeDocument, openBalances } from '../lib/localData';
import { commandDeps } from '../lib/uuid';
import { useApp } from '../state/AppContext';
import { useSnapshot } from '../state/hooks';
import { useNav } from '../state/nav';
import { space } from '../theme';

type Method = (typeof METHOD_OPTIONS)[number]['value'];

/** Cobro (sobre una venta) o pago (sobre un gasto). Abonos parciales permitidos. */
export function SettlementForm({ kind, documentId }: { kind: 'receipt' | 'payment'; documentId: string | null }) {
  const app = useApp();
  const nav = useNav();
  const { snap } = useSnapshot();
  const docKind = kind === 'receipt' ? 'sale' : 'expense';
  const word = kind === 'receipt' ? 'cobro' : 'pago';
  const [selectedId, setSelectedId] = useState<string | null>(documentId || null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(isoToInput(todayISO()));
  const [method, setMethod] = useState<Method>('cash');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<{ amount?: string; date?: string }>({});
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ record: LocalRecord; remaining: number } | null>(null);

  const open = useMemo(() => (snap ? openBalances(snap, docKind) : []), [snap, docKind]);
  const selected = open.find((o) => o.doc.id === selectedId) ?? null;
  const selectedRecord = snap?.documents.find((d) => d.id === selectedId) ?? null;

  async function save() {
    setFailure(null);
    if (!selected) return;
    const a = parseAmount(amount || String(selected.balance.balance_clp));
    const d = parseDate(date, 'Fecha');
    const e: { amount?: string; date?: string } = {};
    if (!a.ok) e.amount = a.message;
    else if (a.value > selected.balance.balance_clp) e.amount = `Supera el saldo pendiente conocido en este teléfono (${formatCLP(selected.balance.balance_clp)}).`;
    if (!d.ok) e.date = d.message;
    setErrors(e);
    if (!a.ok || !d.ok || e.amount) return;
    const store = app.storage?.store;
    if (!store) return;
    setSaving(true);
    try {
      const res = await createSettlementCommand(
        store,
        { document_id: selected.doc.id, kind, occurred_on: d.value, amount_clp: a.value, method, notes: notes.trim() || null },
        commandDeps,
      );
      setSaved({ record: res.record as unknown as LocalRecord, remaining: selected.balance.balance_clp - a.value });
      setAmount('');
      setNotes('');
      app.afterLocalWrite();
    } catch (err) {
      setFailure(describeSaveError(err));
    } finally {
      setSaving(false);
    }
  }

  const title = kind === 'receipt' ? 'Registrar cobro' : 'Registrar pago';

  if (saved) {
    return (
      <Screen>
        <Title>{title}</Title>
        <SavedNotice
          record={saved.record}
          extra={saved.remaining > 0 ? `Saldo pendiente según este teléfono: ${formatCLP(saved.remaining)}.` : `El documento queda saldado según este teléfono.`}
        >
          <Button label={`Registrar otro ${word}`} icon="plus" onPress={() => (setSaved(null), setSelectedId(null))} />
          <Button label="Ver cuentas pendientes" variant="secondary" icon="cash-clock" onPress={() => nav.open('home', { name: 'accounts' })} />
          <Button label="Volver" variant="ghost" icon="arrow-left" onPress={nav.pop} />
        </SavedNotice>
      </Screen>
    );
  }

  if (!selected) {
    return (
      <Screen>
        <BackButton onPress={nav.pop} />
        <Title>{title}</Title>
        <P>{kind === 'receipt' ? '¿Qué venta te pagaron? Elige una venta con saldo por cobrar.' : '¿Qué gasto pagaste? Elige un gasto con saldo por pagar.'}</P>
        {selectedId && selectedRecord ? (
          <Notice kind="info" title="Sin saldo pendiente">
            Ese documento no tiene saldo pendiente según este teléfono (puede estar saldado, revertido o en revisión).
          </Notice>
        ) : null}
        {snap && open.length === 0 ? (
          <Notice kind="info" title={kind === 'receipt' ? 'Nada por cobrar' : 'Nada por pagar'}>
            {kind === 'receipt'
              ? 'No hay ventas con saldo pendiente en este teléfono. Primero anota la venta.'
              : 'No hay gastos con saldo pendiente en este teléfono. Primero anota el gasto.'}
          </Notice>
        ) : null}
        <View style={{ gap: space.sm }}>
          {snap
            ? open.map((o) => (
                <ListItem
                  key={o.doc.id}
                  title={`${formatCLP(o.balance.balance_clp)} pendiente`}
                  subtitle={`${counterpartyLabel(snap, o.doc) ?? 'Sin nombre'} · ${formatDate(o.doc.occurred_on)} · ${describeDocument(snap, o.doc)} · total ${formatCLP(o.doc.total_clp)}`}
                  onPress={() => {
                    setSelectedId(o.doc.id);
                    setAmount(String(o.balance.balance_clp));
                  }}
                  accessibilityLabel={`Elegir documento con ${formatCLP(o.balance.balance_clp)} pendiente`}
                />
              ))
            : null}
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <BackButton onPress={documentId ? nav.pop : () => setSelectedId(null)} label={documentId ? 'Volver' : 'Elegir otro documento'} />
      <Title>{title}</Title>
      <Card>
        <P small muted>{kind === 'receipt' ? 'Venta' : 'Gasto'}</P>
        <P>{snap ? `${counterpartyLabel(snap, selected.doc) ?? 'Sin nombre'} · ${describeDocument(snap, selected.doc)}` : ''}</P>
        <Row label="Fecha" value={formatDate(selected.doc.occurred_on)} />
        <Row label="Total" value={formatCLP(selected.doc.total_clp)} />
        <Row label={kind === 'receipt' ? 'Cobrado' : 'Pagado'} value={formatCLP(selected.balance.applied_clp)} />
        <Row label="Saldo pendiente" value={formatCLP(selected.balance.balance_clp)} strong />
        <P small muted>Según lo guardado en este teléfono.</P>
      </Card>
      <Field
        label={`Monto del ${word}`}
        value={amount}
        onChangeText={setAmount}
        keyboardType="number-pad"
        inputMode="numeric"
        suffix="$"
        placeholder={String(selected.balance.balance_clp)}
        help="Puede ser parcial (un abono)."
        error={errors.amount ?? errorFor(failure, 'amount_clp')}
      />
      <DateField label={`Fecha del ${word}`} value={date} onChange={setDate} error={errors.date ?? errorFor(failure, 'occurred_on')} />
      <Choices label={kind === 'receipt' ? 'Medio de cobro' : 'Medio de pago'} options={METHOD_OPTIONS} value={method} onChange={setMethod} />
      <Field label="Notas" value={notes} onChangeText={setNotes} multiline maxLength={500} placeholder="Opcional" />
      <SaveErrorNotice failure={failure} />
      <Button label={`Guardar ${word}`} icon="content-save" onPress={() => void save()} loading={saving} />
    </Screen>
  );
}
