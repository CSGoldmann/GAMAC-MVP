import Link from 'next/link';

export default function NotFound() {
  return (
    <main id="contenido" className="mx-auto w-full max-w-xl flex-1 px-4 py-16 text-center">
      <h1 className="text-2xl font-bold">Página no encontrada</h1>
      <p className="mt-2 text-ink-muted">La dirección no existe o ya no está disponible.</p>
      <p className="mt-4">
        <Link href="/inicio" className="font-semibold underline">
          Ir al inicio
        </Link>
      </p>
    </main>
  );
}
