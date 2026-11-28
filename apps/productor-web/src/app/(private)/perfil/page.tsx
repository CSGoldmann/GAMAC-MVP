import type { Metadata } from 'next';
import { requireProducer } from '@/lib/session';
import { getOwnProfile } from '@/lib/data/profile';
import { listProducts } from '@/lib/data/catalog';
import { formatDate, formatDateTime, qty, todayCL } from '@/lib/format';
import { LISTING_KIND_LABELS, PROFILE_STATUS_LABELS } from '@/lib/labels';
import { Alert, Card, DataTable, EmptyState, ErrorAlert, PageHeader, SectionTitle, StatusBadge, td, th } from '@/components/ui';
import { IconEye, IconEyeOff } from '@/components/icons';
import { CloseListingButton, EditProductToggle, ListingForm, ProfileForm, PublishControls, SupplierProductForm } from './profile-forms';

export const metadata: Metadata = { title: 'Perfil comercial' };

function Exposure() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div>
        <h3 className="mb-2 flex items-center gap-2 font-semibold">
          <IconEye size={18} className="text-leaf" /> Lo que ven las empresas compradoras
        </h3>
        <ul className="list-disc pl-5 text-sm">
          <li>Nombre comercial, descripción, región y comuna.</li>
          <li>Retiro/despacho, notas de logística y capacidad declarada.</li>
          <li>Productos comerciales activos (variedad, unidades, formatos, calidad declarada).</li>
          <li>Disponibilidad vigente, rotulada como existencia declarada o cosecha estimada.</li>
          <li>La nota «Información declarada por el proveedor; no verificada por la plataforma».</li>
        </ul>
      </div>
      <div>
        <h3 className="mb-2 flex items-center gap-2 font-semibold">
          <IconEyeOff size={18} className="text-tomato" /> Lo que nunca se expone
        </h3>
        <ul className="list-disc pl-5 text-sm">
          <li>Tu cuaderno: ventas, gastos, cobros, pagos, deudas y costos.</li>
          <li>Inventario real, reservas y movimientos.</li>
          <li>Tus contactos y clientes.</li>
          <li>Dirección exacta y datos de las personas de tu organización.</li>
        </ul>
      </div>
    </div>
  );
}

