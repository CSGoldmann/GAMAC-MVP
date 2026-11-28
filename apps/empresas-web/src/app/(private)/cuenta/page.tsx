import type { Metadata } from 'next';
import { requireBuyer } from '@/lib/data/context';
import { getBuyerProfile } from '@/lib/data/account';
import { load } from '@/lib/data/load';
import { ROLE_LABELS, formatDateTime } from '@/lib/format';
import { REGIONS } from '@/lib/regions';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { DefList, LoadError, Notice, PageHeader } from '@/components/ui';
import { saveBuyerProfileAction } from './actions';

export const metadata: Metadata = { title: 'Cuenta empresarial' };
export const dynamic = 'force-dynamic';

const FIELD_LABELS = {
  trade_name: 'Nombre comercial',
  business_type: 'Rubro',
  region: 'Región',
  comuna: 'Comuna',
  contact_person: 'Responsable de compras',
  delivery_preferences: 'Preferencias de entrega',
};

export default async function AccountPage() {
  const { org, user } = await requireBuyer();
  const res = await load(() => getBuyerProfile(org.organization_id));
  const isAdmin = org.role === 'buyer_admin';

  return (
    <>
      <PageHeader
        title="Cuenta empresarial"
        description="Datos de tu empresa compradora. Los proveedores solo ven el nombre comercial en tus solicitudes y pedidos; el resto es privado de tu organización."
      />

      <div className="space-y-6">
        <section aria-labelledby="sesion" className="card space-y-3">
          <h2 id="sesion" className="text-xl font-bold">
            Tu acceso
          </h2>
          <DefList
            items={[
              ['Usuario', user.full_name || user.email || '—'],
              ['Correo', user.email || '—'],
              ['Organización', org.name],
              ['Rol', ROLE_LABELS[org.role] ?? org.role],
            ]}
          />
        </section>

        {!res.ok ? (
          <LoadError message={res.message} />
        ) : (
          <section aria-labelledby="perfil" className="card space-y-4">
            <div>
              <h2 id="perfil" className="text-xl font-bold">
                Perfil de la empresa
              </h2>
              <p className="text-sm text-ink-2">
                {res.data
                  ? `Última actualización: ${formatDateTime(res.data.updated_at)}.`
                  : 'Tu empresa aún no completa su perfil.'}{' '}
                No se solicita RUT en esta demostración.
              </p>
            </div>

            {!isAdmin ? (
              <>
                <Notice tone="info" title="Solo lectura">
                  Solo la administración de compras de tu empresa puede editar estos datos.
                </Notice>
                <DefList
                  items={[
                    ['Nombre comercial', res.data?.trade_name || org.name],
                    ['Rubro', res.data?.business_type || '—'],
                    ['Zona', [res.data?.comuna, res.data?.region].filter(Boolean).join(', ') || '—'],
                    ['Responsable de compras', res.data?.contact_person || '—'],
                    ['Preferencias de entrega', res.data?.delivery_preferences || '—'],
                  ]}
                />
              </>
            ) : (
              <ActionForm
                action={saveBuyerProfileAction}
                fieldLabels={FIELD_LABELS}
                className="space-y-4"
                submit={<SubmitButton pendingText="Guardando…">Guardar cambios</SubmitButton>}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="trade_name" className="field-label">
                      Nombre comercial <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id="trade_name"
                      name="trade_name"
                      required
                      maxLength={120}
                      autoComplete="organization"
                      defaultValue={res.data?.trade_name ?? org.name}
                      className="input"
                    />
                  </div>
                  <div>
                    <label htmlFor="business_type" className="field-label">
                      Rubro
                    </label>
                    <input
                      id="business_type"
                      name="business_type"
                      maxLength={80}
                      placeholder="Ej.: restaurante, distribuidora, casino"
                      defaultValue={res.data?.business_type ?? ''}
                      className="input"
                    />
                  </div>
                  <div>
                    <label htmlFor="contact_person" className="field-label">
                      Responsable de compras
                    </label>
                    <input
                      id="contact_person"
                      name="contact_person"
                      maxLength={120}
                      defaultValue={res.data?.contact_person ?? ''}
                      className="input"
                      aria-describedby="contact-hint"
                    />
                    <span id="contact-hint" className="field-hint mt-1">
                      Nombre o cargo; no se comparte con proveedores.
                    </span>
                  </div>
                  <div>
                    <label htmlFor="region" className="field-label">
                      Región
                    </label>
                    <select id="region" name="region" defaultValue={res.data?.region ?? org.region ?? ''} className="input">
                      <option value="">Sin indicar</option>
                      {REGIONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="comuna" className="field-label">
                      Comuna
                    </label>
                    <input
                      id="comuna"
                      name="comuna"
                      maxLength={80}
                      autoComplete="address-level2"
                      defaultValue={res.data?.comuna ?? org.comuna ?? ''}
                      className="input"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="delivery_preferences" className="field-label">
                      Preferencias de entrega
                    </label>
                    <textarea
                      id="delivery_preferences"
                      name="delivery_preferences"
                      rows={3}
                      maxLength={500}
                      placeholder="Ej.: recepción de lunes a viernes de 7:00 a 12:00, andén 2"
                      defaultValue={res.data?.delivery_preferences ?? ''}
                      className="input"
                    />
                  </div>
                </div>
                <p className="text-sm text-ink-2">
                  <span aria-hidden="true">*</span> Campo obligatorio. Dejar un campo vacío borra el valor guardado.
                </p>
              </ActionForm>
            )}
          </section>
        )}
      </div>
    </>
  );
}
