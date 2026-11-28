'use client';
/** Genera el CSV en el navegador con consultas RLS de la organización activa (lib/data/export.ts). */
import { useState } from 'react';
import { Button } from '@/components/ui';
import { RpcError } from '@/components/feedback';
import { IconDownload } from '@/components/icons';
import { getBrowserClient } from '@/lib/supabase/browser';
import { buildExport, type ExportKind } from '@/lib/data/export';
import type { AppError } from '@/lib/errors';

const LABELS: Record<ExportKind, string> = { documentos: 'Documentos', lineas: 'Líneas', abonos: 'Cobros y pagos' };

export function ExportButton({ orgId, orgSlug, kind, today }: { orgId: string; orgSlug: string; kind: ExportKind; today: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [done, setDone] = useState<number | null>(null);

  async function run() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const r = await buildExport(getBrowserClient(), orgId, kind);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const blob = new Blob([r.data.csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hortinexo_${orgSlug}_${kind}_${today}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDone(r.data.rows);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button onClick={run} disabled={busy}>
        <IconDownload />
        {busy ? 'Generando…' : `Descargar ${LABELS[kind].toLowerCase()} (CSV)`}
      </Button>
      <div aria-live="polite" className="text-sm empty:hidden">
        {done !== null ? `Archivo generado con ${done} fila(s).` : null}
      </div>
      <RpcError error={error} title="No se pudo generar el archivo" />
    </div>
  );
}
