'use client';
import { Alert, Button } from '@/components/ui';

/** Límite de error de las páginas privadas: mensaje claro y reintento, sin detalles técnicos sensibles. */
export default function PrivateError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="error" title="Algo salió mal al cargar esta página">
        <p>Puede ser un problema de conexión con el servidor. Inténtalo de nuevo.</p>
        {error.digest ? <p className="text-ink-muted">Referencia: {error.digest}</p> : null}
      </Alert>
      <div>
        <Button onClick={reset}>Reintentar</Button>
      </div>
    </div>
  );
}
