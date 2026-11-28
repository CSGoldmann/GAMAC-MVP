import type { Metadata } from 'next';
import { requireProducer } from '@/lib/session';
import { listContacts } from '@/lib/data/contacts';
import { formatDateTime } from '@/lib/format';
import { Card, EmptyState, ErrorAlert, PageHeader, SectionTitle } from '@/components/ui';
import { IconLock } from '@/components/icons';
import { ContactForm, ContactRowActions } from './contact-forms';

export const metadata: Metadata = { title: 'Contactos' };

export default async function ContactsPage() {
  const s = await requireProducer();
  const r = await listContacts(s.sb, s.org.organization_id);
  return (
    <>
      <PageHeader
        title="Contactos"
        description={
          <span className="inline-flex items-start gap-2">
            <IconLock size={18} className="mt-1 shrink-0 text-leaf" />
            <span>
              Tus clientes y proveedores son <strong>privados</strong>: no se publican en el directorio ni los ven las empresas
              compradoras.
            </span>
          </span>
        }
      />
      {s.canWrite ? (
        <Card className="mb-6">
          <SectionTitle>Nuevo contacto</SectionTitle>
          <ContactForm />
        </Card>
      ) : null}
      {!r.ok ? (
        <ErrorAlert error={r.error} />
      ) : r.data.length === 0 ? (
        <EmptyState title="Aún no tienes contactos." />
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Contactos">
          {r.data.map((c) => (
            <li key={c.id} className="rounded-xl border border-line bg-surface p-4">
              <p className="text-lg font-semibold">{c.name}</p>
              <p className="text-ink">{c.phone ?? <span className="text-ink-muted">Sin teléfono</span>}</p>
              {c.notes ? <p className="mt-1 text-sm text-ink-muted">{c.notes}</p> : null}
              <p className="mt-1 text-xs text-ink-muted">
                Versión {c.version} · actualizado {formatDateTime(c.updated_at_server ?? c.created_at_server)}
              </p>
              {s.canWrite ? (
                <ContactRowActions contact={{ id: c.id, name: c.name, phone: c.phone ?? '', notes: c.notes ?? '', version: c.version }} />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
