import type { Metadata } from 'next';
import Link from 'next/link';
import { requireProducer } from '@/lib/session';
import { listConflicts, type ConflictRow } from '@/lib/data/conflicts';
import { getContactsByIds } from '@/lib/data/contacts';
import { getSettlementsByIds } from '@/lib/data/notebook';
import { formatDate, formatDateTime, money } from '@/lib/format';
import { CONFLICT_KIND_LABELS, ENTITY_LABELS } from '@/lib/labels';
import { Alert, Card, DataTable, EmptyState, ErrorAlert, PageHeader, SectionTitle, StatusBadge, td, th } from '@/components/ui';
import { ContactConflictActions, SettlementConflictActions } from './conflict-actions';

export const metadata: Metadata = { title: 'Requiere revisión' };

const RESOLUTION_LABELS: Record<string, string> = {
  kept_server: 'Se conservó la versión del servidor',
  kept_local: 'Se conservó la versión local',
  merged: 'Se combinaron',
  discarded: 'Se descartó',
  corrected: 'Se corrigió',
};

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

function Compare({ local, server }: { local: Record<string, unknown>; server: Record<string, unknown> | null }) {
  const rows: Array<[string, string]> = [
    ['name', 'Nombre'],
    ['phone', 'Teléfono'],
    ['notes', 'Notas'],
  ];
  return (
    <DataTable caption="Comparación de versiones del contacto">
      <thead>
        <tr>
          <th scope="col" className={th}>Campo</th>
          <th scope="col" className={th}>Tu versión (no aplicada)</th>
          <th scope="col" className={th}>Versión del servidor</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([k, label]) => {
          const a = local.deleted === true ? '(eliminar contacto)' : (str(local[k]) ?? '—');
          const b = server?.deleted_at ? '(eliminado)' : (str(server?.[k]) ?? '—');
          return (
            <tr key={k}>
              <th scope="row" className={`${td} font-semibold`}>{label}</th>
              <td className={td}>{a}</td>
              <td className={td}>
                {b}
                {a !== b ? <span className="ml-2 text-sm font-semibold text-warning">(distinto)</span> : null}
              </td>
            </tr>
          );
        })}
      </tbody>
    </DataTable>
  );
}

export default async function ReviewPage() {
  const s = await requireProducer();
  const orgId = s.org.organization_id;
  const [openR, resolvedR] = await Promise.all([listConflicts(s.sb, orgId, 'open'), listConflicts(s.sb, orgId, 'resolved')]);
  const open: ConflictRow[] = openR.ok ? openR.data : [];
  const contactIds = open.filter((c) => c.entity === 'contacts').map((c) => c.entity_id);
  const settlementIds = open.filter((c) => c.entity === 'settlements').map((c) => c.entity_id);
  const [contactsR, settlementsR] = await Promise.all([getContactsByIds(s.sb, orgId, contactIds), getSettlementsByIds(s.sb, orgId, settlementIds)]);
  const contacts = contactsR.ok ? contactsR.data : new Map();
  const settlements = settlementsR.ok ? settlementsR.data : new Map();

  return (
    <>
      <PageHeader
        title="Requiere revisión"
        description="Registros que el servidor no pudo aplicar tal cual: ediciones simultáneas de un contacto o abonos mayores que el saldo. Nada se pierde: decide qué conservar."
      />
      {!openR.ok ? (
        <ErrorAlert error={openR.error} />
      ) : open.length === 0 ? (
        <EmptyState title="No hay nada pendiente de revisión.">Todo lo registrado quedó aplicado en el servidor.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-4">
          {open.map((c) => {
            const local = (c.local_payload ?? {}) as Record<string, unknown>;
            const server = (c.server_payload ?? null) as Record<string, unknown> | null;
            if (c.conflict_kind === 'settlement_exceeds_balance') {
              const st = settlements.get(c.entity_id);
              const docId = str(server?.document_id) ?? str(local.document_id);
              return (
                <li key={c.id}>
                  <Card>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-lg font-bold">{CONFLICT_KIND_LABELS[c.conflict_kind]}</h2>
                      <StatusBadge tone="warning">Requiere revisión</StatusBadge>
                    </div>
                    <p className="mt-2">
                      Abono de <strong>{money(local.amount_clp as number)}</strong> del {formatDate(str(local.occurred_on))}: el saldo pendiente era{' '}
                      <strong>{money(server?.balance_clp as number)}</strong> (total {money(server?.document_total_clp as number)}, aplicado{' '}
                      {money(server?.applied_clp as number)}). Quedó «en revisión» y <strong>no suma</strong> a cobros ni pagos.
                    </p>
                    <p className="mt-1 text-sm text-ink-muted">
                      Detectado {formatDateTime(c.created_at)}.{' '}
                      {docId ? (
                        <Link href={`/registros/${docId}`} className="underline">
                          Ver el documento
                        </Link>
                      ) : null}
                    </p>
                    <p className="mt-2 text-sm">
                      Para registrarlo correctamente: descártalo y anota un abono por el saldo real (y, si sobró dinero, regístralo aparte).
                    </p>
                    {s.canWrite ? (
                      <SettlementConflictActions settlementId={c.entity_id} conflictId={c.id} alreadyClosed={!st || st.status !== 'in_review'} />
                    ) : null}
                  </Card>
                </li>
              );
            }
            const current = contacts.get(c.entity_id);
            return (
              <li key={c.id}>
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-bold">
                      {CONFLICT_KIND_LABELS[c.conflict_kind] ?? c.conflict_kind}: {ENTITY_LABELS[c.entity] ?? c.entity}
                    </h2>
                    <StatusBadge tone="warning">Requiere revisión</StatusBadge>
                  </div>
                  <p className="mb-3 mt-2 text-sm text-ink-muted">
                    Editaste sobre la versión {c.base_version ?? '—'}, pero en el servidor ya había la versión {c.server_version ?? '—'}
                    {current && current.version !== c.server_version ? ` (hoy es la ${current.version})` : ''}. Detectado {formatDateTime(c.created_at)}.
                  </p>
                  <Compare local={local} server={current ? { ...current } : server} />
                  {s.canWrite ? (
                    <ContactConflictActions
                      conflictId={c.id}
                      contactId={c.entity_id}
                      currentVersion={current?.version ?? null}
                      serverDeleted={Boolean(current?.deleted_at)}
                      local={{ name: str(local.name) ?? '', phone: str(local.phone), notes: str(local.notes), deleted: local.deleted === true }}
                    />
                  ) : null}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <section className="mt-8" aria-labelledby="resueltos">
        <SectionTitle id="resueltos">Resueltos recientemente</SectionTitle>
        {!resolvedR.ok ? (
          <ErrorAlert error={resolvedR.error} />
        ) : resolvedR.data.length === 0 ? (
          <p className="text-ink-muted">Sin conflictos resueltos.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {resolvedR.data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2">
                <StatusBadge tone="success">Resuelto</StatusBadge>
                <span>
                  {CONFLICT_KIND_LABELS[c.conflict_kind] ?? c.conflict_kind} · {RESOLUTION_LABELS[c.resolution ?? ''] ?? c.resolution ?? '—'} ·{' '}
                  {formatDateTime(c.resolved_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {!s.canWrite ? (
        <div className="mt-6">
          <Alert tone="info" title="Solo lectura">Tu rol no permite resolver conflictos.</Alert>
        </div>
      ) : null}
    </>
  );
}
