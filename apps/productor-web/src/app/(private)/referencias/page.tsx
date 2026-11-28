import type { Metadata } from 'next';
import { requireProducer } from '@/lib/session';
import { getOdepaStatus, listBatches, listMarkets, listObservations, type BatchRow } from '@/lib/data/odepa';
import { listProducts } from '@/lib/data/catalog';
import { dateParam, isUuid, str, type SearchParams } from '@/lib/params';
import { formatDate, formatDateTime, unitPrice } from '@/lib/format';
import { Alert, Card, DataTable, EmptyState, ErrorAlert, PageHeader, SectionTitle, buttonClass, inputClass, td, th } from '@/components/ui';

export const metadata: Metadata = { title: 'Referencias ODEPA' };

function Attribution({ batch }: { batch: Pick<BatchRow, 'license' | 'license_url' | 'source_url'> | null }) {
  return (
    <p className="text-sm">
      Fuente: <strong>ODEPA</strong> (Oficina de Estudios y Políticas Agrarias, Ministerio de Agricultura de Chile), «Precios mayoristas de
      frutas y hortalizas», datos abiertos. Licencia{' '}
      {batch?.license_url ? (
        <a href={batch.license_url} className="underline" rel="noopener noreferrer" target="_blank">
          {batch.license}
        </a>
      ) : (
        <a href="https://creativecommons.org/licenses/by/4.0/deed.es" className="underline" rel="noopener noreferrer" target="_blank">
          {batch?.license ?? 'Creative Commons Atribución (CC BY)'}
        </a>
      )}
      . Datos reutilizados con atribución; HortiNexo no los modifica salvo la normalización documentada.{' '}
      {batch?.source_url ? (
        <a href={batch.source_url} className="underline" rel="noopener noreferrer" target="_blank">
          Archivo de origen
        </a>
      ) : null}
    </p>
  );
}

