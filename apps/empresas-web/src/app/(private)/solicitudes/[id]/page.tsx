import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canTransition, statusLabel, unitLabel } from '@hortinexo/domain';
import { requireBuyer } from '@/lib/data/context';
import { listOffersForRequest } from '@/lib/data/requests';
import { load } from '@/lib/data/load';
import { compareOffers } from '@/lib/compare';
import {
  LOGISTICS_LABELS,
  TAX_LABELS,
  formatDate,
  formatDateTime,
  formatMoney,
  formatQty,
  formatUnitPrice,
} from '@/lib/format';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { DefList, LoadError, Notice, PageHeader, StatusBadge } from '@/components/ui';
import { IconAlert } from '@/components/icons';
import { cancelRequestAction, publishRequestAction, selectOfferAction } from '../actions';

export const metadata: Metadata = { title: 'Solicitud' };
export const dynamic = 'force-dynamic';

export default async function RequestDetailPage({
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
  const res = await load(() => listOffersForRequest(id));
  if (!res.ok && res.code === 'NOT_FOUND') notFound();
  if (!res.ok) return <LoadError message={res.message} />;
  if (res.data.viewer !== 'buyer') notFound();

  const r = res.data.request;
  const { rows, warnings, requestOpen } = compareOffers(r, res.data.items);
  const canCancel = canTransition('request', r.status, 'cancelled');
  const isDraft = r.status === 'draft';

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/solicitudes" className="text-leaf">
          ← Todas las solicitudes
        </Link>
      </p>
      <PageHeader
        title={`${r.product_name}${r.variety ? ` · ${r.variety}` : ''} — ${formatQty(r.quantity, r.unit_code)}`}
        description={
          r.audience === 'direct'
            ? `Cotización dirigida a ${r.target_supplier_trade_name ?? 'un proveedor'}: solo tu empresa y ese proveedor la ven.`
            : 'Solicitud abierta a los proveedores del directorio.'
        }
        actions={<StatusBadge machine="request" status={r.status} />}
      />

      {sp.creada === '1' ? (
        <div className="mb-6">
          <Notice tone="ok" role="status" title={isDraft ? 'Borrador guardado' : 'Solicitud enviada'}>
            {isDraft ? 'Los proveedores no la verán hasta que la envíes.' : 'Te avisaremos aquí cuando lleguen ofertas.'}
          </Notice>
        </div>
      ) : null}

      <div className="space-y-6">
        <section aria-labelledby="detalle" className="card space-y-4">
          <h2 id="detalle" className="text-xl font-bold">
            Detalle
          </h2>
          <DefList
            items={[
              ['Cantidad solicitada', formatQty(r.quantity, r.unit_code)],
              ['Cantidad pendiente', formatQty(r.remaining_quantity, r.unit_code)],
              ['Calidad', r.quality || '—'],
              ['Destino', [r.destination_comuna, r.destination_region].filter(Boolean).join(', ') || '—'],
              [
                'Ventana de entrega',
                r.window_start || r.window_end ? `${formatDate(r.window_start)} a ${formatDate(r.window_end)}` : '—',
              ],
              ['Logística', LOGISTICS_LABELS[r.logistics] ?? r.logistics],
              ['Condiciones de pago', r.payment_terms || '—'],
              ['Recibe ofertas hasta', formatDateTime(r.expires_at)],
              ['Creada', formatDateTime(r.created_at)],
              ['Notas', r.notes || '—'],
            ]}
          />
          {isDraft || canCancel ? (
            <div className="flex flex-col gap-4 border-t border-line pt-4 sm:flex-row sm:items-start">
              {isDraft ? (
                <ActionForm
                  action={publishRequestAction}
                  className="space-y-2"
                  submit={<SubmitButton pendingText="Enviando…">Enviar solicitud</SubmitButton>}
                >
                  <input type="hidden" name="request_id" value={r.id} />
                </ActionForm>
              ) : null}
              {canCancel ? (
                <details className="rounded-lg border border-line p-3">
                  <summary className="inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-err">
                    Cancelar solicitud
                  </summary>
                  <ActionForm
                    action={cancelRequestAction}
                    className="mt-3 space-y-3"
                    submit={
                      <SubmitButton variant="danger" pendingText="Cancelando…">
                        Confirmar cancelación
                      </SubmitButton>
                    }
                  >
                    <input type="hidden" name="request_id" value={r.id} />
                    <p>Las ofertas pendientes quedarán como no seleccionadas. Los pedidos ya creados no se cancelan.</p>
                    <label className="flex items-center gap-3 font-semibold">
                      <input type="checkbox" name="confirm" value="1" className="h-6 w-6 accent-leaf" />
                      Entiendo y quiero cancelar esta solicitud
                    </label>
                  </ActionForm>
                </details>
              ) : null}
            </div>
          ) : null}
        </section>

        <section aria-labelledby="ofertas" className="card space-y-4">
          <div>
            <h2 id="ofertas" className="text-xl font-bold">
              Comparar ofertas
            </h2>
            <p className="text-sm text-ink-2">
              Precios y condiciones informados por cada proveedor. HortiNexo no recomienda ofertas: revisa las advertencias
              antes de elegir.
            </p>
          </div>

          {rows.length === 0 ? (
            <Notice tone="info">
              {isDraft ? 'Envía la solicitud para empezar a recibir ofertas.' : 'Aún no hay ofertas para esta solicitud.'}
            </Notice>
          ) : (
            <>
              {warnings.length ? (
                <Notice tone="warn" title="Condiciones no comparables">
                  <ul className="list-disc space-y-1 pl-5">
                    {warnings.map((w) => (
                      <li key={w.message}>{w.message}</li>
                    ))}
                  </ul>
                </Notice>
              ) : (
                <Notice tone="info">{res.data.comparison_note}</Notice>
              )}
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-labelledby="ofertas">
                <table className="data-table min-w-[960px]">
                  <caption>
                    Ofertas recibidas, ordenadas por precio unitario. Total estimado solo cuando la unidad coincide con la
                    solicitud ({unitLabel(r.unit_code)}).
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Proveedor</th>
                      <th scope="col">Precio unitario</th>
                      <th scope="col">Cantidad</th>
                      <th scope="col">Total estimado</th>
                      <th scope="col">Calidad</th>
                      <th scope="col">Entrega</th>
                      <th scope="col">Vigencia</th>
                      <th scope="col">Transporte</th>
                      <th scope="col">Impuestos</th>
                      <th scope="col">Estado</th>
                      <th scope="col">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ offer: o, expired, sameUnitAsRequest, selectable, blockedReason }) => (
                      <tr key={o.id} className={expired ? 'bg-canvas text-ink-2' : undefined}>
                        <th scope="row" className="font-semibold">
                          {o.supplier_profile_id && o.supplier_available !== false ? (
                            <Link href={`/proveedores/${o.supplier_profile_id}`} className="text-leaf">
                              {o.supplier_trade_name ?? 'Proveedor'}
                            </Link>
                          ) : (
                            (o.supplier_trade_name ?? 'Proveedor')
                          )}
                          {o.supplier_available === false ? (
                            <p className="mt-1 text-sm font-normal text-ink-2">Proveedor retirado del directorio</p>
                          ) : null}
                          {o.terms ? <p className="mt-1 text-sm font-normal text-ink-2">{o.terms}</p> : null}
                        </th>
                        <td className="whitespace-nowrap">{formatUnitPrice(o.unit_price_clp, o.unit_code)}</td>
                        <td className="whitespace-nowrap">{formatQty(o.quantity, o.unit_code)}</td>
                        <td className="whitespace-nowrap">
                          {sameUnitAsRequest ? (
                            formatMoney(o.total_clp)
                          ) : (
                            <span className="inline-flex items-center gap-1 text-warn-ink">
                              <IconAlert size={16} /> No comparable
                            </span>
                          )}
                        </td>
                        <td>{o.quality || '—'}</td>
                        <td className="whitespace-nowrap">{formatDate(o.delivery_date)}</td>
                        <td>
                          {o.valid_until ? formatDateTime(o.valid_until) : 'Sin fecha'}
                          {expired ? (
                            <span className="mt-1 flex items-center gap-1 font-semibold text-warn-ink">
                              <IconAlert size={16} /> Vencida
                            </span>
                          ) : null}
                        </td>
                        <td>{o.includes_transport ? 'Incluido' : 'No incluido'}</td>
                        <td>{TAX_LABELS[o.tax_treatment] ?? o.tax_treatment}</td>
                        <td>
                          <StatusBadge machine="offer" status={expired ? 'expired' : o.status} />
                        </td>
                        <td className="min-w-[200px]">
                          {selectable ? (
                            <ActionForm
                              action={selectOfferAction}
                              className="space-y-2"
                              submit={<SubmitButton pendingText="Seleccionando…">Seleccionar oferta</SubmitButton>}
                            >
                              <input type="hidden" name="offer_id" value={o.id} />
                              <label htmlFor={`h-${o.id}`} className="block text-sm font-semibold">
                                Plazo para que el proveedor confirme
                              </label>
                              <select id={`h-${o.id}`} name="confirm_hours" defaultValue="48" className="input">
                                <option value="24">24 horas</option>
                                <option value="48">48 horas</option>
                                <option value="72">72 horas</option>
                                <option value="168">7 días</option>
                              </select>
                            </ActionForm>
                          ) : (
                            <span className="text-sm text-ink-2">{blockedReason}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {requestOpen ? (
                <p className="text-sm text-ink-2">
                  Al seleccionar se crea un pedido en estado «{statusLabel('order', 'awaiting_supplier')}». El acuerdo
                  queda firme solo cuando el proveedor lo confirma dentro del plazo.
                </p>
              ) : null}
            </>
          )}
        </section>
      </div>
    </>
  );
}
