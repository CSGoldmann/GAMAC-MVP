import type { Metadata } from 'next';
import Link from 'next/link';
import { documentBalance, expenseCategoryLabel } from '@hortinexo/domain';
import { requireProducer } from '@/lib/session';
import {
  findReplacementOf,
  findReversalOf,
  getContactName,
  getDocument,
  getDocumentLines,
  getOrderLinkForDocument,
  getSettlements,
} from '@/lib/data/notebook';
import { isUuid } from '@/lib/params';
import { formatDate, formatDateTime, money, qty, todayCL, unitPrice } from '@/lib/format';
import { KIND_LABELS, METHOD_LABELS, SETTLEMENT_STATUS_LABELS, SOURCE_LABELS, TAX_LABELS } from '@/lib/labels';
import { DocStatusBadge } from '@/components/documents-table';
import { Alert, Card, DataTable, Dl, EmptyState, ErrorAlert, LinkButton, PageHeader, SectionTitle, StatusBadge, td, th } from '@/components/ui';
import { ReverseDocumentForm, ReverseSettlementForm, SettlementForm } from './document-actions';

export const metadata: Metadata = { title: 'Detalle del registro' };

export default async function DocumentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireProducer();
  const { id } = await params;
  const orgId = s.org.organization_id;
  if (!isUuid(id)) {
    return <EmptyState title="Documento no encontrado." />;
  }
  const docR = await getDocument(s.sb, orgId, id);
  if (!docR.ok) return <ErrorAlert error={docR.error} />;
  const doc = docR.data;
  if (!doc) {
    return (
      <EmptyState title="Documento no encontrado.">
        Puede que pertenezca a otra organización o que aún no se haya sincronizado. <Link href="/registros">Volver a la lista</Link>.
      </EmptyState>
    );
  }

  const [linesR, settlementsR, reversalR, replacementR, orderR, contactName, originalR] = await Promise.all([
    getDocumentLines(s.sb, orgId, id),
    getSettlements(s.sb, orgId, id),
    doc.status === 'reversed' ? findReversalOf(s.sb, orgId, id) : Promise.resolve(null),
    doc.status === 'reversed' ? findReplacementOf(s.sb, orgId, id) : Promise.resolve(null),
    getOrderLinkForDocument(s.sb, orgId, id),
    doc.contact_id ? getContactName(s.sb, orgId, doc.contact_id) : Promise.resolve(null),
    doc.reverses_id ? getDocument(s.sb, orgId, doc.reverses_id) : doc.replaces_id ? getDocument(s.sb, orgId, doc.replaces_id) : Promise.resolve(null),
  ]);

  const settlements = settlementsR.ok ? settlementsR.data : [];
  const balance = documentBalance(doc, settlements);
  const isSale = doc.kind === 'sale';
  const isReversal = doc.document_role === 'reversal';
  const open = doc.status === 'confirmed' && !isReversal;
  const pendingSettlements = settlements.filter((x) => x.settlement_role === 'normal' && (x.status === 'applied' || x.status === 'in_review'));
  const reversedIds = new Set(settlements.filter((x) => x.reverses_id).map((x) => x.reverses_id));
  const reversal = reversalR && reversalR.ok ? reversalR.data : null;
  const replacement = replacementR && replacementR.ok ? replacementR.data : null;
  const related = originalR && originalR.ok ? originalR.data : null;
  const orderId = orderR.ok ? orderR.data?.order_id : undefined;

  return (
    <>
      <PageHeader
        title={`${isReversal ? 'Reversa de ' + (isSale ? 'venta' : 'gasto') : KIND_LABELS[doc.kind]} del ${formatDate(doc.occurred_on)}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <DocStatusBadge doc={doc} /> <span>Origen: {SOURCE_LABELS[doc.source] ?? doc.source}</span>
          </span>
        }
        actions={<LinkButton href="/registros" variant="secondary">Volver a la lista</LinkButton>}
      />

      {doc.source === 'order' ? (
        <div className="mb-4">
          <Alert tone="info" title="Venta generada al completar un pedido">
            {orderId ? (
              <>
                Pedido de origen: <Link href={`/pedidos/${orderId}`} className="underline">ver pedido</Link>.{' '}
              </>
            ) : null}
            «Entregado» no significa «cobrado»: registra aquí el cobro cuando recibas el dinero.
          </Alert>
        </div>
      ) : null}
      {isReversal && related ? (
        <div className="mb-4">
          <Alert tone="info" title="Este documento es una reversa">
            Anula el documento <Link href={`/registros/${related.id}`} className="underline">del {formatDate(related.occurred_on)}</Link> por {money(related.total_clp)}.
          </Alert>
        </div>
      ) : null}
      {doc.document_role === 'replacement' && related ? (
        <div className="mb-4">
          <Alert tone="info" title="Documento sustituto">
            Reemplaza al documento revertido <Link href={`/registros/${related.id}`} className="underline">del {formatDate(related.occurred_on)}</Link>.
          </Alert>
        </div>
      ) : null}
      {doc.status === 'reversed' ? (
        <div className="mb-4">
          <Alert tone="warning" title="Documento revertido: no cuenta en los totales">
            {reversal ? (
              <>
                Reversa del {formatDate(reversal.occurred_on)}
                {reversal.notes ? ` · motivo: «${reversal.notes}»` : ''} (<Link href={`/registros/${reversal.id}`} className="underline">ver reversa</Link>).{' '}
              </>
            ) : null}
            {replacement ? (
              <>
                Sustituido por <Link href={`/registros/${replacement.id}`} className="underline">el documento del {formatDate(replacement.occurred_on)}</Link>.
              </>
            ) : s.canWrite ? (
              <>
                Si había un error, <Link href={`/registros/nuevo?reemplaza=${doc.id}`} className="underline">crea el documento sustituto</Link>.
              </>
            ) : null}
          </Alert>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <SectionTitle>Datos</SectionTitle>
          <Dl
            items={[
              ['Fecha de la operación', formatDate(doc.occurred_on)],
              ['Vencimiento', formatDate(doc.due_on)],
              [isSale ? 'Cliente' : 'Proveedor', contactName ?? doc.counterparty_name ?? 'Sin contraparte'],
              ['Impuestos', TAX_LABELS[doc.tax_treatment] ?? doc.tax_treatment],
              ...(doc.kind === 'expense' ? ([['Categoría', doc.category ? expenseCategoryLabel(doc.category) : '—']] as Array<[string, string]>) : []),
              ['Notas', doc.notes || '—'],
              ['Registrado en el dispositivo', formatDateTime(doc.client_recorded_at)],
              ['Recibido por el servidor', formatDateTime(doc.created_at_server)],
            ]}
          />
        </Card>
        <Card>
          <SectionTitle>Saldo</SectionTitle>
          <Dl
            items={[
              ['Total', <span key="t" className="text-xl font-bold tabular-nums">{money(balance.total_clp)}</span>],
              [isSale ? 'Cobrado (aplicado)' : 'Pagado (aplicado)', money(balance.applied_clp)],
              [isSale ? 'Saldo por cobrar' : 'Saldo por pagar', <span key="b" className="text-xl font-bold tabular-nums">{money(balance.balance_clp)}</span>],
            ]}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {balance.state === 'reversed' ? (
              <StatusBadge tone="neutral" icon="undo">Sin saldo (revertido)</StatusBadge>
            ) : balance.state === 'settled' ? (
              <StatusBadge tone="success">{isSale ? 'Cobrado completo' : 'Pagado completo'}</StatusBadge>
            ) : (
              <StatusBadge tone="warning" icon="clock">
                {balance.state === 'partial' ? (isSale ? 'Cobro parcial' : 'Pago parcial') : isSale ? 'Pendiente de cobro' : 'Pendiente de pago'}
              </StatusBadge>
            )}
            {balance.in_review_clp > 0 ? <StatusBadge tone="warning">{money(balance.in_review_clp)} en revisión (no descuenta)</StatusBadge> : null}
          </div>
          {open && doc.due_on && doc.due_on < todayCL() && balance.balance_clp > 0 ? (
            <p className="mt-2 font-semibold text-error">Vencido el {formatDate(doc.due_on)}.</p>
          ) : null}
        </Card>
      </div>

      <section className="mt-6" aria-labelledby="lineas">
        <SectionTitle id="lineas">Líneas</SectionTitle>
        {!linesR.ok ? (
          <ErrorAlert error={linesR.error} />
        ) : (
          <DataTable caption="Líneas del documento">
            <thead>
              <tr>
                <th scope="col" className={th}>#</th>
                <th scope="col" className={th}>Producto / concepto</th>
                <th scope="col" className={`${th} text-right`}>Cantidad</th>
                <th scope="col" className={`${th} text-right`}>Precio unitario</th>
                <th scope="col" className={`${th} text-right`}>Total línea</th>
              </tr>
            </thead>
            <tbody>
              {linesR.data.map((l) => (
                <tr key={l.id}>
                  <td className={td}>{l.line_no}</td>
                  <td className={td}>
                    {l.products?.name ?? l.concept ?? '—'}
                    {l.products?.name && l.concept ? <span className="block text-sm text-ink-muted">{l.concept}</span> : null}
                    {l.category ? <span className="block text-sm text-ink-muted">{expenseCategoryLabel(l.category)}</span> : null}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{qty(l.quantity, l.unit_code)}</td>
                  <td className={`${td} text-right tabular-nums`}>{unitPrice(l.unit_price_clp, l.unit_code)}</td>
                  <td className={`${td} text-right font-semibold tabular-nums`}>{money(l.line_total_clp)}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>

      <section className="mt-6" aria-labelledby="abonos">
        <SectionTitle id="abonos">{isSale ? 'Cobros' : 'Pagos'} registrados</SectionTitle>
        {!settlementsR.ok ? (
          <ErrorAlert error={settlementsR.error} />
        ) : settlements.length === 0 ? (
          <EmptyState title={isSale ? 'Sin cobros registrados.' : 'Sin pagos registrados.'} />
        ) : (
          <ul className="flex flex-col gap-3">
            {settlements.map((st) => {
              const isRev = st.settlement_role === 'reversal';
              const canReverse = s.canWrite && !isRev && (st.status === 'applied' || st.status === 'in_review') && !reversedIds.has(st.id);
              return (
                <li key={st.id} className="rounded-lg border border-line bg-surface p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">
                        {isRev ? 'Reversa de abono' : isSale ? 'Cobro' : 'Pago'} del {formatDate(st.occurred_on)} · <span className="tabular-nums">{money(st.amount_clp)}</span>
                      </p>
                      <p className="text-sm text-ink-muted">
                        {METHOD_LABELS[st.method] ?? st.method}
                        {st.notes ? ` · ${st.notes}` : ''}
                        {st.review_reason ? ` · ${st.review_reason}` : ''}
                      </p>
                    </div>
                    <StatusBadge tone={st.status === 'applied' && !isRev ? 'success' : st.status === 'in_review' ? 'warning' : 'neutral'} icon={st.status === 'reversed' || isRev ? 'undo' : undefined}>
                      {isRev ? 'Reversa' : SETTLEMENT_STATUS_LABELS[st.status] ?? st.status}
                    </StatusBadge>
                  </div>
                  {canReverse ? (
                    <div className="mt-2">
                      <ReverseSettlementForm settlementId={st.id} inReview={st.status === 'in_review'} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {s.canWrite && open ? (
        <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
          {balance.balance_clp > 0 ? (
            <SettlementForm documentId={doc.id} kind={doc.kind} balanceClp={balance.balance_clp} today={todayCL()} minDate={doc.occurred_on} />
          ) : (
            <Card>
              <SectionTitle>{isSale ? 'Registrar cobro' : 'Registrar pago'}</SectionTitle>
              <p className="text-ink-muted">El documento no tiene saldo pendiente.</p>
            </Card>
          )}
          <ReverseDocumentForm documentId={doc.id} kind={doc.kind} pendingSettlements={pendingSettlements.length} today={todayCL()} />
        </div>
      ) : null}
    </>
  );
}
