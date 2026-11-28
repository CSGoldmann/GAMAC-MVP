import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { getSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Sin acceso' };

export default async function NoAccessPage() {
  const s = await getSession();
  if (s.kind === 'ready') redirect('/inicio');

  if (s.kind === 'buyer_only') {
    return (
      <Alert tone="warning" title="Esta cuenta pertenece a una empresa compradora; usa el portal empresarial.">
        <p>La web del productor solo muestra información de organizaciones productoras. No se cargó ningún dato.</p>
      </Alert>
    );
  }
  if (s.kind === 'no_org') {
    return (
      <Alert tone="info" title="Tu cuenta no tiene una organización productora activa.">
        <p>Pide a la persona titular de tu organización que te agregue, o contacta a la administración de la demostración.</p>
      </Alert>
    );
  }
  return (
    <Alert tone="error" title="No se pudo cargar tu cuenta">
      <p>{s.error.message}</p>
      <p className="text-ink-muted">Código: {s.error.code}</p>
    </Alert>
  );
}
