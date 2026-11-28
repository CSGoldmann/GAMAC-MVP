import type { Metadata } from 'next';
import Link from 'next/link';
import { requireProducer } from '@/lib/session';
import { listPending, type PendingItem } from '@/lib/data/notebook';
import { formatDate, money, todayCL } from '@/lib/format';
import { DataTable, EmptyState, ErrorAlert, PageHeader, SectionTitle, StatusBadge, td, th } from '@/components/ui';

export const metadata: Metadata = { title: 'Cuentas pendientes' };

function PendingTable({ items, kind, today }: { items: PendingItem[]; kind: 'sale' | 'expense'; today: string }) {
  const isSale = kind === 'sale';
  if (items.length === 0) {
    return <EmptyState title={isSale ? 'No tienes ventas por cobrar.' : 'No tienes gastos por pagar.'} />;
  }
  const total = items.reduce((a, i) => a + i.balance.balance_clp, 0);
  return (
    <>
      <p className="mb-2">
        {items.length} documento(s) · saldo total <strong className="tabular-nums">{money(total)}</strong>
      </p>
      <DataTable caption={isSale ? 'Ventas con saldo por cobrar' : 'Gastos con saldo por pagar'}>
        <thead>
          <tr>
            <th scope="col" className={th}>Vencimiento</th>
            <th scope="col" className={th}>Fecha</th>
            <th scope="col" className={th}>{isSale ? 'Cliente' : 'Proveedor'}</th>
            <th scope="col" className={`${th} text-right`}>Total</th>
            <th scope="col" className={`${th} text-right`}>{isSale ? 'Cobrado' : 'Pagado'}</th>
            <th scope="col" className={`${th} text-right`}>Saldo</th>
            <th scope="col" className={th}>Estado</th>
          </tr>
        </thead>
        <tbody>
          {items.map(({ balance: b, document: d }) => {
            const overdue = Boolean(b.due_on && b.due_on < today);
            return (
              <tr key={b.document_id}>
                <td className={td}>{b.due_on ? formatDate(b.due_on) : <span className="text-ink-muted">Sin vencimiento</span>}</td>
                <td className={td}>
                  <Link href={`/registros/${b.document_id}`} className="font-semibold underline">
                    {formatDate(b.occurred_on)}
                  </Link>
                </td>
                <td className={td}>{d?.counterparty_name ?? <span className="text-ink-muted">Sin contraparte</span>}</td>
                <td className={`${td} text-right tabular-nums`}>{money(b.total_clp)}</td>
                <td className={`${td} text-right tabular-nums`}>{money(b.applied_clp)}</td>
                <td className={`${td} text-right font-semibold tabular-nums`}>{money(b.balance_clp)}</td>
                <td className={td}>
                  <span className="flex flex-col gap-1">
                    {overdue ? (
                      <StatusBadge tone="error">Vencido</StatusBadge>
                    ) : (
                      <StatusBadge tone="warning" icon="clock">
                        {b.applied_clp > 0 ? 'Parcial' : 'Pendiente'}
                      </StatusBadge>
                    )}
                    {b.in_review_count > 0 ? <StatusBadge tone="warning">{b.in_review_count} abono(s) en revisión</StatusBadge> : null}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </DataTable>
    </>
  );
}

export default async function PendingAccountsPage() {
  const s = await requireProducer();
  const r = await listPending(s.sb, s.org.organization_id);
  const today = todayCL();
  return (
    <>
      <PageHeader
        title="Cuentas pendientes"
        description="Saldo por documento vigente: total menos cobros o pagos aplicados. Los abonos en revisión no descuentan el saldo. Ordenado por vencimiento."
      />
      {!r.ok ? (
        <ErrorAlert error={r.error} />
      ) : (
        <div className="flex flex-col gap-8">
          <section aria-labelledby="por-cobrar">
            <SectionTitle id="por-cobrar">Por cobrar (ventas)</SectionTitle>
            <PendingTable items={r.data.filter((i) => i.balance.kind === 'sale')} kind="sale" today={today} />
          </section>
          <section aria-labelledby="por-pagar">
            <SectionTitle id="por-pagar">Por pagar (gastos)</SectionTitle>
            <PendingTable items={r.data.filter((i) => i.balance.kind === 'expense')} kind="expense" today={today} />
          </section>
        </div>
      )}
    </>
  );
}
