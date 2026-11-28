import type { Metadata } from 'next';
import Link from 'next/link';
import { Brand } from '@/components/chrome';
import { Card } from '@/components/ui';

export const metadata: Metadata = { title: 'Acerca de' };

export default function AboutPage() {
  return (
    <main id="contenido" className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
      <div className="mb-6">
        <Brand subtitle="Web del productor" />
      </div>
      <Card>
        <h1 className="mb-3 text-2xl font-bold">Acerca de HortiNexo</h1>
        <div className="flex flex-col gap-3 text-ink">
          <p>
            <strong>HortiNexo</strong> es un <strong>nombre provisional</strong>. Es un MVP académico de <strong>GAMAC</strong> que
            conecta a productores hortícolas con empresas compradoras y ofrece un cuaderno financiero simple.
          </p>
          <p>
            Este sitio es un <strong>entorno de demostración</strong>: todos los datos son ficticios. No registres datos reales ni
            compras reales.
          </p>
          <h2 className="mt-2 text-lg font-bold">Privacidad de tu información</h2>
          <ul className="list-disc pl-6">
            <li>Tu cuaderno (ventas, gastos, cobros, pagos, contactos e inventario) es privado de tu organización.</li>
            <li>
              Las empresas compradoras solo ven tu <strong>ficha comercial</strong> si decides publicarla: nombre comercial,
              descripción, región y comuna, condiciones logísticas, productos y disponibilidad que tú publiques.
            </li>
            <li>Nunca se exponen tus costos, gastos, deudas, contactos, clientes ni tu dirección exacta.</li>
            <li>Las sugerencias del sistema son «Sugerencia por reglas»: no hay inteligencia artificial ni aprendizaje automático.</li>
          </ul>
          <p>
            Las referencias de precios mayoristas provienen de ODEPA (Ministerio de Agricultura de Chile), con su fuente, fecha y
            licencia CC BY indicadas en cada consulta.
          </p>
          <p>
            <Link href="/login" className="underline">
              Volver a iniciar sesión
            </Link>
          </p>
        </div>
      </Card>
    </main>
  );
}
