'use client';
/**
 * Formulario de venta / gasto multi-línea. Escribe por sync_push (create_sale | create_expense, D01)
 * con operation_id y entity_id generados en el navegador (doble envío idempotente: ver use-sync-push).
 * El total por línea se muestra como VISTA PREVIA con lineTotalClp del dominio; el servidor recalcula.
 */
import { useId, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  EXPENSE_CATEGORIES,
  RULES_LABEL,
  TEXT_LIMITS,
  UNITS,
  UNIT_CODES,
  formatCLP,
  lineTotalClp,
  suggestExpenseCategory,
  type CategorySuggestion,
} from '@hortinexo/domain';
import { Field, SelectInput, TextArea, TextInput } from '@/components/form';
import { ResultMessage } from '@/components/feedback';
import { Alert, Button, Card, SectionTitle } from '@/components/ui';
import { useSyncPush } from '@/components/use-sync-push';
import { parseQuantityInput, parseUnitPriceInput } from '@/lib/numbers';
import { TAX_LABELS } from '@/lib/labels';

export interface LineDraft {
  product_id: string;
  concept: string;
  quantity: string;
  unit: string;
  unit_price: string;
}

export interface DocumentFormInitial {
  replacesId: string;
  kind: 'sale' | 'expense';
  counterparty_name: string;
  contact_id: string;
  due_on: string;
  tax_treatment: 'included' | 'excluded' | 'not_specified';
  category: string;
  notes: string;
  lines: LineDraft[];
}

interface Option {
  id: string;
  name: string;
}

const EMPTY_LINE: LineDraft = { product_id: '', concept: '', quantity: '', unit: 'kg', unit_price: '' };
const MAX_LINES = 200;

interface LineCheck {
  quantity?: string;
  price?: string;
  item?: string;
  total: bigint | null;
  payload: Record<string, unknown> | null;
}

function checkLine(l: LineDraft): LineCheck {
  const out: LineCheck = { total: null, payload: null };
  if (!l.product_id && !l.concept.trim()) out.item = 'Elige un producto del catálogo o escribe un concepto.';
  if (l.concept.trim().length > TEXT_LIMITS.line_concept) out.item = `El concepto admite hasta ${TEXT_LIMITS.line_concept} caracteres.`;
  const q = parseQuantityInput(l.quantity, l.unit);
  if (!q.ok) out.quantity = q.message;
  const p = parseUnitPriceInput(l.unit_price);
  if (!p.ok) out.price = p.message;
  if (q.ok && p.ok) {
    try {
      out.total = lineTotalClp(q.value, p.value);
    } catch {
      out.total = null;
    }
    if (!out.item && out.total !== null) {
      out.payload = {
        product_id: l.product_id || null,
        concept: l.concept.trim() || null,
        quantity: q.value,
        unit: l.unit,
        unit_price_clp: p.value,
        line_total_clp: Number(out.total),
      };
    }
  }
  return out;
}

