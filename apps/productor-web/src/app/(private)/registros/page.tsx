import type { Metadata } from 'next';
import { requireProducer } from '@/lib/session';
import { getBalances, listDocuments, type DocumentFilters } from '@/lib/data/notebook';
import { dateParam, str, type SearchParams } from '@/lib/params';
import { money } from '@/lib/format';
import { DocumentsTable } from '@/components/documents-table';
import { EmptyState, ErrorAlert, LinkButton, PageHeader, buttonClass, inputClass } from '@/components/ui';

export const metadata: Metadata = { title: 'Ventas y gastos' };

export default async function RecordsPage({ searchParams }: { searchParams: SearchParams }) {
  const s = await requireProducer();
  const sp = await searchParams;
  const tipo = str(sp.tipo);
  const estado = str(sp.estado);
  const filters: DocumentFilters = {
    kind: tipo === 'venta' ? 'sale' : tipo === 'gasto' ? 'expense' : undefined,
    from: dateParam(sp.desde),
    to: dateParam(sp.hasta),
    state: estado === 'vigente' || estado === 'revertido' || estado === 'reversa' ? estado : undefined,
    limit: 200,
  };
  const docs = await listDocuments(s.sb, s.org.organization_id, filters);
  const balances = docs.ok ? await getBalances(s.sb, s.org.organization_id, docs.data.map((d) => d.id)) : null;

  const totals = docs.ok
    ? docs.data
        .filter((d) => d.status === 'confirmed' && d.document_role !== 'reversal')
        .reduce(
          (acc, d) => {
            if (d.kind === 'sale') acc.sales += d.total_clp;
            else acc.expenses += d.total_clp;
            return acc;
          },
          { sales: 0, expenses: 0 },
        )
    : null;

  return (
    <>
      <PageHeader
        title="Ventas y gastos"
        description="Documentos del cuaderno con su saldo. Para corregir un documento confirmado se reversa y, si corresponde, se crea un sustituto: nunca se borra."
        actions={
          s.canWrite ? (
            <>
              <LinkButton href="/registros/nuevo?tipo=venta">Nueva venta</LinkButton>
              <LinkButton href="/registros/nuevo?tipo=gasto" variant="secondary">
                Nuevo gasto
              </LinkButton>
            </>
          ) : null
        }
      />
      <form method="get" className="mb-6 grid grid-cols-1 gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
        <div className="flex flex-col gap-1">
          <label htmlFor="tipo" className="font-semibold">Tipo</label>
          <select id="tipo" name="tipo" defaultValue={tipo ?? ''} className={inputClass}>
            <option value="">Ventas y gastos</option>
            <option value="venta">Solo ventas</option>
            <option value="gasto">Solo gastos</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="estado" className="font-semibold">Estado</label>
          <select id="estado" name="estado" defaultValue={estado ?? ''} className={inputClass}>
            <option value="">Todos</option>
            <option value="vigente">Vigentes</option>
            <option value="revertido">Revertidos</option>
            <option value="reversa">Reversas</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="desde" className="font-semibold">Desde</label>
          <input id="desde" name="desde" type="date" defaultValue={filters.from ?? ''} className={inputClass} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="hasta" className="font-semibold">Hasta</label>
          <input id="hasta" name="hasta" type="date" defaultValue={filters.to ?? ''} className={inputClass} />
        </div>
        <button type="submit" className={buttonClass('primary')}>Filtrar</button>
      </form>

      {!docs.ok ? (
        <ErrorAlert error={docs.error} />
      ) : docs.data.length === 0 ? (
        <EmptyState title="No hay documentos con estos filtros." />
      ) : (
        <>
          {balances && !balances.ok ? <ErrorAlert error={balances.error} title="No se pudieron cargar los saldos" /> : null}
          <p className="mb-3 text-ink-muted" aria-live="polite">
            {docs.data.length} documento(s){docs.data.length === 200 ? ' (se muestran los 200 más recientes; acota el período)' : ''}.
            {totals ? ` Vigentes en la lista: ventas ${money(totals.sales)} · gastos ${money(totals.expenses)}.` : ''}
          </p>
          <DocumentsTable docs={docs.data} balances={balances?.ok ? balances.data : undefined} caption="Ventas y gastos filtrados" />
        </>
      )}
    </>
  );
}
