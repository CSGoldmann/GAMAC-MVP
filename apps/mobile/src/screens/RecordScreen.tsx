import React, { useState } from 'react';
import { View } from 'react-native';
import { COMMAND_LABELS, ReviewActions } from '../components/ReviewActions';
import { BackButton, Button, Card, Field, H2, Notice, P, Row, Screen, StatusBadge, Title } from '../components/ui';
import {
  documentBalance,
  effectiveData,
  expenseCategoryLabel,
  formatCLP,
  formatQuantity,
  reverseDocumentCommand,
  reverseSettlementCommand,
  unitLabel,
  type FinanceDocument,
  type FinanceSettlement,
  type LocalRecord,
} from '../domain';
import { describeSaveError } from '../lib/commandErrors';
import { formatDate, formatDateTime } from '../lib/dates';
import { METHOD_OPTIONS } from '../lib/forms';
import { KIND_LABELS, counterpartyLabel, linesOf, type DocData, type LocalSnapshot, type SettlementData } from '../lib/localData';
import { commandDeps } from '../lib/uuid';
import { useApp } from '../state/AppContext';
import { useSnapshot } from '../state/hooks';
import { useNav } from '../state/nav';
import { space } from '../theme';

function findRecord(snap: LocalSnapshot, entity: string, id: string): LocalRecord | null {
  const lists: Record<string, LocalRecord[]> = {
    financial_documents: snap.documents as unknown as LocalRecord[],
    settlements: snap.settlements as unknown as LocalRecord[],
    harvest_lots: snap.harvests,
    contacts: snap.contacts as unknown as LocalRecord[],
    stock_movements: snap.movements,
  };
  return lists[entity]?.find((r) => r.id === id) ?? null;
}

function qty(q: unknown): string {
  try {
    return formatQuantity(String(q ?? ''));
  } catch {
    return String(q ?? '');
  }
}

const methodLabel = (m: unknown) => METHOD_OPTIONS.find((o) => o.value === m)?.label ?? String(m ?? '—');

