import type { Metadata } from 'next';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { SimpleHeader } from '@/components/brand';
import { Notice } from '@/components/ui';
import { isPlaceholderBackend } from '@/lib/env';
import { signInAction } from './actions';

export const metadata: Metadata = { title: 'Iniciar sesión' };
export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = typeof sp.next === 'string' ? sp.next : '';
  const placeholder = isPlaceholderBackend();

  return (
    <>
      <SimpleHeader />
      <main id="contenido" className="mx-auto w-full max-w-md flex-1 px-4 py-10">
        <h1 className="text-3xl font-bold">Iniciar sesión</h1>
        <p className="mt-2 text-ink-2">
          Portal para empresas compradoras: busca proveedores, solicita cotizaciones, compara ofertas y sigue tus pedidos.
        </p>

        {placeholder ? (
          <div className="mt-6">
            <Notice tone="warn" title="Backend no configurado">
              Esta instalación usa valores de relleno. Define NEXT_PUBLIC_SUPABASE_URL y
              NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY para conectar con Supabase.
            </Notice>
          </div>
        ) : null}

        <div className="card mt-6">
          <ActionForm
            action={signInAction}
            fieldLabels={{ email: 'Correo', password: 'Contraseña' }}
            submit={<SubmitButton pendingText="Ingresando…">Ingresar</SubmitButton>}
          >
            <input type="hidden" name="next" value={next} />
            <div>
              <label className="field-label" htmlFor="email">
                Correo
              </label>
              <input id="email" name="email" type="email" autoComplete="username" required className="input" />
            </div>
            <div>
              <label className="field-label" htmlFor="password">
                Contraseña
              </label>
              <input id="password" name="password" type="password" autoComplete="current-password" required className="input" />
            </div>
          </ActionForm>
        </div>

        <div className="mt-6 space-y-2 text-sm text-ink-2">
          <p>
            No hay registro público: las cuentas empresariales de esta demostración las crea el equipo de GAMAC. Usa
            las credenciales de demostración que te entregaron.
          </p>
          <p>Si tu cuenta pertenece a un productor, ingresa por la web del productor.</p>
        </div>
      </main>
    </>
  );
}
