'use client';
/**
 * Perfil comercial (RF19–RF21) por RPC (P-esc):
 *   upsert_supplier_profile { organization_id, …campos, base_version }  → VERSION_CONFLICT si cambió
 *   publish_supplier_profile / withdraw_supplier_profile (solo titular en esta UI)
 *   upsert_supplier_product { organization_id, id, product_id, variety, unit_codes, formats, declared_quality, status }
 *   upsert_availability_listing { organization_id, id, supplier_product_id, quantity, unit_code, kind, available_from, available_until, note }
 *   close_availability_listing(p_id)
 * Los id de productos y publicaciones se generan en el navegador (reintento idempotente).
 */
import { useId, useState, type FormEvent } from 'react';
import { UNITS, UNIT_CODES, defaultUuid } from '@hortinexo/domain';
import { Choice, Field, Fieldset, SelectInput, TextArea, TextInput } from '@/components/form';
import { RpcError, useRpcAction } from '@/components/feedback';
import { Alert, Button } from '@/components/ui';
import { getBrowserClient } from '@/lib/supabase/browser';
import {
  closeAvailabilityListing,
  publishSupplierProfile,
  upsertAvailabilityListing,
  upsertSupplierProduct,
  upsertSupplierProfile,
  withdrawSupplierProfile,
  type ProfileInput,
} from '@/lib/data/profile';
import { parseQuantityInput } from '@/lib/numbers';
import { LISTING_KIND_LABELS } from '@/lib/labels';

const EXPLAIN: Record<string, string> = {
  VERSION_CONFLICT: 'La ficha cambió desde que abriste esta página (otra persona la editó). Recarga la página, revisa y vuelve a guardar.',
  PROFILE_INCOMPLETE: 'Para publicar, la ficha necesita nombre comercial, región y comuna.',
  UNIT_MISMATCH: 'La unidad elegida no está entre las unidades del producto comercial.',
  FORBIDDEN: 'Tu rol no permite esta acción.',
};

function Saved({ show, text = 'Guardado.' }: { show: boolean; text?: string }) {
  return (
    <div aria-live="polite" className="empty:hidden">
      {show ? <Alert tone="success" title={text} live /> : null}
    </div>
  );
}

export function ProfileForm({ orgId, initial, version }: { orgId: string; initial: ProfileInput; version: number | null }) {
  const uid = useId();
  const rpc = useRpcAction<unknown>();
  const [v, setV] = useState<ProfileInput>(initial);
  const [submitted, setSubmitted] = useState(false);
  const [saved, setSaved] = useState(false);
  const set = <K extends keyof ProfileInput>(k: K, value: ProfileInput[K]) => {
    setSaved(false);
    setV((x) => ({ ...x, [k]: value }));
  };
  const nameError = !v.trade_name.trim() ? 'Indica el nombre comercial.' : undefined;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (nameError) return;
    const clean: ProfileInput = {
      ...v,
      trade_name: v.trade_name.trim(),
      description: v.description?.trim() || null,
      region: v.region?.trim() || null,
      comuna: v.comuna?.trim() || null,
      delivery_notes: v.delivery_notes?.trim() || null,
      capacity_note: v.capacity_note?.trim() || null,
    };
    const r = await rpc.run(() => upsertSupplierProfile(getBrowserClient(), orgId, clean, version));
    if (r?.ok) setSaved(true);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field id={`${uid}-tn`} label="Nombre comercial" required error={submitted ? nameError : undefined}>
          <TextInput id={`${uid}-tn`} value={v.trade_name} maxLength={120} onChange={(e) => set('trade_name', e.target.value)} error={submitted ? nameError : undefined} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id={`${uid}-rg`} label="Región">
            <TextInput id={`${uid}-rg`} value={v.region ?? ''} maxLength={80} onChange={(e) => set('region', e.target.value)} />
          </Field>
          <Field id={`${uid}-cm`} label="Comuna">
            <TextInput id={`${uid}-cm`} value={v.comuna ?? ''} maxLength={80} onChange={(e) => set('comuna', e.target.value)} />
          </Field>
        </div>
      </div>
      <Field id={`${uid}-ds`} label="Descripción" hint="Qué produces y cómo trabajas. No incluyas tu dirección exacta ni datos de clientes.">
        <TextArea id={`${uid}-ds`} value={v.description ?? ''} maxLength={2000} onChange={(e) => set('description', e.target.value)} hint />
      </Field>
      <Fieldset id={`${uid}-lg`} legend="Logística ofrecida">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Choice type="checkbox" label="Retiro en predio" description="La empresa retira." checked={v.offers_pickup} onChange={(e) => set('offers_pickup', e.target.checked)} />
          <Choice type="checkbox" label="Despacho" description="Tú entregas." checked={v.offers_delivery} onChange={(e) => set('offers_delivery', e.target.checked)} />
        </div>
      </Fieldset>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field id={`${uid}-dn`} label="Notas de despacho o retiro">
          <TextArea id={`${uid}-dn`} value={v.delivery_notes ?? ''} maxLength={500} onChange={(e) => set('delivery_notes', e.target.value)} />
        </Field>
        <Field id={`${uid}-cp`} label="Capacidad (declarada)" hint="Ej.: hasta 500 kg semanales en temporada.">
          <TextArea id={`${uid}-cp`} value={v.capacity_note ?? ''} maxLength={500} onChange={(e) => set('capacity_note', e.target.value)} hint />
        </Field>
      </div>
      <RpcError error={rpc.error} title="No se guardó la ficha" explain={EXPLAIN} />
      <Saved show={saved && !rpc.error} text="Ficha guardada." />
      <div>
        <Button type="submit" disabled={rpc.sending}>
          {rpc.sending ? 'Guardando…' : version === null ? 'Crear ficha (borrador)' : 'Guardar ficha'}
        </Button>
      </div>
    </form>
  );
}

