import React, { useState } from 'react';
import { View } from 'react-native';
import { discardLocalChanges, reverseSettlementCommand, upsertContactCommand, type LocalRecord, type OutboxEntry } from '../domain';
import { describeSaveError } from '../lib/commandErrors';
import { isoToInput } from '../lib/forms';
import { commandDeps } from '../lib/uuid';
import { useApp } from '../state/AppContext';
import { useNav } from '../state/nav';
import { space } from '../theme';
import { Button, Field, Notice, P } from './ui';

export const COMMAND_LABELS: Readonly<Record<string, string>> = {
  create_sale: 'Venta',
  create_expense: 'Gasto',
  create_settlement: 'Cobro o pago',
  reverse_document: 'Reversa de documento',
  reverse_settlement: 'Reversa de cobro o pago',
  upsert_contact: 'Contacto',
  record_harvest: 'Cosecha',
  record_stock_movement: 'Movimiento de inventario',
};

/**
 * Acciones para un registro «Requiere revisión» (14.5): descartar el cambio local (se conserva
 * copia en la cola como «descartado») o corregir con un comando NUEVO (ID nuevo).
 */
export function ReviewActions({ entry, record }: { entry: OutboxEntry; record: LocalRecord | null }) {
  const app = useApp();
  const nav = useNav();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [reason, setReason] = useState('Abono en revisión: supera el saldo o está duplicado');
  const store = app.storage?.store;
  if (!store) return null;
  const p = entry.payload as Record<string, unknown>;
  const existsOnServer = entry.result?.status === 'conflict' && typeof entry.result.server_version === 'number';

  async function run(label: string, f: () => Promise<unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      await f();
      setMsg({ kind: 'success', text: label });
      app.afterLocalWrite();
    } catch (e) {
      setMsg({ kind: 'error', text: describeSaveError(e).message });
    } finally {
      setBusy(false);
    }
  }

  const discard = () =>
    run('Cambio local descartado. Se conserva una copia en la cola como «descartado».', () => discardLocalChanges(store, entry.entity, entry.entity_id));

  const actions: React.ReactNode[] = [];

  if (entry.command === 'create_sale' || entry.command === 'create_expense') {
    const lines = (p.lines as Array<Record<string, unknown>> | undefined) ?? [];
    const first = lines[0] ?? {};
    const prefill = {
      occurred_on: isoToInput(String(p.occurred_on ?? '')),
      counterparty: String(p.counterparty_name ?? ''),
      contactId: (p.contact_id as string | undefined) ?? null,
      notes: String(p.notes ?? ''),
      productId: (first.product_id as string | undefined) ?? null,
      concept: String(first.concept ?? ''),
      quantity: String(first.quantity ?? '').replace(/\.?0+$/, '').replace('.', ','),
      unit: String(first.unit ?? 'kg'),
      price: String(first.unit_price_clp ?? '').split('.')[0] ?? '',
      amount: String(p.total_clp ?? ''),
      category: (p.category as string | undefined) ?? null,
      replacesReview: { entity: entry.entity, id: entry.entity_id },
    };
    actions.push(
      <Button
        key="fix"
        label="Corregir y guardar como nuevo registro"
        icon="pencil"
        variant="secondary"
        disabled={busy}
        onPress={() => nav.open('note', { name: entry.command === 'create_sale' ? 'sale' : 'expense', prefill })}
      />,
    );
  } else if (entry.command === 'create_settlement' && existsOnServer) {
    actions.push(
      <View key="rev" style={{ gap: space.sm }}>
        <P small>
          El servidor guardó este abono «en revisión» y no lo suma a los saldos. Para corregirlo, revérselo (y anota otro por el monto correcto si corresponde).
        </P>
        <Field label="Motivo de la reversa" value={reason} onChangeText={setReason} />
        <Button
          label="Revertir este abono"
          icon="undo-variant"
          variant="secondary"
          disabled={busy}
          onPress={() => run('Reversa guardada en este teléfono.', () => reverseSettlementCommand(store, { settlement_id: entry.entity_id, reason }, commandDeps))}
        />
      </View>,
    );
  } else if (entry.command === 'create_settlement') {
    actions.push(
      <Button
        key="fix"
        label="Anotar el cobro o pago de nuevo"
        icon="pencil"
        variant="secondary"
        disabled={busy}
        onPress={() => nav.open('note', { name: 'settlement', kind: (p.kind as 'receipt' | 'payment') ?? 'receipt', documentId: String(p.document_id ?? '') })}
      />,
    );
  } else if (entry.command === 'upsert_contact' && record) {
    const d = record.data as { name?: string; phone?: string | null; notes?: string | null };
    actions.push(
      <Button
        key="keep"
        label="Conservar mi versión (envío nuevo)"
        icon="account-check"
        variant="secondary"
        disabled={busy}
        onPress={() =>
          run('Tu versión se guardó como un cambio nuevo sobre la versión del servidor.', () =>
            upsertContactCommand(store, { id: entry.entity_id, name: d.name ?? '', phone: d.phone ?? null, notes: d.notes ?? null }, commandDeps),
          )
        }
      />,
    );
  } else if (entry.command === 'record_harvest') {
    actions.push(<Button key="fix" label="Anotar la cosecha de nuevo" icon="pencil" variant="secondary" disabled={busy} onPress={() => nav.open('note', { name: 'harvest' })} />);
  }

  return (
    <View style={{ gap: space.sm }}>
      {actions}
      <Button
        label={entry.command === 'upsert_contact' ? 'Usar la versión del servidor (descartar la mía)' : 'Descartar cambio local'}
        icon="delete-outline"
        variant="ghost"
        disabled={busy}
        onPress={discard}
      />
      {msg ? (
        <Notice kind={msg.kind} title={msg.kind === 'success' ? 'Listo' : 'No se pudo'}>
          {msg.text}
        </Notice>
      ) : null}
    </View>
  );
}
