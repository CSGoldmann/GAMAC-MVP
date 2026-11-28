import type { Metadata } from 'next';
import Link from 'next/link';
import { requireBuyer } from '@/lib/data/context';
import { listSupplierFavorites } from '@/lib/data/suppliers';
import { load } from '@/lib/data/load';
import { formatDayCL } from '@/lib/format';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { EmptyState, LoadError, PageHeader } from '@/components/ui';
import { IconAlert, IconPin } from '@/components/icons';
import { toggleFavoriteAction } from '../proveedores/actions';

export const metadata: Metadata = { title: 'Favoritos' };
export const dynamic = 'force-dynamic';

function RemoveButton({ id }: { id: string }) {
  return (
    <ActionForm
      action={toggleFavoriteAction}
      className="flex flex-col gap-2"
      submit={
        <SubmitButton variant="secondary" pendingText="Quitando…">
          Quitar de favoritos
        </SubmitButton>
      }
    >
      <input type="hidden" name="supplier_profile_id" value={id} />
      <input type="hidden" name="favorite" value="0" />
    </ActionForm>
  );
}

export default async function FavoritesPage() {
  const { org } = await requireBuyer();
  const res = await load(() => listSupplierFavorites(org.organization_id));

  return (
    <>
      <PageHeader
        title="Proveedores favoritos"
        description="Lista privada de tu organización. Guardar un proveedor no te suscribe a publicidad."
        actions={
          <Link href="/proveedores" className="btn btn-secondary">
            Buscar proveedores
          </Link>
        }
      />
      {!res.ok ? (
        <LoadError message={res.message} />
      ) : res.data.length === 0 ? (
        <EmptyState title="Aún no guardas proveedores">Abre una ficha y usa «Guardar en favoritos».</EmptyState>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {res.data.map((f) =>
            f.available ? (
              <li key={f.supplier_profile_id} className="card flex flex-col gap-3">
                <h2 className="text-lg font-bold">
                  <Link href={`/proveedores/${f.supplier_profile_id}`} className="text-leaf">
                    {f.trade_name}
                  </Link>
                </h2>
                <p className="inline-flex items-center gap-1 text-sm text-ink-2">
                  <IconPin size={16} /> {[f.comuna, f.region].filter(Boolean).join(', ') || 'Zona no informada'}
                </p>
                <p className="font-semibold">{f.has_availability ? 'Con disponibilidad publicada' : 'Sin disponibilidad publicada'}</p>
                <p className="text-sm text-ink-2">
                  Guardado el {formatDayCL(f.favorited_at)} · ficha actualizada el {formatDayCL(f.updated_at)}
                </p>
                <div className="mt-auto flex flex-wrap gap-2">
                  <Link href={`/solicitudes/nueva?proveedor=${f.supplier_profile_id}`} className="btn btn-primary">
                    Solicitar cotización
                  </Link>
                  <RemoveButton id={f.supplier_profile_id} />
                </div>
              </li>
            ) : (
              <li key={f.supplier_profile_id} className="card flex flex-col gap-3 bg-canvas">
                <h2 className="inline-flex items-center gap-2 text-lg font-bold">
                  <IconAlert className="text-warn" /> No disponible
                </h2>
                <p>{f.message || 'Este proveedor ya no está disponible en el directorio.'}</p>
                <p className="text-sm text-ink-2">Guardado el {formatDayCL(f.favorited_at)}</p>
                <div className="mt-auto">
                  <RemoveButton id={f.supplier_profile_id} />
                </div>
              </li>
            ),
          )}
        </ul>
      )}
    </>
  );
}