export function DocumentForm({
  kind,
  today,
  products,
  contacts,
  initial,
}: {
  kind: 'sale' | 'expense';
  today: string;
  products: Option[];
  contacts: Option[];
  initial?: DocumentFormInitial;
}) {
  const uid = useId();
  const router = useRouter();
  const push = useSyncPush();
  const isSale = kind === 'sale';

  const [occurredOn, setOccurredOn] = useState(today);
  const [dueOn, setDueOn] = useState(initial?.due_on ?? '');
  const [contactId, setContactId] = useState(initial?.contact_id ?? '');
  const [counterparty, setCounterparty] = useState(initial?.counterparty_name ?? '');
  const [tax, setTax] = useState<DocumentFormInitial['tax_treatment']>(initial?.tax_treatment ?? 'not_specified');
  const [category, setCategory] = useState(initial?.category ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [lines, setLines] = useState<LineDraft[]>(initial?.lines.length ? initial.lines : [{ ...EMPTY_LINE }]);
  const [submitted, setSubmitted] = useState(false);
  const [suggestion, setSuggestion] = useState<CategorySuggestion | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  const checks = useMemo(() => lines.map(checkLine), [lines]);
  const previewTotal = checks.every((c) => c.total !== null) ? checks.reduce((a, c) => a + (c.total ?? 0n), 0n) : null;

  const formErrors: Record<string, string | undefined> = {
    occurredOn: occurredOn ? undefined : 'Indica la fecha de la operación.',
    dueOn: dueOn && occurredOn && dueOn < occurredOn ? 'El vencimiento no puede ser anterior a la fecha de operación.' : undefined,
    counterparty: counterparty.length > TEXT_LIMITS.counterparty_name ? `Máximo ${TEXT_LIMITS.counterparty_name} caracteres.` : undefined,
    notes: notes.length > TEXT_LIMITS.notes ? `Máximo ${TEXT_LIMITS.notes} caracteres.` : undefined,
    category: !isSale && !category ? 'Elige la categoría del gasto (obligatoria).' : undefined,
    total: previewTotal !== null && previewTotal <= 0n ? 'El total del documento debe ser mayor que cero.' : undefined,
  };
  const hasErrors = Object.values(formErrors).some(Boolean) || checks.some((c) => !c.payload);
  const show = (msg: string | undefined) => (submitted ? msg : undefined);

  function updateLine(i: number, patch: Partial<LineDraft>) {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  function suggest() {
    const text = [notes, ...lines.map((l) => l.concept)].join(' ');
    const s = suggestExpenseCategory(text);
    setSuggestion(s);
    if (s.category && !category) setCategory(s.category);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (hasErrors || push.sending) return;
    const payload: Record<string, unknown> = {
      occurred_on: occurredOn,
      due_on: dueOn || null,
      contact_id: contactId || null,
      counterparty_name: counterparty.trim() || (contactId ? contacts.find((c) => c.id === contactId)?.name ?? null : null),
      tax_treatment: tax,
      source: 'web',
      notes: notes.trim() || null,
      total_clp: previewTotal !== null ? Number(previewTotal) : undefined,
      lines: checks.map((c) => c.payload),
    };
    if (!isSale) payload.category = category;
    if (initial?.replacesId) payload.replaces_id = initial.replacesId;
    const r = await push.send(isSale ? 'create_sale' : 'create_expense', payload);
    if (r && (r.status === 'accepted' || r.status === 'duplicate')) {
      setSavedId(r.entity_id ?? null);
      router.refresh();
    }
  }

  function resetForm() {
    setDueOn('');
    setContactId('');
    setCounterparty('');
    setTax('not_specified');
    setCategory('');
    setNotes('');
    setLines([{ ...EMPTY_LINE }]);
    setSubmitted(false);
    setSuggestion(null);
    setSavedId(null);
    push.reset();
  }

  if (savedId) {
    return (
      <div className="flex flex-col gap-4">
        <ResultMessage view={push.view} />
        <div className="flex flex-wrap gap-2">
          <Link href={`/registros/${savedId}`} className="inline-flex min-h-11 items-center rounded-lg bg-leaf px-4 py-2 font-semibold text-white no-underline hover:bg-leaf-hover">
            Ver el documento
          </Link>
          {!initial ? (
            <Button variant="secondary" onClick={resetForm}>
              {isSale ? 'Registrar otra venta' : 'Registrar otro gasto'}
            </Button>
          ) : null}
          <Link href="/registros" className="inline-flex min-h-11 items-center px-2 font-semibold underline">
            Volver a la lista
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {initial ? (
        <Alert tone="info" title="Documento sustituto">
          Reemplaza a un documento revertido. Se copiaron sus datos como punto de partida: corrige lo necesario.
        </Alert>
      ) : null}

      <Card>
        <SectionTitle>Datos generales</SectionTitle>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field id={`${uid}-date`} label="Fecha de la operación" required error={show(formErrors.occurredOn)}>
            <TextInput id={`${uid}-date`} type="date" value={occurredOn} max="2100-12-31" onChange={(e) => setOccurredOn(e.target.value)} error={show(formErrors.occurredOn)} required />
          </Field>
          <Field
            id={`${uid}-due`}
            label="Vencimiento (opcional)"
            hint={isSale ? 'Fecha en que esperas cobrar.' : 'Fecha en que debes pagar.'}
            error={show(formErrors.dueOn)}
          >
            <TextInput id={`${uid}-due`} type="date" value={dueOn} min={occurredOn} onChange={(e) => setDueOn(e.target.value)} hint error={show(formErrors.dueOn)} />
          </Field>
          <Field id={`${uid}-contact`} label={isSale ? 'Cliente (contacto privado)' : 'Proveedor (contacto privado)'} hint="Opcional. Tus contactos nunca se publican.">
            <SelectInput id={`${uid}-contact`} value={contactId} onChange={(e) => setContactId(e.target.value)} hint>
              <option value="">Sin contacto</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field id={`${uid}-cp`} label="Nombre de la contraparte (opcional)" hint="Texto libre si no está entre tus contactos." error={show(formErrors.counterparty)}>
            <TextInput id={`${uid}-cp`} value={counterparty} maxLength={TEXT_LIMITS.counterparty_name} onChange={(e) => setCounterparty(e.target.value)} hint error={show(formErrors.counterparty)} />
          </Field>
          <Field id={`${uid}-tax`} label="Impuestos">
            <SelectInput id={`${uid}-tax`} value={tax} onChange={(e) => setTax(e.target.value as DocumentFormInitial['tax_treatment'])}>
              {(['not_specified', 'included', 'excluded'] as const).map((t) => (
                <option key={t} value={t}>
                  {TAX_LABELS[t]}
                </option>
              ))}
            </SelectInput>
          </Field>
          {!isSale ? (
            <div className="flex flex-col gap-2">
              <Field id={`${uid}-cat`} label="Categoría del gasto" required error={show(formErrors.category)}>
                <SelectInput id={`${uid}-cat`} value={category} onChange={(e) => setCategory(e.target.value)} error={show(formErrors.category)} required>
                  <option value="">Elige una categoría</option>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Button variant="secondary" onClick={suggest}>
                Sugerir categoría según el concepto
              </Button>
              {suggestion ? (
                <div aria-live="polite">
                  <Alert tone={suggestion.category ? 'info' : 'warning'} title={RULES_LABEL}>
                    {suggestion.message} No es inteligencia artificial: es un diccionario de palabras clave.
                  </Alert>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="mt-4">
          <Field id={`${uid}-notes`} label="Notas (opcional)" error={show(formErrors.notes)}>
            <TextArea id={`${uid}-notes`} value={notes} maxLength={TEXT_LIMITS.notes} onChange={(e) => setNotes(e.target.value)} error={show(formErrors.notes)} />
          </Field>
        </div>
      </Card>

      <Card>
        <SectionTitle>Líneas</SectionTitle>
        <p className="mb-4 text-sm text-ink-muted">
          Cada línea lleva un producto del catálogo o un concepto libre. Cantidades con coma decimal (ej.: 12,5). El precio es por la
          unidad elegida; no hay conversión automática entre unidades.
        </p>
        <ol className="flex flex-col gap-4">
          {lines.map((l, i) => {
            const c = checks[i]!;
            const base = `${uid}-l${i}`;
            return (
              <li key={i} className="rounded-lg border border-line p-3">
                <fieldset>
                  <legend className="mb-2 font-semibold">Línea {i + 1}</legend>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
                    <Field id={`${base}-p`} label="Producto del catálogo" className="xl:col-span-1">
                      <SelectInput id={`${base}-p`} value={l.product_id} onChange={(e) => updateLine(i, { product_id: e.target.value })}>
                        <option value="">— Sin producto (concepto libre) —</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </SelectInput>
                    </Field>
                    <Field id={`${base}-c`} label={l.product_id ? 'Detalle (opcional)' : 'Concepto'} error={show(c.item)} className="xl:col-span-1">
                      <TextInput
                        id={`${base}-c`}
                        value={l.concept}
                        maxLength={TEXT_LIMITS.line_concept}
                        placeholder={isSale ? 'Ej.: tomate primera' : 'Ej.: fertilizante foliar'}
                        onChange={(e) => updateLine(i, { concept: e.target.value })}
                        error={show(c.item)}
                      />
                    </Field>
                    <Field id={`${base}-q`} label="Cantidad" error={show(c.quantity)}>
                      <TextInput id={`${base}-q`} inputMode="decimal" value={l.quantity} onChange={(e) => updateLine(i, { quantity: e.target.value })} error={show(c.quantity)} />
                    </Field>
                    <Field id={`${base}-u`} label="Unidad">
                      <SelectInput id={`${base}-u`} value={l.unit} onChange={(e) => updateLine(i, { unit: e.target.value })}>
                        {UNIT_CODES.map((u) => (
                          <option key={u} value={u}>
                            {UNITS[u].name} ({u})
                          </option>
                        ))}
                      </SelectInput>
                    </Field>
                    <Field id={`${base}-pr`} label={`Precio por ${UNITS[l.unit as keyof typeof UNITS]?.name ?? l.unit} ($)`} error={show(c.price)}>
                      <TextInput id={`${base}-pr`} inputMode="decimal" value={l.unit_price} onChange={(e) => updateLine(i, { unit_price: e.target.value })} error={show(c.price)} />
                    </Field>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-ink">
                      Total de la línea (vista previa):{' '}
                      <strong className="tabular-nums">{c.total !== null ? formatCLP(c.total) : '—'}</strong>
                    </p>
                    {lines.length > 1 ? (
                      <Button variant="danger" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label={`Quitar línea ${i + 1}`}>
                        Quitar línea
                      </Button>
                    ) : null}
                  </div>
                </fieldset>
              </li>
            );
          })}
        </ol>
        <div className="mt-4">
          <Button variant="secondary" disabled={lines.length >= MAX_LINES} onClick={() => setLines((ls) => [...ls, { ...EMPTY_LINE, unit: ls[ls.length - 1]?.unit ?? 'kg' }])}>
            Agregar línea
          </Button>
        </div>
      </Card>

      <Card>
        <p className="text-lg">
          Total del documento (vista previa): <strong className="tabular-nums">{previewTotal !== null ? formatCLP(previewTotal) : '—'}</strong>
        </p>
        <p className="text-sm text-ink-muted">Cada línea se redondea al peso (mitad hacia arriba). El servidor recalcula y guarda el total definitivo.</p>
        {show(formErrors.total) ? <p className="mt-2 font-semibold text-error">{formErrors.total}</p> : null}
        {submitted && hasErrors ? (
          <div className="mt-3">
            <Alert tone="error" title="Revisa los campos marcados antes de guardar." />
          </div>
        ) : null}
        <div className="mt-4 flex flex-col gap-3">
          <ResultMessage view={push.view} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={push.sending} aria-disabled={push.sending}>
              {push.sending ? 'Enviando…' : isSale ? 'Guardar venta' : 'Guardar gasto'}
            </Button>
            <Link href="/registros" className="inline-flex min-h-11 items-center px-2 font-semibold underline">
              Cancelar
            </Link>
          </div>
        </div>
      </Card>
    </form>
  );
}
