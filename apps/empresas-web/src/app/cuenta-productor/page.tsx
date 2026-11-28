import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SimpleHeader } from '@/components/brand';
import { Notice } from '@/components/ui';
import { getBuyerContext } from '@/lib/data/context';
import { signOutAction } from '../actions';

export const metadata: Metadata = { title: 'Cuenta de productor' };
export const dynamic = 'force-dynamic';

export default async function ProducerAccountPage() {
  const ctx = await getBuyerContext();
  if (ctx.kind === 'buyer') redirect('/inicio');

  return (
    <>
      <SimpleHeader />
      <main id="contenido" className="mx-auto w-full max-w-xl flex-1 px-4 py-10">
        <h1 className="text-2xl font-bold">
          {ctx.kind === 'producer_only' ? 'Esta cuenta pertenece a un productor' : 'Sin organización compradora'}
        </h1>
        <div className="mt-4">
          {ctx.kind === 'producer_only' ? (
            <Notice tone="info" title="Esta cuenta pertenece a un productor; usa la web del productor.">
              El portal de empresas compradoras solo está disponible para miembros de una organización compradora.
            </Notice>
          ) : (
            <Notice tone="warn" title="Tu usuario no tiene una organización compradora activa.">
              Pide a la administración de compras de tu empresa que te agregue, o al equipo de la demostración que
              revise tu cuenta.
            </Notice>
          )}
        </div>
        <form action={signOutAction} className="mt-6">
          <button type="submit" className="btn btn-primary">
            Cerrar sesión
          </button>
        </form>
      </main>
    </>
  );
}