export default async function ReferencesPage({ searchParams }: { searchParams: SearchParams }) {
  const s = await requireProducer();
  const sp = await searchParams;
  const productId = str(sp.producto);
  const market = str(sp.mercado);
  const from = dateParam(sp.desde);
  const to = dateParam(sp.hasta);

  const [status, batches, products, markets] = await Promise.all([getOdepaStatus(s.sb), listBatches(s.sb), listProducts(s.sb), listMarkets(s.sb)]);
  const hasBatches = batches.ok && batches.data.length > 0;
  const obs = hasBatches ? await listObservations(s.sb, { productId: isUuid(productId) ? productId : undefined, market, from, to }) : null;
  const latest = status.ok ? status.data.latest_batch : batches.ok ? (batches.data[0] ?? null) : null;

  return (
    <>
      <PageHeader
        title="Referencias de precios ODEPA"
        description="Precios observados en mercados mayoristas, importados desde los datos abiertos de ODEPA con su fecha y origen. Son una referencia, no un precio sugerido ni un precio en predio."
      />
      <Alert tone="warning" title="Antes de comparar">
        <ul className="list-disc pl-5">
          <li>Son precios <strong>mayoristas</strong> de un mercado y día específicos: no equivalen al precio en predio ni al de venta directa.</li>
          <li>La unidad de comercialización de ODEPA (p. ej. «$/caja 18 kilos») se muestra tal cual: <strong>no se convierte</strong> a tus unidades.</li>
          <li>Compara solo misma variedad, calidad y unidad. Revisa la fecha de observación: los precios cambian a diario.</li>
        </ul>
      </Alert>

      {!batches.ok ? (
        <div className="mt-4">
          <ErrorAlert error={batches.error} />
        </div>
      ) : !hasBatches ? (
        <div className="mt-6">
          <EmptyState title="Sin referencias importadas">
            Aún no se ha importado un archivo de ODEPA en este entorno. No se muestran precios estimados ni inventados.
          </EmptyState>
        </div>
      ) : (
        <>
          <Card className="mt-4">
            <SectionTitle>Última importación</SectionTitle>
            {latest ? (
              <p>
                Archivo <strong>{latest.file_name}</strong> descargado el {formatDateTime(latest.downloaded_at)}
                {latest.observed_from || latest.observed_to ? `, observaciones del ${formatDate(latest.observed_from)} al ${formatDate(latest.observed_to)}` : ''}.
                {status.ok && status.data.latest_observed_on ? ` Observación más reciente: ${formatDate(status.data.latest_observed_on)}.` : ''}
              </p>
            ) : null}
            {status.ok && status.data.import_in_progress ? (
              <div className="mt-2">
                <Alert tone="info" title="Hay una actualización en curso">
                  Se está cargando un archivo nuevo por partes ({status.data.import_in_progress.parts_done} de {status.data.import_in_progress.parts}). Hasta que termine se muestran los datos de la versión anterior.
                </Alert>
              </div>
            ) : null}
            {status.ok && (status.data.last_check_outcome === 'download_failed' || status.data.last_check_outcome === 'checksum_mismatch') ? (
              <div className="mt-2">
                <Alert tone="warning" title="La última revisión de ODEPA falló">
                  {status.data.last_check_at ? `Revisión del ${formatDateTime(status.data.last_check_at)}: ` : ''}no se pudo descargar o verificar un archivo nuevo. Se siguen mostrando los datos de la última versión válida; revisa su fecha.
                </Alert>
              </div>
            ) : null}
            {status.ok && status.data.rejected_imports_since_latest > 0 ? (
              <div className="mt-2">
                <Alert tone="warning" title="Una importación posterior fue rechazada">
                  Se siguen mostrando los datos de la última versión válida; pueden estar desactualizados.
                </Alert>
              </div>
            ) : null}
            <div className="mt-3">
              <Attribution batch={latest} />
            </div>
          </Card>

          <form method="get" className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
            <div className="flex flex-col gap-1">
              <label htmlFor="producto" className="font-semibold">Producto</label>
              <select id="producto" name="producto" defaultValue={productId ?? ''} className={inputClass}>
                <option value="">Todos</option>
                {(products.ok ? products.data : []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="mercado" className="font-semibold">Mercado</label>
              <select id="mercado" name="mercado" defaultValue={market ?? ''} className={inputClass}>
                <option value="">Todos</option>
                {(markets.ok ? markets.data : []).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="desde" className="font-semibold">Observado desde</label>
              <input id="desde" name="desde" type="date" defaultValue={from ?? ''} className={inputClass} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="hasta" className="font-semibold">Hasta</label>
              <input id="hasta" name="hasta" type="date" defaultValue={to ?? ''} className={inputClass} />
            </div>
            <button type="submit" className={buttonClass('primary')}>Consultar</button>
          </form>

          <section className="mt-4" aria-labelledby="observaciones">
            <SectionTitle id="observaciones">Observaciones</SectionTitle>
            {!obs ? null : !obs.ok ? (
              <ErrorAlert error={obs.error} />
            ) : obs.data.length === 0 ? (
              <EmptyState title="No hay observaciones con estos filtros." />
            ) : (
              <>
                <p className="mb-2 text-ink-muted" aria-live="polite">
                  {obs.data.length} observación(es){obs.data.length === 200 ? ' (máximo 200; acota los filtros)' : ''}.
                </p>
                <DataTable caption="Observaciones de precios mayoristas ODEPA">
                  <thead>
                    <tr>
                      <th scope="col" className={th}>Fecha observación</th>
                      <th scope="col" className={th}>Mercado</th>
                      <th scope="col" className={th}>Producto ODEPA</th>
                      <th scope="col" className={th}>Variedad · calidad</th>
                      <th scope="col" className={th}>Unidad de comercialización</th>
                      <th scope="col" className={`${th} text-right`}>Mín.</th>
                      <th scope="col" className={`${th} text-right`}>Prom.</th>
                      <th scope="col" className={`${th} text-right`}>Máx.</th>
                      <th scope="col" className={th}>Origen</th>
                      <th scope="col" className={th}>Fuente · importado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {obs.data.map((o) => (
                      <tr key={o.id}>
                        <td className={td}>{formatDate(o.observed_on)}</td>
                        <td className={td}>
                          {o.market}
                          {o.region ? <span className="block text-xs text-ink-muted">{o.region}</span> : null}
                        </td>
                        <td className={td}>{o.product_raw}</td>
                        <td className={td}>{[o.variety, o.quality].filter(Boolean).join(' · ') || '—'}</td>
                        <td className={td}>{o.unit_raw}</td>
                        <td className={`${td} text-right tabular-nums`}>{o.price_min !== null ? unitPrice(o.price_min) : '—'}</td>
                        <td className={`${td} text-right tabular-nums`}>{o.price_avg !== null ? unitPrice(o.price_avg) : '—'}</td>
                        <td className={`${td} text-right tabular-nums`}>{o.price_max !== null ? unitPrice(o.price_max) : '—'}</td>
                        <td className={td}>{o.origin ?? '—'}</td>
                        <td className={td}>
                          {o.import_batches?.source ?? 'ODEPA'}
                          <span className="block text-xs text-ink-muted">{formatDateTime(o.import_batches?.imported_at)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
              </>
            )}
          </section>
        </>
      )}
    </>
  );
}
