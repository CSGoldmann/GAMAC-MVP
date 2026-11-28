'use client';

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="contenido" className="mx-auto w-full max-w-xl flex-1 px-4 py-12">
      <h1 className="text-2xl font-bold">Algo salió mal</h1>
      <p className="mt-2 text-ink-2">
        No se pudo completar la carga. Si el problema continúa, revisa tu conexión o vuelve a iniciar sesión.
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={reset}>
          Reintentar
        </button>
        <a href="/inicio" className="btn btn-secondary">
          Ir al inicio
        </a>
      </div>
    </main>
  );
}
