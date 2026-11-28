import Link from 'next/link';
import { expenseCategoryLabel } from '@hortinexo/domain';
import type { BalanceRow, FinancialDocumentRow } from '@/lib/data/notebook';
import { formatDate, formatDateTime, money } from '@/lib/format';
import { KIND_LABELS, SOURCE_LABELS, docStatusLabel } from '@/lib/labels';
import { DataTable, StatusBadge, td, th, type Tone } from './ui';

export function docTone(d: Pick<FinancialDocumentRow, 'status' | 'document_role'>): Tone {
  if (d.document_role === 'reversal') return 'neutral';
  if (d.status === 'reversed') return 'neutral';
  return 'success';
}

export function DocStatusBadge({ doc }: { doc: Pick<FinancialDocumentRow, 'status' | 'document_role'> }) {
  const isUndo = doc.status === 'reversed' || doc.document_role === 'reversal';
  return (
    <StatusBadge tone={docTone(doc)} icon={isUndo ? 'undo' : 'check'}>
      {docStatusLabel(doc.status, doc.document_role)}
    </StatusBadge>
  );
}

export function BalanceBadge({ balance }: { balance: BalanceRow | undefined }) {
  if (!balance || balance.status !== 'confirmed' || balance.document_role === 'reversal') return <span className="text-ink-muted">—</span>;
  const pay = balance.kind === 'sale' ? 'cobro' : 'pago';
  if (balance.balance_clp <= 0) return <StatusBadge tone="success">Saldado</StatusBadge>;
  return (
    <span className="flex flex-col gap-1">
      <span className="font-semibold">{money(balance.balance_clp)}</span>
      <StatusBadge tone="warning" icon="clock">
        {balance.applied_clp > 0 ? `${pay} parcial` : `pendiente de ${pay}`}
      </StatusBadge>
      {balance.in_review_count > 0 ? <StatusBadge tone="warning">{balance.in_review_count} abono(s) en revisión</StatusBadge> : null}
    </span>
  );
}

export function DocumentsTable({
  docs,
  balances,
  caption,
  showReceived = false,
}: {
  docs: FinancialDocumentRow[];
  balances?: Map<string, BalanceRow>;
  caption: string;
  showReceived?: boolean;
}) {
  return (
    <DataTable caption={caption}>
      <thead>
        <tr>
          <th scope="col" className={th}>Fecha</th>
          <th scope="col" className={th}>Tipo</th>
          <th scope="col" className={th}>Contraparte / categoría</th>
          <th scope="col" className={`${th} text-right`}>Total</th>
          {balances ? <th scope="col" className={th}>Saldo</th> : null}
          <th scope="col" className={th}>Estado</th>
          <th scope="col" className={th}>Origen</th>
        </tr>
      </thead>
      <tbody>
        {docs.map((d) => (
          <tr key={d.id}>
            <td className={td}>
              <Link href={`/registros/${d.id}`} className="font-semibold underline">
                {formatDate(d.occurred_on)}
              </Link>
              {showReceived ? <span className="block text-xs text-ink-muted">Recibido {formatDateTime(d.created_at_server)}</span> : null}
            </td>
            <td className={td}>{KIND_LABELS[d.kind]}</td>
            <td className={td}>
              {d.counterparty_name ?? <span className="text-ink-muted">Sin contraparte</span>}
              {d.kind === 'expense' && d.category ? <span className="block text-sm text-ink-muted">{expenseCategoryLabel(d.category)}</span> : null}
            </td>
            <td className={`${td} text-right font-semibold tabular-nums`}>{money(d.total_clp)}</td>
            {balances ? (
              <td className={td}>
                <BalanceBadge balance={balances.get(d.id)} />
              </td>
            ) : null}
            <td className={td}>
              <DocStatusBadge doc={d} />
            </td>
            <td className={td}>{SOURCE_LABELS[d.source] ?? d.source}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}
