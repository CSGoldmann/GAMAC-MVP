import type { Metadata } from 'next';
import Link from 'next/link';
import { SUMMARY_FORMULA, expenseCategoryLabel } from '@hortinexo/domain';
import { requireProducer } from '@/lib/session';
import { getReportSummary, recentDocuments, type ReportSummary } from '@/lib/data/notebook';
import { currentMonthCL, formatDate, money } from '@/lib/format';
import { dateParam, type SearchParams } from '@/lib/params';
import { PeriodForm } from '@/components/period-form';
import { DocumentsTable } from '@/components/documents-table';
import { Alert, Card, EmptyState, ErrorAlert, LinkButton, PageHeader, SectionTitle } from '@/components/ui';

export const metadata: Metadata = { title: 'Inicio' };

type Key = 'sales' | 'receipts' | 'expenses' | 'payments' | 'receivable' | 'payable' | 'net_cash_flow' | 'recorded_result';

const CARDS: Array<{ key: Key; field: keyof ReportSummary; title: string }> = [
  { key: 'sales', field: 'sales_clp', title: 'Ventas registradas' },
  { key: 'receipts', field: 'receipts_clp', title: 'Cobros registrados' },
  { key: 'expenses', field: 'expenses_clp', title: 'Gastos registrados' },
  { key: 'payments', field: 'payments_clp', title: 'Pagos registrados' },
  { key: 'receivable', field: 'receivable_clp', title: 'Por cobrar' },
  { key: 'payable', field: 'payable_clp', title: 'Por pagar' },
  { key: 'net_cash_flow', field: 'net_cash_flow_clp', title: 'Flujo neto registrado' },
  { key: 'recorded_result', field: 'recorded_result_clp', title: 'Resultado registrado' },
];

export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const s = await requireProducer();
  const sp = await searchParams;
  const month = currentMonthCL();
  let from = dateParam(sp.desde) ?? month.from;
  let to = dateParam(sp.hasta) ?? month.to;
  const invalidRange = from > to;
  if (invalidRange) [from, to] = [month.from, month.to];

  const [summary, recent] = await Promise.all([
    getReportSummary(s.sb, s.org.organization_id, from, to),
    recentDocuments(s.sb, s.org.organization_id, 8),
  ]);

  return (
    <>
      <PageHeader
        title="Inicio"
        description={
          <>
            Resumen de lo registrado y respaldado en el servidor para <strong>{s.org.name}</strong>, del {formatDate(from)} al{' '}
            {formatDate(to)}.
          </>
        }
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
      <div className="mb-6">
        <PeriodForm from={from} to={to} />
        {invalidRange ? (
          <div className="mt-2">
            <Alert tone="warning" title="La fecha inicial era posterior a la final: se muestra el mes actual." />
          </div>
        ) : null}
      </div>

      {!summary.ok ? (
        <ErrorAlert error={summary.error} />
      ) : (
        <>
          {summary.data.in_review_count > 0 ? (
            <div className="mb-4">
              <Alert tone="warning" title={`${summary.data.in_review_count} abono(s) en revisión`}>
                Estos cobros o pagos superaron el saldo del documento y <strong>no se suman</strong> a los totales.{' '}
                <Link href="/revision" className="underline">
                  Revisarlos
                </Link>
                .
              </Alert>
            </div>
          ) : (
            <p className="mb-4 text-ink-muted">Sin abonos en revisión.</p>
          )}
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Resumen financiero del período">
            {CARDS.map((c) => {
              const value = summary.data[c.field] as number;
              return (
                <li key={c.key}>
                  <Card className="h-full">
                    <h2 className="text-base font-semibold text-ink-muted">{c.title}</h2>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{money(value)}</p>
                    <p className="mt-2 text-sm text-ink-muted">
                      <span className="font-semibold text-ink">Fórmula: </span>
                      {SUMMARY_FORMULA[c.key]}
                    </p>
                  </Card>
                </li>
              );
            })}
          </ul>
          <div className="mt-4">
            <Alert tone="info" title="«Resultado registrado» no es utilidad">
              {SUMMARY_FORMULA.disclaimer} Por cobrar y por pagar consideran todo lo exigible hasta la fecha final, no solo el
              período. Incluye {summary.data.documents_count} documento(s) vigentes del período
              {summary.data.reversed_documents_count > 0 ? ` y excluye ${summary.data.reversed_documents_count} revertido(s)` : ''}.
            </Alert>
          </div>
          {Object.keys(summary.data.expenses_by_category ?? {}).length > 0 ? (
            <Card className="mt-4">
              <SectionTitle>Gastos por categoría</SectionTitle>
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {Object.entries(summary.data.expenses_by_category).map(([cat, total]) => (
                  <li key={cat} className="flex justify-between gap-4 border-b border-line py-1">
                    <span>{cat === 'sin_categoria' ? 'Sin categoría' : expenseCategoryLabel(cat)}</span>
                    <span className="font-semibold tabular-nums">{money(total)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </>
      )}

      <section className="mt-8" aria-labelledby="recientes">
        <SectionTitle id="recientes">Últimos registros recibidos</SectionTitle>
        <p className="mb-3 text-ink-muted">
          Incluye lo anotado desde la web, desde la app móvil (una vez sincronizado) y las ventas generadas por pedidos.
        </p>
        {!recent.ok ? (
          <ErrorAlert error={recent.error} />
        ) : recent.data.length === 0 ? (
          <EmptyState title="Aún no hay registros">Anota tu primera venta o gasto.</EmptyState>
        ) : (
          <DocumentsTable docs={recent.data} caption="Últimos registros del cuaderno" showReceived />
        )}
      </section>
    </>
  );
}
