'use client';
/**
 * Movimientos de inventario por sync_push (D01, D08):
 *   record_harvest        { product_id, quantity, unit, occurred_on, quality?, lot_code? }
 *   record_stock_movement { product_id, kind: loss|adjustment_in|adjustment_out|return, quantity, unit, occurred_on, note? }
 */
import { useId, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { TEXT_LIMITS, UNITS, UNIT_CODES } from '@hortinexo/domain';
import { Field, SelectInput, TextInput } from '@/components/form';
import { ResultMessage } from '@/components/feedback';
import { Button, Card, SectionTitle } from '@/components/ui';
import { useSyncPush } from '@/components/use-sync-push';
import { parseQuantityInput } from '@/lib/numbers';
import { MOVEMENT_LABELS } from '@/lib/labels';

interface Option {
  id: string;
  name: string;
}

type Mode = 'harvest' | 'movement';
const MOVEMENT_KINDS = ['loss', 'adjustment_in', 'adjustment_out', 'return'] as const;

export function InventoryForm({ mode, products, today }: { mode: Mode; products: Option[]; today: string }) {
  const uid = useId();
  const router = useRouter();
  const push = useSyncPush();
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('kg');
  const [date, setDate] = useState(today);
  const [kind, setKind] = useState<(typeof MOVEMENT_KINDS)[number]>('loss');
  const [quality, setQuality] = useState('');
  const [lotCode, setLotCode] = useState('');
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const q = parseQuantityInput(quantity, unit);
  const errors = {
    product: productId ? undefined : 'Elige el producto.',
    quantity: q.ok ? undefined : q.message,
    date: date ? undefined : 'Indica la fecha.',
    quality: quality.length > TEXT_LIMITS.harvest_quality ? `Máximo ${TEXT_LIMITS.harvest_quality} caracteres.` : undefined,
    lot: lotCode.length > TEXT_LIMITS.lot_code ? `Máximo ${TEXT_LIMITS.lot_code} caracteres.` : undefined,
    note: note.length > TEXT_LIMITS.movement_note ? `Máximo ${TEXT_LIMITS.movement_note} caracteres.` : undefined,
  };
  const show = (m: string | undefined) => (submitted ? m : undefined);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || !q.ok) return;
    const r =
      mode === 'harvest'
        ? await push.send('record_harvest', {
            product_id: productId,
            quantity: q.value,
            unit,
            occurred_on: date,
            quality: quality.trim() || null,
            lot_code: lotCode.trim() || null,
          })
        : await push.send('record_stock_movement', { product_id: productId, kind, quantity: q.value, unit, occurred_on: date, note: note.trim() || null });
    if (r && (r.status === 'accepted' || r.status === 'duplicate')) {
      setQuantity('');
      setQuality('');
      setLotCode('');
      setNote('');
      setSubmitted(false);
      router.refresh();
    }
  }

  return (
    <Card>
      <SectionTitle>{mode === 'harvest' ? 'Registrar cosecha (entrada real)' : 'Registrar merma o ajuste'}</SectionTitle>
      <p className="mb-3 text-sm text-ink-muted">
        {mode === 'harvest'
          ? 'Solo lo efectivamente cosechado. Una cosecha estimada se publica en «Perfil comercial → Disponibilidad» y no suma existencia.'
          : 'Merma y ajustes de salida descuentan existencia; devoluciones y ajustes de entrada la aumentan.'}
      </p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id={`${uid}-p`} label="Producto" required error={show(errors.product)}>
            <SelectInput id={`${uid}-p`} value={productId} onChange={(e) => setProductId(e.target.value)} error={show(errors.product)}>
              <option value="">Elige un producto</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectInput>
          </Field>
          {mode === 'movement' ? (
            <Field id={`${uid}-k`} label="Tipo de movimiento" required>
              <SelectInput id={`${uid}-k`} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                {MOVEMENT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {MOVEMENT_LABELS[k]}
                  </option>
                ))}
              </SelectInput>
            </Field>
          ) : null}
          <Field id={`${uid}-q`} label="Cantidad" required error={show(errors.quantity)}>
            <TextInput id={`${uid}-q`} inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} error={show(errors.quantity)} />
          </Field>
          <Field id={`${uid}-u`} label="Unidad" hint="Sin conversión automática: cada unidad lleva su propio saldo.">
            <SelectInput id={`${uid}-u`} value={unit} onChange={(e) => setUnit(e.target.value)} hint>
              {UNIT_CODES.map((u) => (
                <option key={u} value={u}>
                  {UNITS[u].name} ({u})
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field id={`${uid}-d`} label="Fecha" required error={show(errors.date)}>
            <TextInput id={`${uid}-d`} type="date" value={date} onChange={(e) => setDate(e.target.value)} error={show(errors.date)} />
          </Field>
          {mode === 'harvest' ? (
            <>
              <Field id={`${uid}-ql`} label="Calidad (opcional)" error={show(errors.quality)}>
                <TextInput id={`${uid}-ql`} value={quality} maxLength={TEXT_LIMITS.harvest_quality} onChange={(e) => setQuality(e.target.value)} error={show(errors.quality)} />
              </Field>
              <Field id={`${uid}-l`} label="Código de lote (opcional)" error={show(errors.lot)}>
                <TextInput id={`${uid}-l`} value={lotCode} maxLength={TEXT_LIMITS.lot_code} onChange={(e) => setLotCode(e.target.value)} error={show(errors.lot)} />
              </Field>
            </>
          ) : (
            <Field id={`${uid}-n`} label="Nota (opcional)" error={show(errors.note)}>
              <TextInput id={`${uid}-n`} value={note} maxLength={TEXT_LIMITS.movement_note} onChange={(e) => setNote(e.target.value)} error={show(errors.note)} />
            </Field>
          )}
        </div>
        <ResultMessage view={push.view} />
        <div>
          <Button type="submit" disabled={push.sending}>
            {push.sending ? 'Enviando…' : mode === 'harvest' ? 'Registrar cosecha' : 'Registrar movimiento'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
