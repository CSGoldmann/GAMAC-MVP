import type { Metadata } from 'next';
import Link from 'next/link';
import { requireProducer } from '@/lib/session';
import { listProducts } from '@/lib/data/catalog';
import { listContacts } from '@/lib/data/contacts';
import { findReplacementOf, getDocument, getDocumentLines } from '@/lib/data/notebook';
import { isUuid, str, type SearchParams } from '@/lib/params';
import { dec, todayCL } from '@/lib/format';
import { toInputDecimal } from '@/lib/numbers';
import { Alert, ErrorAlert, PageHeader } from '@/components/ui';
import { DocumentForm, type DocumentFormInitial } from './document-form';

export const metadata: Metadata = { title: 'Nuevo registro' };

export default async function NewDocumentPage({ searchParams }: { searchParams: SearchParams }) {
  const s = await requireProducer();
  const sp = await searchParams;
  const kind = str(sp.tipo) === 'gasto' ? 'expense' : 'sale';
  const replacesId = str(sp.reemplaza);

  if (!s.canWrite) {
    return (
      <>
        <PageHeader title="Nuevo registro" />
        <Alert tone="warning" title="Tu rol es de solo lectura: no puedes registrar ventas ni gastos." />
      </>
    );
  }

  const [products, contacts] = await Promise.all([listProducts(s.sb), listContacts(s.sb, s.org.organization_id)]);
  if (!products.ok) return <ErrorAlert error={products.error} />;

  let initial: DocumentFormInitial | undefined;
  let replaceProblem: string | null = null;
  if (replacesId && isUuid(replacesId)) {
    const doc = await getDocument(s.sb, s.org.organization_id, replacesId);
    if (!doc.ok) return <ErrorAlert error={doc.error} />;
    if (!doc.data || doc.data.status !== 'reversed' || doc.data.document_role === 'reversal') {
      replaceProblem = 'Solo se puede sustituir un documento revertido (y que no sea una reversa).';
    } else {
      const repl = await findReplacementOf(s.sb, s.org.organization_id, replacesId);
      if (repl.ok && repl.data) replaceProblem = 'Este documento ya tiene un sustituto.';
      else {
        const lines = await getDocumentLines(s.sb, s.org.organization_id, replacesId);
        initial = {
          replacesId,
          kind: doc.data.kind,
          counterparty_name: doc.data.counterparty_name ?? '',
          contact_id: doc.data.contact_id ?? '',
          due_on: doc.data.due_on ?? '',
          tax_treatment: doc.data.tax_treatment,
          category: doc.data.category ?? '',
          notes: doc.data.notes ?? '',
          lines: lines.ok
            ? lines.data.map((l) => ({
                product_id: l.product_id ?? '',
                concept: l.concept ?? '',
                quantity: toInputDecimal(dec(l.quantity)),
                unit: l.unit_code,
                unit_price: toInputDecimal(dec(l.unit_price_clp)),
              }))
            : [],
        };
      }
    }
  }

  const finalKind = initial?.kind ?? kind;
  return (
    <>
      <PageHeader
        title={initial ? `Documento sustituto (${finalKind === 'sale' ? 'venta' : 'gasto'})` : finalKind === 'sale' ? 'Nueva venta' : 'Nuevo gasto'}
        description={
          <>
            Se envía al servidor de inmediato y queda <strong>respaldado</strong>. El servidor recalcula los totales.{' '}
            <Link href={finalKind === 'sale' ? '/registros/nuevo?tipo=gasto' : '/registros/nuevo?tipo=venta'} className="underline">
              {finalKind === 'sale' ? 'Registrar un gasto' : 'Registrar una venta'}
            </Link>
          </>
        }
      />
      {replaceProblem ? (
        <div className="mb-4">
          <Alert tone="warning" title={replaceProblem}>Puedes registrar un documento nuevo sin vínculo.</Alert>
        </div>
      ) : null}
      {!contacts.ok ? <ErrorAlert error={contacts.error} title="No se pudieron cargar los contactos" /> : null}
      <DocumentForm
        key={`${finalKind}-${initial?.replacesId ?? 'new'}`}
        kind={finalKind}
        today={todayCL()}
        products={products.data.map((p) => ({ id: p.id, name: p.name }))}
        contacts={contacts.ok ? contacts.data.map((c) => ({ id: c.id, name: c.name })) : []}
        initial={initial}
      />
    </>
  );
}