export default async function ProfilePage() {
  const s = await requireProducer();
  const orgId = s.org.organization_id;
  const [own, catalog] = await Promise.all([getOwnProfile(s.sb, orgId), listProducts(s.sb)]);
  if (!own.ok) return <ErrorAlert error={own.error} />;
  const { profile, products, listings } = own.data;
  const catalogOptions = catalog.ok ? catalog.data.map((p) => ({ id: p.id, name: p.name })) : [];
  const spName = new Map(products.map((p) => [p.id, `${p.products?.name ?? 'Producto'}${p.variety ? ` · ${p.variety}` : ''}`]));
  const activeSp = products.filter((p) => p.status === 'active').map((p) => ({ id: p.id, name: spName.get(p.id) ?? 'Producto', unit_codes: p.unit_codes }));
  const today = todayCL();
  const activeListings = listings.filter((l) => l.status === 'active');
  const closedListings = listings.filter((l) => l.status !== 'active').slice(0, 20);

  return (
    <>
      <PageHeader
        title="Perfil comercial"
        description="Tu ficha en el directorio empresarial de HortiNexo. Es opcional y la controlas tú: puedes publicarla o retirarla cuando quieras."
      />

      <Card className="mb-6">
        <SectionTitle>Qué se publica</SectionTitle>
        <Exposure />
      </Card>

      {profile ? (
        <Card className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">Estado de la ficha</h2>
              <p className="mt-1 flex flex-wrap items-center gap-2">
                <StatusBadge tone={profile.status === 'published' ? 'success' : 'neutral'} icon={profile.status === 'published' ? 'check' : 'info'}>
                  {PROFILE_STATUS_LABELS[profile.status]}
                </StatusBadge>
              </p>
              <p className="mt-1 text-sm text-ink-muted">
                {profile.status === 'published' && profile.published_at ? `Publicada el ${formatDateTime(profile.published_at)}. ` : ''}
                {profile.status === 'withdrawn' && profile.withdrawn_at ? `Retirada el ${formatDateTime(profile.withdrawn_at)}. ` : ''}
                Última actualización: {formatDateTime(profile.updated_at)} · versión {profile.version}.
              </p>
            </div>
            {s.isOwner ? (
              <PublishControls orgId={orgId} status={profile.status} />
            ) : (
              <p className="max-w-sm text-sm text-ink-muted">Publicar o retirar la ficha es una acción de la persona titular.</p>
            )}
          </div>
        </Card>
      ) : null}

      <Card className="mb-6">
        <SectionTitle>{profile ? 'Datos de la ficha' : 'Crear la ficha'}</SectionTitle>
        {!profile ? <p className="mb-3 text-ink-muted">Aún no tienes ficha. Se crea como borrador: nadie la ve hasta que la publiques.</p> : null}
        {s.canWrite ? (
          <ProfileForm
            orgId={orgId}
            version={profile?.version ?? null}
            initial={{
              trade_name: profile?.trade_name ?? s.org.name,
              description: profile?.description ?? '',
              region: profile?.region ?? s.org.region ?? '',
              comuna: profile?.comuna ?? s.org.comuna ?? '',
              offers_pickup: profile?.offers_pickup ?? false,
              offers_delivery: profile?.offers_delivery ?? false,
              delivery_notes: profile?.delivery_notes ?? '',
              capacity_note: profile?.capacity_note ?? '',
            }}
          />
        ) : profile ? (
          <p>
            <strong>{profile.trade_name}</strong> · {profile.region ?? '—'}, {profile.comuna ?? '—'}
            <br />
            {profile.description ?? ''}
          </p>
        ) : (
          <EmptyState title="Sin ficha comercial." />
        )}
      </Card>

      {profile ? (
        <>
          <section className="mb-6" aria-labelledby="productos">
            <SectionTitle id="productos">Productos comerciales</SectionTitle>
            {!catalog.ok ? <ErrorAlert error={catalog.error} title="No se pudo cargar el catálogo" /> : null}
            {products.length === 0 ? (
              <EmptyState title="Sin productos comerciales." />
            ) : (
              <ul className="mb-4 flex flex-col gap-3">
                {products.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-surface p-4">
                    <div>
                      <p className="font-semibold">{spName.get(p.id)}</p>
                      <p className="text-sm text-ink-muted">
                        Unidades: {p.unit_codes.join(', ')}
                        {p.formats ? ` · Formatos: ${p.formats}` : ''}
                        {p.declared_quality ? ` · Calidad declarada: ${p.declared_quality}` : ''}
                      </p>
                      <p className="text-xs text-ink-muted">Actualizado {formatDateTime(p.updated_at)}</p>
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <StatusBadge tone={p.status === 'active' ? 'success' : 'neutral'}>{p.status === 'active' ? 'Activo' : 'Inactivo'}</StatusBadge>
                      {s.canWrite ? (
                        <EditProductToggle
                          orgId={orgId}
                          products={catalogOptions}
                          initial={{
                            id: p.id,
                            product_id: p.product_id,
                            variety: p.variety ?? '',
                            unit_codes: p.unit_codes,
                            formats: p.formats ?? '',
                            declared_quality: p.declared_quality ?? '',
                            status: p.status,
                          }}
                        />
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {s.canWrite ? (
              <Card>
                <h3 className="mb-3 text-lg font-semibold">Agregar producto comercial</h3>
                <SupplierProductForm orgId={orgId} products={catalogOptions} />
              </Card>
            ) : null}
          </section>

          <section aria-labelledby="disponibilidad">
            <SectionTitle id="disponibilidad">Disponibilidad publicada</SectionTitle>
            <Alert tone="info" title="Existencia declarada ≠ cosecha estimada">
              «Existencia declarada» es producto que ya tienes. «Cosecha estimada» es una proyección: las empresas la ven como estimación y
              no se suma a tu inventario. Ninguna de las dos es una reserva ni un compromiso de venta.
            </Alert>
            <div className="mt-4">
              {activeListings.length === 0 ? (
                <EmptyState title="Sin disponibilidad vigente publicada." />
              ) : (
                <DataTable caption="Publicaciones de disponibilidad activas">
                  <thead>
                    <tr>
                      <th scope="col" className={th}>Producto</th>
                      <th scope="col" className={th}>Tipo</th>
                      <th scope="col" className={`${th} text-right`}>Cantidad</th>
                      <th scope="col" className={th}>Vigencia</th>
                      <th scope="col" className={th}>Actualizado</th>
                      {s.canWrite ? <th scope="col" className={th}>Acción</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {activeListings.map((l) => {
                      const expired = Boolean(l.available_until && l.available_until < today);
                      return (
                        <tr key={l.id}>
                          <td className={td}>
                            {spName.get(l.supplier_product_id) ?? '—'}
                            {l.note ? <span className="block text-sm text-ink-muted">{l.note}</span> : null}
                          </td>
                          <td className={td}>
                            <StatusBadge tone={l.kind === 'in_stock' ? 'success' : 'warning'} icon={l.kind === 'in_stock' ? 'check' : 'clock'}>
                              {LISTING_KIND_LABELS[l.kind]}
                            </StatusBadge>
                          </td>
                          <td className={`${td} text-right tabular-nums`}>{qty(l.quantity, l.unit_code)}</td>
                          <td className={td}>
                            Desde {formatDate(l.available_from)}
                            {l.available_until ? ` hasta ${formatDate(l.available_until)}` : ' (sin fecha de término)'}
                            {expired ? <span className="block font-semibold text-error">Vencida: ya no se muestra a las empresas.</span> : null}
                          </td>
                          <td className={td}>{formatDateTime(l.updated_at)}</td>
                          {s.canWrite ? (
                            <td className={td}>
                              <CloseListingButton listingId={l.id} />
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </DataTable>
              )}
            </div>
            {s.canWrite ? (
              <Card className="mt-4">
                <h3 className="mb-3 text-lg font-semibold">Publicar disponibilidad</h3>
                <ListingForm orgId={orgId} supplierProducts={activeSp} today={today} />
              </Card>
            ) : null}
            {closedListings.length > 0 ? (
              <details className="mt-4 rounded-xl border border-line bg-surface p-3">
                <summary className="min-h-11 py-2 font-semibold">Publicaciones cerradas ({closedListings.length})</summary>
                <ul className="mt-2 flex flex-col gap-1 text-sm">
                  {closedListings.map((l) => (
                    <li key={l.id}>
                      {spName.get(l.supplier_product_id) ?? '—'} · {LISTING_KIND_LABELS[l.kind]} · {qty(l.quantity, l.unit_code)} · cerrada{' '}
                      {formatDateTime(l.updated_at)}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>
        </>
      ) : null}
    </>
  );
}
