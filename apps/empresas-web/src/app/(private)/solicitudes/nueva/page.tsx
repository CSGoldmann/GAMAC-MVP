import type { Metadata } from 'next';
import Link from 'next/link';
import { requireBuyer } from '@/lib/data/context';
import { listProducts } from '@/lib/data/catalog';
import { getSupplier } from '@/lib/data/suppliers';
import { getBuyerProfile } from '@/lib/data/account';
import { load } from '@/lib/data/load';
import { addDays, todayCL } from '@/lib/format';
import { REGIONS } from '@/lib/regions';
import { pickRequestDefaults, supplierUnitsByProduct } from '@/lib/request-defaults';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { ProductUnitFields } from '@/components/product-unit-fields';
import { LoadError, Notice, PageHeader } from '@/components/ui';
import { createRequestAction } from '../actions';

export const metadata: Metadata = { title: 'Nueva solicitud' };
export const dynamic = 'force-dynamic';

const FIELD_LABELS = {
  target: 'Proveedor',
  product_id: 'Producto',
  unit_code: 'Unidad',
  quantity: 'Cantidad',
  expires: 'Vencimiento',
  window: 'Ventana de entrega',
  destination_region: 'Región de destino',
  variety: 'Variedad',
  quality: 'Calidad',
  destination_comuna: 'Comuna de destino',
  payment_terms: 'Condiciones de pago',
  notes: 'Notas',
};

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { org } = await requireBuyer();
  const sp = await searchParams;
  const supplierId = typeof sp.proveedor === 'string' && /^[0-9a-f-]{36}$/i.test(sp.proveedor) ? sp.proveedor : null;

  const [productsRes, supplierRes, profileRes] = await Promise.all([
    load(() => listProducts()),
    supplierId ? load(() => getSupplier(supplierId)) : Promise.resolve(null),
    load(() => getBuyerProfile(org.organization_id)),
  ]);
  if (!productsRes.ok) return <LoadError message={productsRes.message} />;

  const supplier = supplierRes && supplierRes.ok ? supplierRes.data : null;
  const supplierUnavailable = supplierId !== null && !supplier;
  const direct = supplier !== null;
  const profile = profileRes.ok ? profileRes.data : null;
  const today = todayCL();
  const supplierUnits = supplierUnitsByProduct(supplier?.products ?? []);
  const { product: defaultProduct, unit: defaultUnit } = pickRequestDefaults({
    catalogIds: new Set(productsRes.data.map((p) => p.id)),
    supplierUnits,
    requestedProduct: typeof sp.producto === 'string' ? sp.producto : null,
  });

  return (
    <>
      <p className="mb-2 text-sm">
        <Link
          href={supplier ? `/proveedores/${supplier.supplier_profile_id}${defaultProduct ? `?producto=${defaultProduct}` : ''}` : '/solicitudes'}
          className="text-leaf"
        >
          ← Volver
        </Link>
      </p>
      <PageHeader
        title={direct ? `Solicitar cotización a ${supplier.trade_name}` : 'Nueva solicitud abierta'}
        description={
          direct
            ? 'Cotización dirigida: solo tu empresa y este proveedor podrán verla y responderla.'
            : 'Solicitud abierta: la verán los proveedores del directorio, que podrán enviarte ofertas.'
        }
      />

      {supplierUnavailable ? (
        <div className="mb-6">
          <Notice tone="warn" title="El proveedor no está disponible">
            La ficha fue retirada o no existe. Puedes crear una solicitud abierta con este formulario.
          </Notice>
        </div>
      ) : null}

      <div className="card max-w-3xl">
        <ActionForm
          action={createRequestAction}
          fieldLabels={FIELD_LABELS}
          className="space-y-6"
          submit={
            <>
              <SubmitButton name="intent" value="published" pendingText="Enviando…">
                {direct ? 'Enviar cotización al proveedor' : 'Publicar solicitud'}
              </SubmitButton>
              <SubmitButton name="intent" value="draft" variant="secondary" pendingText="Guardando…">
                Guardar como borrador
              </SubmitButton>
            </>
          }
        >
          <input type="hidden" name="id" value={crypto.randomUUID()} />
          <input type="hidden" name="audience" value={direct ? 'direct' : 'open'} />
          {direct ? <input type="hidden" name="target_supplier_profile_id" value={supplier.supplier_profile_id} /> : null}

          <fieldset className="space-y-4">
            <legend className="mb-2 text-lg font-bold">Qué necesitas</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <ProductUnitFields
                catalog={productsRes.data.map((p) => ({ id: p.id, name: p.name }))}
                supplierName={direct ? supplier.trade_name : null}
                supplierUnits={supplierUnits}
                defaultProduct={defaultProduct}
                defaultUnit={defaultUnit}
              />
              <div>
                <label htmlFor="quantity" className="field-label">
                  Cantidad <span aria-hidden="true">*</span>
                </label>
                <input id="quantity" name="quantity" required inputMode="decimal" className="input" aria-describedby="qty-hint" />
                <span id="qty-hint" className="field-hint mt-1">
                  Usa coma para decimales (solo kilos admiten decimales).
                </span>
              </div>
              <div>
                <label htmlFor="variety" className="field-label">
                  Variedad
                </label>
                <input id="variety" name="variety" maxLength={80} className="input" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="quality" className="field-label">
                  Calidad requerida
                </label>
                <input id="quality" name="quality" maxLength={120} className="input" placeholder="Ej.: primera, calibre mediano" />
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-4">
            <legend className="mb-2 text-lg font-bold">Entrega</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="destination_region" className="field-label">
                  Región de destino
                </label>
                <select id="destination_region" name="destination_region" defaultValue={profile?.region ?? org.region ?? ''} className="input">
                  <option value="">Sin indicar</option>
                  {REGIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="destination_comuna" className="field-label">
                  Comuna de destino
                </label>
                <input
                  id="destination_comuna"
                  name="destination_comuna"
                  maxLength={80}
                  defaultValue={profile?.comuna ?? org.comuna ?? ''}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="window_start" className="field-label">
                  Entregar desde
                </label>
                <input id="window_start" name="window_start" type="date" min={today} className="input" />
              </div>
              <div>
                <label htmlFor="window_end" className="field-label">
                  Entregar hasta
                </label>
                <input id="window_end" name="window_end" type="date" min={today} className="input" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="logistics" className="field-label">
                  Modalidad logística
                </label>
                <select id="logistics" name="logistics" defaultValue="either" className="input">
                  <option value="either">Retiro o despacho</option>
                  <option value="delivery">Despacho del proveedor</option>
                  <option value="pickup">Retiro por mi empresa</option>
                </select>
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-4">
            <legend className="mb-2 text-lg font-bold">Condiciones</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="expires_date" className="field-label">
                  Recibir ofertas hasta <span aria-hidden="true">*</span>
                </label>
                <input
                  id="expires_date"
                  name="expires_date"
                  type="date"
                  required
                  min={today}
                  max={addDays(today, 89)}
                  defaultValue={addDays(today, 7)}
                  className="input"
                  aria-describedby="expires-hint"
                />
                <span id="expires-hint" className="field-hint mt-1">
                  Máximo 90 días. Hora de Chile.
                </span>
              </div>
              <div>
                <label htmlFor="expires_time" className="field-label">
                  Hora límite
                </label>
                <input id="expires_time" name="expires_time" type="time" defaultValue="23:59" className="input" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="payment_terms" className="field-label">
                  Condiciones de pago
                </label>
                <input id="payment_terms" name="payment_terms" maxLength={300} className="input" placeholder="Ej.: transferencia a 30 días contra entrega" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="notes" className="field-label">
                  Notas para el proveedor
                </label>
                <textarea id="notes" name="notes" maxLength={1000} rows={3} className="input" />
              </div>
            </div>
          </fieldset>
          <p className="text-sm text-ink-2">
            <span aria-hidden="true">*</span> Campo obligatorio. Un borrador no es visible para proveedores hasta que lo envíes.
          </p>
        </ActionForm>
      </div>
    </>
  );
}
