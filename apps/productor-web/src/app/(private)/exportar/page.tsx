import type { Metadata } from 'next';
import { requireProducer } from '@/lib/session';
import { DOCUMENT_EXPORT_COLUMNS, LINE_EXPORT_COLUMNS, SETTLEMENT_EXPORT_COLUMNS, type ExportColumn, type ExportKind } from '@/lib/data/export';
import { todayCL } from '@/lib/format';
import { Alert, Card, DataTable, PageHeader, SectionTitle, td, th } from '@/components/ui';
import { ExportButton } from './export-buttons';

export const metadata: Metadata = { title: 'Exportar' };

const SECTIONS: Array<{ kind: ExportKind; title: string; description: string; columns: ExportColumn[] }> = [
  { kind: 'documentos', title: 'Documentos (ventas y gastos)', description: 'Una fila por documento, incluidas reversas y sustitutos.', columns: DOCUMENT_EXPORT_COLUMNS },
  { kind: 'lineas', title: 'Líneas de documentos', description: 'Una fila por línea; se une a documentos por id_documento.', columns: LINE_EXPORT_COLUMNS },
  { kind: 'abonos', title: 'Cobros y pagos', description: 'Una fila por abono, incluidos los revertidos y los que están en revisión.', columns: SETTLEMENT_EXPORT_COLUMNS },
];

function slug(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40) || 'organizacion'
  );
}

export default async function ExportPage() {
  const s = await requireProducer();
  // La interfaz oculta la página a quien no es titular; el control real está en el servidor:
  // rpc('export_notebook') exige require_role(owner) y deja un registro de auditoría por exportación.
  if (!s.isOwner) {
    return (
      <>
        <PageHeader title="Exportar" />
        <Alert tone="info" title="La exportación es solo para la persona titular">
          Tu rol no permite descargar el cuaderno completo de la organización.
        </Alert>
      </>
    );
  }
  const today = todayCL();
  return (
    <>
      <PageHeader
        title="Exportar el cuaderno"
        description="Descarga tus datos en CSV. El servidor entrega los registros de esta organización solo a la persona titular y deja constancia de cada exportación; el archivo CSV se arma en tu navegador."
      />
      <Alert tone="info" title="Formato">
        <ul className="list-disc pl-5">
          <li>UTF-8 con BOM (se abre bien en Excel), separador coma, comillas dobles según RFC 4180.</li>
          <li>Importes en pesos chilenos enteros, sin separador de miles. Cantidades y precios unitarios con punto decimal (hasta 4 decimales).</li>
          <li>Fechas comerciales AAAA-MM-DD (hora de Chile); marcas de tiempo técnicas en ISO 8601 UTC.</li>
          <li>Las unidades se exportan como código (kg, cajon…) y nunca se convierten.</li>
          <li>Textos que empiezan con =, +, - o @ se anteponen con un apóstrofo para evitar fórmulas en planillas.</li>
        </ul>
      </Alert>
      <div className="mt-6 flex flex-col gap-6">
        {SECTIONS.map((sec) => (
          <Card key={sec.kind}>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <SectionTitle>{sec.title}</SectionTitle>
                <p className="text-ink-muted">{sec.description}</p>
              </div>
              <ExportButton orgId={s.org.organization_id} orgSlug={slug(s.org.name)} kind={sec.kind} today={today} />
            </div>
            <details>
              <summary className="min-h-11 py-2 font-semibold">Columnas ({sec.columns.length})</summary>
              <DataTable caption={`Columnas del archivo ${sec.title}`}>
                <thead>
                  <tr>
                    <th scope="col" className={th}>Columna</th>
                    <th scope="col" className={th}>Contenido</th>
                  </tr>
                </thead>
                <tbody>
                  {sec.columns.map((c) => (
                    <tr key={c.header}>
                      <td className={`${td} font-mono`}>{c.header}</td>
                      <td className={td}>{c.description}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </details>
          </Card>
        ))}
      </div>
    </>
  );
}
