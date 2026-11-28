import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { UNITS, isUnitCode } from '@hortinexo/domain';
import { requireBuyer } from '@/lib/data/context';
import { getSupplier } from '@/lib/data/suppliers';
import { load } from '@/lib/data/load';
import { formatDate, formatDayCL, formatQty } from '@/lib/format';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { DefList, ListingKindBadge, LoadError, Notice, PageHeader } from '@/components/ui';
import { IconShield, IconStar } from '@/components/icons';
import { toggleFavoriteAction } from '../actions';

export const metadata: Metadata = { title: 'Ficha de proveedor' };
export const dynamic = 'force-dynamic';

const unitName = (u: string) => (isUnitCode(u) ? UNITS[u].name : u);

export default async function SupplierPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireBuyer();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const res = await load(() => getSupplier(id));
  if (!res.ok && res.code === 'NOT_FOUND') {
    // Ofertas, pedidos y favoritos conservan el id de proveedores que luego retiraron su ficha:
    // en vez de un 404 genérico se explica que ya no está en el directorio (sin datos del proveedor).
    return (
      <>
        <p className="mb-2 text-sm">
          <Link href="/proveedores" className="text-leaf">
            ← Volver a la búsqueda
          </Link>
        </p>
        <PageHeader title="Proveedor no disponible" />
        <Notice tone="warn" title="Ficha retirada del directorio">
          Este proveedor retiró su ficha del directorio o ya no existe, por lo que su información comercial no se
          muestra. Las ofertas y pedidos que ya tienes con él siguen visibles en tus solicitudes y pedidos.
        </Notice>
        <div className="mt-6 flex flex-wrap gap-2">
          <Link href="/solicitudes" className="btn btn-secondary">
            Ir a mis solicitudes
          </Link>
          <Link href="/proveedores" className="btn btn-secondary">
            Buscar otros proveedores
          </Link>
        </div>
      </>
    );
  }
  if (!res.ok) return <LoadError message={res.message} />;
  const s = res.data;
  // Producto que el comprador venía buscando: solo se arrastra si el proveedor lo ofrece.
  const filtered = typeof sp.producto === 'string' ? sp.producto : '';
  const filteredProduct = s.products.find((p) => p.product_id === filtered) ?? null;
  const quoteHref = (productId?: string) =>
    `/solicitudes/nueva?proveedor=${s.supplier_profile_id}${productId ? `&producto=${productId}` : ''}`;
  const verification = s.verification_note?.trim() || 'Información declarada por el proveedor; no verificada por la plataforma.';

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/proveedores" className="text-leaf">
          ← Volver a la búsqueda
        </Link>
      </p>
      <PageHeader
        title={s.trade_name}
        description={[s.comuna, s.region].filter(Boolean).join(', ') || 'Zona no informada'}
        actions={
          <>
            <Link href={quoteHref(filteredProduct?.product_id)} className="btn btn-primary">
              {filteredProduct
                ? `Solicitar cotización de ${filteredProduct.product_name.toLowerCase()}`
                : 'Solicitar cotización a este proveedor'}
            </Link>
            <ActionForm
              action={toggleFavoriteAction}
              className="flex flex-col gap-2"
              submit={
                <SubmitButton variant="secondary" pendingText="Guardando…">
                  <IconStar filled={s.is_favorite} />
                  {s.is_favorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}
                </SubmitButton>
              }
            >
              <input type="hidden" name="supplier_profile_id" value={s.supplier_profile_id} />
              <input type="hidden" name="favorite" value={s.is_favorite ? '0' : '1'} />
            </ActionForm>
          </>
        }
      />

      <div className="space-y-6">
        <Notice tone="info" title="Verificación">
          <p className="flex items-start gap-2">
            <IconShield className="mt-0.5 shrink-0" />
            <span>
              {verification} Una descripción no constituye certificación.
            </span>
          </p>
        </Notice>

        <section aria-labelledby="sobre" className="card space-y-4">
          <h2 id="sobre" className="text-xl font-bold">
            Sobre el proveedor
          </h2>
          {s.description ? <p className="whitespace-pre-line">{s.description}</p> : <p className="text-ink-2">Sin descripción.</p>}
          <DefList
            items={[
              ['Zona', [s.comuna, s.region].filter(Boolean).join(', ') || '—'],
              ['Retiro en predio', s.offers_pickup ? 'Sí' : 'No'],
              ['Despacho', s.offers_delivery ? 'Sí' : 'No'],
              ['Condiciones logísticas', s.delivery_notes || '—'],
              ['Capacidad declarada', s.capacity_note || '—'],
              ['Ficha actualizada', formatDayCL(s.updated_at)],
            ]}
          />
        </section>

        <section aria-labelledby="productos" className="card">
          <h2 id="productos" className="mb-3 text-xl font-bold">
            Productos
          </h2>
          {s.products.length === 0 ? (
            <p className="text-ink-2">El proveedor no tiene productos activos en su ficha.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <caption>Productos, formatos y calidad declarados por el proveedor</caption>
                <thead>
                  <tr>
                    <th scope="col">Producto</th>
                    <th scope="col">Variedad</th>
                    <th scope="col">Unidades</th>
                    <th scope="col">Formatos</th>
                    <th scope="col">Calidad declarada</th>
                    <th scope="col">Actualizado</th>
                    <th scope="col">
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {s.products.map((p) => (
                    <tr key={p.supplier_product_id}>
                      <th scope="row" className="font-semibold">
                        {p.product_name}
                      </th>
                      <td>{p.variety || '—'}</td>
                      <td>{p.unit_codes.map(unitName).join(', ') || '—'}</td>
                      <td>{p.formats || '—'}</td>
                      <td>{p.declared_quality || '—'}</td>
                      <td>{formatDayCL(p.updated_at)}</td>
                      <td>
                        <Link
                          href={quoteHref(p.product_id)}
                          className="btn btn-secondary whitespace-nowrap"
                          aria-label={`Cotizar ${p.product_name}${p.variety ? ` (${p.variety})` : ''}`}
                        >
                          Cotizar
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="disponibilidad" className="card">
          <h2 id="disponibilidad" className="mb-1 text-xl font-bold">
            Disponibilidad publicada
          </h2>
          <p className="mb-3 text-sm text-ink-2">
            Volúmenes que el proveedor eligió publicar. Una cosecha estimada es una proyección: no es stock garantizado.
            Confirma condiciones con una cotización.
          </p>
          {s.availability.length === 0 ? (
            <p className="font-semibold">Sin disponibilidad publicada</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <caption>Publicaciones vigentes</caption>
                <thead>
                  <tr>
                    <th scope="col">Producto</th>
                    <th scope="col">Cantidad</th>
                    <th scope="col">Vigencia</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Nota</th>
                    <th scope="col">Actualizado</th>
                  </tr>
                </thead>
                <tbody>
                  {s.availability.map((l) => (
                    <tr key={l.listing_id}>
                      <th scope="row" className="font-semibold">
                        {l.product_name}
                        {l.variety ? ` (${l.variety})` : ''}
                      </th>
                      <td className="whitespace-nowrap">{formatQty(l.quantity, l.unit_code)}</td>
                      <td>
                        Desde {formatDate(l.available_from)}
                        {l.available_until ? ` hasta ${formatDate(l.available_until)}` : ' (sin fecha de término)'}
                      </td>
                      <td>
                        <ListingKindBadge kind={l.kind} />
                      </td>
                      <td>{l.note || '—'}</td>
                      <td>{formatDayCL(l.updated_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <p className="text-sm text-ink-2">
          Esta ficha muestra solo información comercial publicada. El portal no tiene acceso a costos, gastos, deudas,
          inventario interno ni contactos privados del proveedor.
        </p>
      </div>
    </>
  );
}
