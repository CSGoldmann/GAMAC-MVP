import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Brand } from '@/components/chrome';
import { Alert, Card } from '@/components/ui';
import { getPublicEnv } from '@/lib/env';
import { safeInternalPath } from '@/lib/safe-redirect';
import { createClient } from '@/lib/supabase/server';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Iniciar sesión' };
export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  // Se filtra también al renderizar (y otra vez en la Server Action): nunca llega un destino externo al formulario.
  const next = safeInternalPath(typeof sp.next === 'string' ? sp.next : undefined, '/inicio');
  const env = getPublicEnv();

  if (env && !env.isPlaceholder) {
    const sb = await createClient();
    const { data } = await sb.auth.getClaims().catch(() => ({ data: null }));
    if (data?.claims?.sub) redirect('/inicio');
  }

  return (
    <main id="contenido" className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
      <div className="mb-6">
        <Brand subtitle="Web del productor" />
      </div>
      <Card>
        <h1 className="mb-1 text-2xl font-bold">Iniciar sesión</h1>
        <p className="mb-5 text-ink-muted">
          Ingresa con el correo y la contraseña de tu organización productora. No hay registro público: las cuentas las
          crea la administración.
        </p>
        {!env || env.isPlaceholder ? (
          <div className="mb-4">
            <Alert tone="warning" title="Backend no configurado">
              Esta instalación usa valores de relleno. Define NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
              de un proyecto Supabase real y vuelve a compilar.
            </Alert>
          </div>
        ) : null}
        <LoginForm next={next} />
      </Card>
      <p className="mt-6 text-sm text-ink-muted">
        ¿Eres una empresa compradora? Usa el portal empresarial de HortiNexo.
      </p>
    </main>
  );
}