export function PublishControls({ orgId, status }: { orgId: string; status: 'draft' | 'published' | 'withdrawn' }) {
  const rpc = useRpcAction<unknown>();
  const [confirming, setConfirming] = useState(false);
  const publish = () => rpc.run(() => publishSupplierProfile(getBrowserClient(), orgId));
  const withdraw = async () => {
    const r = await rpc.run(() => withdrawSupplierProfile(getBrowserClient(), orgId));
    if (r?.ok) setConfirming(false);
  };
  return (
    <div className="flex flex-col gap-3">
      <RpcError error={rpc.error} explain={EXPLAIN} />
      {status === 'published' ? (
        confirming ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-canvas p-3">
            <p className="w-full">
              Al retirarla, la ficha deja de aparecer en búsquedas y favoritos de las empresas. Los pedidos ya existentes conservan su
              historial.
            </p>
            <Button variant="danger" onClick={withdraw} disabled={rpc.sending}>
              {rpc.sending ? 'Retirando…' : 'Sí, retirar del directorio'}
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={rpc.sending}>
              Cancelar
            </Button>
          </div>
        ) : (
          <div>
            <Button variant="danger" onClick={() => setConfirming(true)}>
              Retirar del directorio
            </Button>
          </div>
        )
      ) : (
        <div>
          <Button onClick={publish} disabled={rpc.sending}>
            {rpc.sending ? 'Publicando…' : status === 'withdrawn' ? 'Volver a publicar' : 'Publicar en el directorio'}
          </Button>
        </div>
      )}
    </div>
  );
}

export interface ProductValues {
  id?: string;
  product_id: string;
  variety: string;
  unit_codes: string[];
  formats: string;
  declared_quality: string;
  status: 'active' | 'inactive';
}

