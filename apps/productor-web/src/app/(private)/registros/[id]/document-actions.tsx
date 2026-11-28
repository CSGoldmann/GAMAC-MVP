'use client';
/**
 * Acciones del detalle de un documento, todas por sync_push (D01):
 *   create_settlement { document_id, kind, occurred_on, amount_clp, method, notes }
 *   reverse_document  { document_id, reason, occurred_on }   → SETTLEMENTS_PENDING explicado
 *   reverse_settlement { settlement_id, reason }              → también descarta un abono en revisión
 */
import { useId, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { TEXT_LIMITS, formatCLP } from '@hortinexo/domain';
import { Field, SelectInput, TextArea, TextInput } from '@/components/form';
import { ResultMessage } from '@/components/feedback';
import { Alert, Button, Card, SectionTitle } from '@/components/ui';
import { useSyncPush } from '@/components/use-sync-push';
import { parseAmountInput } from '@/lib/numbers';
import { METHOD_LABELS } from '@/lib/labels';

function isDone(status: string | undefined): boolean {
  return status === 'accepted' || status === 'duplicate';
}

export function SettlementForm({
  documentId,
  kind,
  balanceClp,
  today,
  minDate,
}: {
  documentId: string;
  kind: 'sale' | 'expense';
  balanceClp: number;
  today: string;
  minDate: string;
}) {
  const uid = useId();
  const router = useRouter();
  const push = useSyncPush();
  const isSale = kind === 'sale';
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today < minDate ? minDate : today);
  const [method, setMethod] = useState<'cash' | 'transfer' | 'other'>('transfer');
  const [notes, setNotes] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const parsed = parseAmountInput(amount);
  const amountError = !amount.trim() ? 'Ingresa el monto.' : !parsed.ok ? parsed.message : parsed.value <= 0 ? 'El monto debe ser mayor que cero.' : undefined;
  const dateError = !date ? 'Indica la fecha.' : undefined;
  const notesError = notes.length > TEXT_LIMITS.settlement_notes ? `Máximo ${TEXT_LIMITS.settlement_notes} caracteres.` : undefined;
  const exceeds = parsed.ok && parsed.value > balanceClp;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (amountError || dateError || notesError || !parsed.ok) return;
    const r = await push.send('create_settlement', {
      document_id: documentId,
      kind: isSale ? 'receipt' : 'payment',
      occurred_on: date,
      amount_clp: parsed.value,
      method,
      notes: notes.trim() || null,
    });
    if (r && (isDone(r.status) || r.status === 'conflict')) {
      setAmount('');
      setNotes('');
      setSubmitted(false);
      router.refresh();
    }
  }

  return (
    <Card>
      <SectionTitle>{isSale ? 'Registrar cobro' : 'Registrar pago'}</SectionTitle>
      <p className="mb-3 text-sm text-ink-muted">
        Saldo pendiente: <strong className="text-ink">{formatCLP(balanceClp)}</strong>. Se permiten abonos parciales. Si el monto supera el
        saldo, el servidor lo guarda «en revisión» y no lo suma.
      </p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id={`${uid}-amt`} label="Monto en pesos" required hint="Ej.: 35.000 o 35 mil" error={submitted ? amountError : undefined}>
            <TextInput id={`${uid}-amt`} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} hint error={submitted ? amountError : undefined} />
          </Field>
          <Field id={`${uid}-date`} label="Fecha" required error={submitted ? dateError : undefined}>
            <TextInput id={`${uid}-date`} type="date" min={minDate} value={date} onChange={(e) => setDate(e.target.value)} error={submitted ? dateError : undefined} />
          </Field>
          <Field id={`${uid}-m`} label="Medio">
            <SelectInput id={`${uid}-m`} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
              {(['transfer', 'cash', 'other'] as const).map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABELS[m]}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field id={`${uid}-n`} label="Notas (opcional)" error={notesError}>
            <TextInput id={`${uid}-n`} value={notes} maxLength={TEXT_LIMITS.settlement_notes} onChange={(e) => setNotes(e.target.value)} error={notesError} />
          </Field>
        </div>
        {exceeds ? (
          <Alert tone="warning" title="El monto supera el saldo pendiente">
            Si lo envías, quedará «Requiere revisión» y no descontará el saldo hasta que lo resuelvas.
          </Alert>
        ) : null}
        <ResultMessage view={push.view}>
          {push.result?.status === 'conflict' ? (
            <p>
              <Link href="/revision" className="underline">
                Ir a «Requiere revisión»
              </Link>
            </p>
          ) : null}
        </ResultMessage>
        <div>
          <Button type="submit" disabled={push.sending}>
            {push.sending ? 'Enviando…' : isSale ? 'Registrar cobro' : 'Registrar pago'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function ReverseDocumentForm({
  documentId,
  kind,
  pendingSettlements,
  today,
}: {
  documentId: string;
  kind: 'sale' | 'expense';
  pendingSettlements: number;
  today: string;
}) {
  const uid = useId();
  const router = useRouter();
  const push = useSyncPush();
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [done, setDone] = useState(false);
  const reasonError = !reason.trim() ? 'Indica el motivo de la reversa.' : reason.length > TEXT_LIMITS.reason ? `Máximo ${TEXT_LIMITS.reason} caracteres.` : undefined;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (reasonError) return;
    const r = await push.send('reverse_document', { document_id: documentId, reason: reason.trim(), occurred_on: today });
    if (r && isDone(r.status)) {
      setDone(true);
      router.refresh();
    }
  }

  return (
    <Card>
      <SectionTitle>Reversar {kind === 'sale' ? 'la venta' : 'el gasto'}</SectionTitle>
      <p className="mb-3 text-sm text-ink-muted">
        Un documento confirmado no se edita ni se borra: se anula con una reversa (queda el historial) y, si hace falta, se registra un
        documento sustituto con los datos correctos.
      </p>
      {pendingSettlements > 0 ? (
        <div className="mb-3">
          <Alert tone="warning" title={`Tiene ${pendingSettlements} ${kind === 'sale' ? 'cobro(s)' : 'pago(s)'} vigente(s) o en revisión`}>
            Primero reversa cada abono en la lista de arriba; luego podrás reversar el documento.
          </Alert>
        </div>
      ) : null}
      {done ? (
        <div className="flex flex-col gap-3">
          <ResultMessage view={push.view} />
          <p>
            <Link href={`/registros/nuevo?reemplaza=${documentId}`} className="font-semibold underline">
              Crear el documento sustituto
            </Link>
          </p>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
          <Field id={`${uid}-r`} label="Motivo" required error={submitted ? reasonError : undefined}>
            <TextArea id={`${uid}-r`} value={reason} maxLength={TEXT_LIMITS.reason} onChange={(e) => setReason(e.target.value)} error={submitted ? reasonError : undefined} />
          </Field>
          <ResultMessage view={push.view} />
          <div>
            <Button type="submit" variant="danger" disabled={push.sending}>
              {push.sending ? 'Enviando…' : 'Reversar documento'}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

export function ReverseSettlementForm({ settlementId, inReview }: { settlementId: string; inReview: boolean }) {
  const uid = useId();
  const router = useRouter();
  const push = useSyncPush();
  const [openForm, setOpenForm] = useState(false);
  const [reason, setReason] = useState(inReview ? 'Abono en revisión descartado' : '');
  const [submitted, setSubmitted] = useState(false);
  const reasonError = !reason.trim() ? 'Indica el motivo.' : reason.length > TEXT_LIMITS.reason ? `Máximo ${TEXT_LIMITS.reason} caracteres.` : undefined;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (reasonError) return;
    const r = await push.send('reverse_settlement', { settlement_id: settlementId, reason: reason.trim() });
    if (r && isDone(r.status)) router.refresh();
  }

  if (!openForm) {
    return (
      <div className="flex flex-col gap-2">
        <ResultMessage view={push.view} />
        <div>
          <Button variant="secondary" onClick={() => setOpenForm(true)} aria-expanded={false} aria-controls={`${uid}-form`}>
            {inReview ? 'Descartar abono en revisión' : 'Reversar este abono'}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form id={`${uid}-form`} onSubmit={onSubmit} noValidate className="flex flex-col gap-2 rounded-lg bg-canvas p-3">
      <Field id={`${uid}-r`} label="Motivo" required error={submitted ? reasonError : undefined}>
        <TextInput id={`${uid}-r`} value={reason} maxLength={TEXT_LIMITS.reason} onChange={(e) => setReason(e.target.value)} error={submitted ? reasonError : undefined} />
      </Field>
      <ResultMessage view={push.view} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="danger" disabled={push.sending}>
          {push.sending ? 'Enviando…' : inReview ? 'Descartar abono' : 'Confirmar reversa del abono'}
        </Button>
        <Button variant="ghost" onClick={() => setOpenForm(false)} disabled={push.sending}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