export function RecordScreen({ entity, id }: { entity: string; id: string }) {
  const app = useApp();
  const nav = useNav();
  const { snap } = useSnapshot();
  const [reason, setReason] = useState('');
  const [reverseOpen, setReverseOpen] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!snap) {
    return (
      <Screen>
        <BackButton onPress={nav.pop} />
        <P muted>Cargando…</P>
      </Screen>
    );
  }
  const record = findRecord(snap, entity, id);
  if (!record) {
    return (
      <Screen>
        <BackButton onPress={nav.pop} />
        <Notice kind="info" title="Registro no disponible">
          Este registro ya no está en el teléfono (puede haberse descartado).
        </Notice>
      </Screen>
    );
  }

  const reviewEntry = record.review ? snap.outbox.find((e) => e.operation_id === record.review!.operation_id) ?? null : null;
  const pendingEntries = snap.outbox.filter((e) => record.pending_operation_ids.includes(e.operation_id) && e.status === 'pending');

  async function runReverse() {
    const store = app.storage?.store;
    if (!store) return;
    setBusy(true);
    setMsg(null);
    try {
      if (entity === 'financial_documents') await reverseDocumentCommand(store, { document_id: id, reason: reason.trim() }, commandDeps);
      else await reverseSettlementCommand(store, { settlement_id: id, reason: reason.trim() }, commandDeps);
      setMsg({ kind: 'success', text: 'Reversa guardada en este teléfono. El registro original se conserva marcado como revertido.' });
      setReverseOpen(false);
      setReason('');
      app.afterLocalWrite();
    } catch (e) {
      setMsg({ kind: 'error', text: describeSaveError(e).message });
    } finally {
      setBusy(false);
    }
  }

  let title = 'Registro';
  let body: React.ReactNode = null;
  let canReverse = false;
  let settleAction: React.ReactNode = null;

  if (entity === 'financial_documents') {
    const d = record.data as DocData;
    const reversal = d.document_role === 'reversal';
    title = reversal ? `Reversa de ${d.kind === 'sale' ? 'venta' : 'gasto'}` : KIND_LABELS[d.kind];
    const eff = effectiveData(record as LocalRecord<DocData>);
    const settlements = snap.settlements.map((r) => effectiveData(r)).filter((x): x is SettlementData => Boolean(x));
    const bal = eff && !reversal && eff.status === 'confirmed' ? documentBalance(eff as unknown as FinanceDocument, settlements as unknown as FinanceSettlement[]) : null;
    canReverse = d.status === 'confirmed' && !reversal && record.sync_status !== 'needs_review';
    body = (
      <Card>
        <Row label="Fecha" value={formatDate(d.occurred_on)} />
        <Row label={d.kind === 'sale' ? 'Cliente' : 'Proveedor'} value={counterpartyLabel(snap, d) ?? '—'} />
        {d.kind === 'expense' && d.category ? <Row label="Categoría" value={expenseCategoryLabel(d.category)} /> : null}
        {linesOf(snap, d).map((l, i) => (
          <Row
            key={i}
            label={`${snap.productName(l.product_id) ?? l.concept ?? 'Línea'} · ${qty(l.quantity)} ${unitLabel(l.unit, l.quantity)} × ${formatCLP(Math.round(Number(l.unit_price_clp)))}`}
            value={formatCLP(l.line_total_clp)}
          />
        ))}
        <Row label="Total" value={formatCLP(d.total_clp)} strong />
        {d.due_on ? <Row label="Vencimiento" value={formatDate(d.due_on)} /> : null}
        <Row label="Situación" value={d.status === 'reversed' ? 'Revertido (no suma)' : reversal ? 'Reversa' : 'Vigente'} />
        {bal ? (
          <>
            <Row label={d.kind === 'sale' ? 'Cobrado' : 'Pagado'} value={formatCLP(bal.applied_clp)} />
            {bal.in_review_clp > 0 ? <Row label="Abonos en revisión (no suman)" value={formatCLP(bal.in_review_clp)} /> : null}
            <Row label={d.kind === 'sale' ? 'Por cobrar' : 'Por pagar'} value={formatCLP(bal.balance_clp)} strong />
          </>
        ) : null}
        {d.notes ? <P small>{`Notas: ${d.notes}`}</P> : null}
        {d.source === 'order' ? <P small muted>Venta generada por un pedido completado.</P> : null}
      </Card>
    );
    if (bal && bal.balance_clp > 0 && record.sync_status !== 'needs_review') {
      settleAction = (
        <Button
          label={d.kind === 'sale' ? 'Registrar cobro' : 'Registrar pago'}
          icon="cash-plus"
          onPress={() => nav.push({ name: 'settlement', kind: d.kind === 'sale' ? 'receipt' : 'payment', documentId: d.id })}
        />
      );
    }
  } else if (entity === 'settlements') {
    const s = record.data as SettlementData;
    title = s.reverses_id ? `Reversa de ${s.kind === 'receipt' ? 'cobro' : 'pago'}` : s.kind === 'receipt' ? 'Cobro' : 'Pago';
    const doc = snap.documents.find((x) => x.id === s.document_id);
    canReverse = (s.status === 'applied' || s.status === 'in_review') && !s.reverses_id && record.sync_status !== 'needs_review';
    body = (
      <Card>
        <Row label="Fecha" value={formatDate(s.occurred_on)} />
        <Row label="Monto" value={formatCLP(s.amount_clp)} strong />
        <Row label="Medio" value={methodLabel(s.method)} />
        <Row label="Situación" value={s.status === 'applied' ? 'Aplicado' : s.status === 'in_review' ? 'En revisión (no suma al saldo)' : 'Revertido'} />
        {doc ? <Row label={doc.data.kind === 'sale' ? 'Venta' : 'Gasto'} value={`${formatDate(doc.data.occurred_on)} · ${formatCLP(doc.data.total_clp)}`} /> : null}
        {doc ? <Button label="Ver documento" variant="ghost" icon="file-document-outline" onPress={() => nav.push({ name: 'record', entity: 'financial_documents', id: doc.id })} /> : null}
      </Card>
    );
  } else if (entity === 'harvest_lots') {
    const h = record.data as Record<string, unknown>;
    title = 'Cosecha';
    body = (
      <Card>
        <Row label="Producto" value={snap.productName(h.product_id as string) ?? '—'} />
        <Row label="Cantidad" value={`${qty(h.quantity)} ${unitLabel(String(h.unit_code ?? ''), String(h.quantity ?? ''))}`} strong />
        <Row label="Fecha" value={formatDate(h.harvested_on as string)} />
        {h.quality ? <Row label="Calidad" value={String(h.quality)} /> : null}
        {h.lot_code ? <Row label="Lote" value={String(h.lot_code)} /> : null}
        <P small muted>{app.inventoryEnabled ? 'Con inventario activo, suma a la existencia cuando el servidor la confirma.' : 'Sin inventario activo: es un registro de cosecha, no existencia.'}</P>
      </Card>
    );
  } else if (entity === 'contacts') {
    const c = record.data as Record<string, unknown>;
    title = 'Contacto';
    body = (
      <Card>
        <Row label="Nombre" value={String(c.name ?? '—')} strong />
        {c.phone ? <Row label="Teléfono" value={String(c.phone)} /> : null}
        {c.notes ? <P small>{String(c.notes)}</P> : null}
      </Card>
    );
  }

  return (
    <Screen>
      <BackButton onPress={nav.pop} />
      <Title>{title}</Title>
      <StatusBadge status={record.sync_status} describe />
      {record.review ? (
        <Notice kind="error" title="Requiere revisión">
          {`${record.review.message}${record.review.code ? ` (código ${record.review.code})` : ''}`}
        </Notice>
      ) : null}
      {body}
      {settleAction}

      {pendingEntries.length > 0 ? (
        <Card>
          <H2>Envíos pendientes</H2>
          {pendingEntries.map((e) => (
            <View key={e.operation_id} style={{ gap: 2 }}>
              <P small>{`${COMMAND_LABELS[e.command] ?? e.command} · intentos: ${e.attempts}${e.next_attempt_at ? ` · próximo: ${formatDateTime(e.next_attempt_at)}` : ''}`}</P>
              {e.last_error ? <P small muted>{e.last_error.message}</P> : null}
            </View>
          ))}
        </Card>
      ) : null}

      {reviewEntry ? (
        <Card>
          <H2>Qué puedes hacer</H2>
          <P small muted>La entrada original se conserva. Corregir crea un registro NUEVO; descartar quita el cambio local.</P>
          <ReviewActions entry={reviewEntry} record={record} />
        </Card>
      ) : null}

      {canReverse ? (
        <Card>
          <H2>Corregir</H2>
          <P small muted>
            {entity === 'financial_documents'
              ? 'Los documentos no se borran: se revierten (queda la reversa y el original como «revertido»). Si tiene cobros o pagos, revierte esos primero.'
              : 'Los cobros y pagos no se borran: se revierten.'}
          </P>
          {reverseOpen ? (
            <View style={{ gap: space.sm }}>
              <Field label="Motivo de la reversa" value={reason} onChangeText={setReason} placeholder="Ej.: monto mal escrito" maxLength={500} />
              <Button label="Guardar reversa" variant="danger" icon="undo-variant" loading={busy} disabled={!reason.trim()} onPress={() => void runReverse()} />
              <Button label="Cancelar" variant="ghost" onPress={() => setReverseOpen(false)} />
            </View>
          ) : (
            <Button label="Revertir este registro" variant="secondary" icon="undo-variant" onPress={() => setReverseOpen(true)} />
          )}
        </Card>
      ) : null}
      {msg ? (
        <Notice kind={msg.kind} title={msg.kind === 'success' ? 'Listo' : 'No se pudo'}>
          {msg.text}
        </Notice>
      ) : null}
      <P small muted>{`Última modificación en el teléfono: ${formatDateTime(record.updated_at_local)}`}</P>
    </Screen>
  );
}