export function SupplierProductForm({ orgId, products, initial, onDone }: { orgId: string; products: Array<{ id: string; name: string }>; initial?: ProductValues; onDone?: () => void }) {
  const uid = useId();
  const rpc = useRpcAction<unknown>();
  const [id, setId] = useState(() => initial?.id ?? defaultUuid());
  const [v, setV] = useState<ProductValues>(initial ?? { product_id: '', variety: '', unit_codes: ['kg'], formats: '', declared_quality: '', status: 'active' });
  const [submitted, setSubmitted] = useState(false);
  const errors = {
    product: v.product_id ? undefined : 'Elige el producto.',
    units: v.unit_codes.length ? undefined : 'Marca al menos una unidad de venta.',
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (errors.product || errors.units) return;
    const r = await rpc.run(() =>
      upsertSupplierProduct(getBrowserClient(), orgId, {
        id,
        product_id: v.product_id,
        variety: v.variety.trim() || null,
        unit_codes: v.unit_codes,
        formats: v.formats.trim() || null,
        declared_quality: v.declared_quality.trim() || null,
        status: v.status,
      }),
    );
    if (r?.ok) {
      if (!initial) {
        setId(defaultUuid());
        setV({ product_id: '', variety: '', unit_codes: ['kg'], formats: '', declared_quality: '', status: 'active' });
        setSubmitted(false);
      }
      onDone?.();
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field id={`${uid}-p`} label="Producto" required error={submitted ? errors.product : undefined}>
          <SelectInput id={`${uid}-p`} value={v.product_id} disabled={Boolean(initial)} onChange={(e) => setV({ ...v, product_id: e.target.value })} error={submitted ? errors.product : undefined}>
            <option value="">Elige un producto</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field id={`${uid}-v`} label="Variedad (opcional)">
          <TextInput id={`${uid}-v`} value={v.variety} maxLength={80} onChange={(e) => setV({ ...v, variety: e.target.value })} />
        </Field>
        <Field id={`${uid}-f`} label="Formatos (opcional)" hint="Ej.: cajón de 18 kg, malla de 25 kg.">
          <TextInput id={`${uid}-f`} value={v.formats} maxLength={300} onChange={(e) => setV({ ...v, formats: e.target.value })} hint />
        </Field>
        <Field id={`${uid}-q`} label="Calidad declarada (opcional)">
          <TextInput id={`${uid}-q`} value={v.declared_quality} maxLength={120} onChange={(e) => setV({ ...v, declared_quality: e.target.value })} />
        </Field>
      </div>
      <Fieldset id={`${uid}-u`} legend="Unidades de venta" hint="Sin conversión automática entre unidades." error={submitted ? errors.units : undefined}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {UNIT_CODES.map((u) => (
            <Choice
              key={u}
              type="checkbox"
              label={UNITS[u].name}
              checked={v.unit_codes.includes(u)}
              onChange={(e) => setV({ ...v, unit_codes: e.target.checked ? [...v.unit_codes, u] : v.unit_codes.filter((x) => x !== u) })}
            />
          ))}
        </div>
      </Fieldset>
      {initial ? (
        <Field id={`${uid}-s`} label="Estado">
          <SelectInput id={`${uid}-s`} value={v.status} onChange={(e) => setV({ ...v, status: e.target.value as ProductValues['status'] })}>
            <option value="active">Activo (visible si la ficha está publicada)</option>
            <option value="inactive">Inactivo (oculto)</option>
          </SelectInput>
        </Field>
      ) : null}
      <RpcError error={rpc.error} explain={EXPLAIN} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={rpc.sending}>
          {rpc.sending ? 'Guardando…' : initial ? 'Guardar producto' : 'Agregar producto'}
        </Button>
        {onDone && initial ? (
          <Button variant="ghost" onClick={onDone} disabled={rpc.sending}>
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function EditProductToggle({ orgId, products, initial }: { orgId: string; products: Array<{ id: string; name: string }>; initial: ProductValues }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Editar
      </Button>
    );
  }
  return (
    <div className="mt-2 w-full rounded-lg bg-canvas p-3">
      <SupplierProductForm orgId={orgId} products={products} initial={initial} onDone={() => setOpen(false)} />
    </div>
  );
}

export function ListingForm({
  orgId,
  supplierProducts,
  today,
}: {
  orgId: string;
  supplierProducts: Array<{ id: string; name: string; unit_codes: string[] }>;
  today: string;
}) {
  const uid = useId();
  const rpc = useRpcAction<unknown>();
  const [id, setId] = useState(() => defaultUuid());
  const [spId, setSpId] = useState(supplierProducts[0]?.id ?? '');
  const sp = supplierProducts.find((x) => x.id === spId);
  const [unit, setUnit] = useState(sp?.unit_codes[0] ?? 'kg');
  const [quantity, setQuantity] = useState('');
  const [kind, setKind] = useState<'in_stock' | 'expected'>('in_stock');
  const [from, setFrom] = useState(today);
  const [until, setUntil] = useState('');
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [saved, setSaved] = useState(false);

  const effectiveUnit = sp?.unit_codes.includes(unit) ? unit : (sp?.unit_codes[0] ?? unit);
  const q = parseQuantityInput(quantity, effectiveUnit);
  const errors = {
    sp: spId ? undefined : 'Elige el producto comercial.',
    quantity: q.ok ? undefined : q.message,
    until: until && from && until < from ? 'La fecha final no puede ser anterior a la inicial.' : undefined,
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setSaved(false);
    if (errors.sp || errors.quantity || errors.until || !q.ok) return;
    const r = await rpc.run(() =>
      upsertAvailabilityListing(getBrowserClient(), orgId, {
        id,
        supplier_product_id: spId,
        quantity: q.value,
        unit_code: effectiveUnit,
        kind,
        available_from: from || null,
        available_until: until || null,
        note: note.trim() || null,
      }),
    );
    if (r?.ok) {
      setId(defaultUuid());
      setQuantity('');
      setNote('');
      setSubmitted(false);
      setSaved(true);
    }
  }

  if (supplierProducts.length === 0) {
    return <p className="text-ink-muted">Primero agrega un producto comercial activo.</p>;
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <Fieldset id={`${uid}-k`} legend="Tipo de disponibilidad">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          <Choice
            name={`${uid}-kind`}
            label={LISTING_KIND_LABELS.in_stock}
            description="Producto ya cosechado que tienes para vender."
            checked={kind === 'in_stock'}
            onChange={() => setKind('in_stock')}
          />
          <Choice
            name={`${uid}-kind`}
            label={LISTING_KIND_LABELS.expected}
            description="Lo que esperas cosechar. Se muestra como estimación y no aumenta tu existencia."
            checked={kind === 'expected'}
            onChange={() => setKind('expected')}
          />
        </div>
      </Fieldset>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Field id={`${uid}-sp`} label="Producto comercial" required error={submitted ? errors.sp : undefined}>
          <SelectInput id={`${uid}-sp`} value={spId} onChange={(e) => setSpId(e.target.value)} error={submitted ? errors.sp : undefined}>
            {supplierProducts.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field id={`${uid}-q`} label="Cantidad" required error={submitted ? errors.quantity : undefined}>
          <TextInput id={`${uid}-q`} inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} error={submitted ? errors.quantity : undefined} />
        </Field>
        <Field id={`${uid}-u`} label="Unidad">
          <SelectInput id={`${uid}-u`} value={effectiveUnit} onChange={(e) => setUnit(e.target.value)}>
            {(sp?.unit_codes ?? []).map((u) => (
              <option key={u} value={u}>
                {UNITS[u as keyof typeof UNITS]?.name ?? u}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field id={`${uid}-f`} label="Disponible desde">
          <TextInput id={`${uid}-f`} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field id={`${uid}-t`} label="Disponible hasta (opcional)" hint="Sin fecha: vigente hasta que la cierres." error={submitted ? errors.until : undefined}>
          <TextInput id={`${uid}-t`} type="date" value={until} min={from} onChange={(e) => setUntil(e.target.value)} hint error={submitted ? errors.until : undefined} />
        </Field>
        <Field id={`${uid}-n`} label="Nota (opcional)">
          <TextInput id={`${uid}-n`} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <RpcError error={rpc.error} title="No se publicó la disponibilidad" explain={EXPLAIN} />
      <Saved show={saved && !rpc.error} text="Disponibilidad publicada." />
      <div>
        <Button type="submit" disabled={rpc.sending}>
          {rpc.sending ? 'Publicando…' : 'Publicar disponibilidad'}
        </Button>
      </div>
    </form>
  );
}

export function CloseListingButton({ listingId }: { listingId: string }) {
  const rpc = useRpcAction<unknown>();
  return (
    <div className="flex flex-col gap-1">
      <Button variant="secondary" onClick={() => rpc.run(() => closeAvailabilityListing(getBrowserClient(), listingId))} disabled={rpc.sending}>
        {rpc.sending ? 'Cerrando…' : 'Cerrar publicación'}
      </Button>
      <RpcError error={rpc.error} />
    </div>
  );
}
