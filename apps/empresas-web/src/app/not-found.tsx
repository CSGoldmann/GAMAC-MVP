import Link from 'next/link';

export default function NotFound() {
  return (
    <main id="contenido" className="mx-auto w-full max-w-xl flex-1 px-4 py-12">
      <h1 className="text-2xl font-bold">No encontrado o no disponible</h1>
      <p className="mt-2 text-ink-2">
        El recurso no existe, fue retirado por su titular o no está disponible para tu organización.
      </p>
      <Link href="/inicio" className="btn btn-primary mt-6">
        Volver al inicio
      </Link>
    </main>
  );
}
