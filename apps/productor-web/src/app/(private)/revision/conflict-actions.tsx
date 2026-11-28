'use client';
/**
 * Resolución de «Requiere revisión»:
 * - Contacto (VERSION_CONFLICT): conservar la versión del servidor → rpc resolve_sync_conflict('kept_server');
 *   conservar la mía → sync_push upsert_contact NUEVO con base_version = versión actual del servidor y luego
 *   resolve_sync_conflict('kept_local') (contracts/rpc.md §2). Eliminación local → delete_contact.
 * - Abono mayor que el saldo (SETTLEMENT_EXCEEDS_BALANCE): descartar con sync_push reverse_settlement (el servidor
 *   resuelve el conflicto), o marcarlo revisado sin cambios no se ofrece (el abono seguiría sin sumar).
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ResultMessage, RpcError, useRpcAction } from '@/components/feedback';
import { Button } from '@/components/ui';
import { useSyncPush } from '@/components/use-sync-push';
import { getBrowserClient } from '@/lib/supabase/browser';
import { resolveConflict } from '@/lib/data/conflicts';

export function ContactConflictActions({
  conflictId,
  contactId,
  currentVersion,
  local,
  serverDeleted,
}: {
  conflictId: string;
  contactId: string;
  currentVersion: number | null;
  local: { name: string; phone: string | null; notes: string | null; deleted: boolean };
  serverDeleted: boolean;
}) {
  const router = useRouter();
  const push = useSyncPush();
  const rpc = useRpcAction<unknown>();
  const [step, setStep] = useState<'idle' | 'local_sent'>('idle');
  const busy = push.sending || rpc.sending;

  async function keepServer() {
    await rpc.run(() => resolveConflict(getBrowserClient(), conflictId, 'kept_server'));
  }

  async function keepLocal() {
    if (currentVersion === null) return;
    const r = local.deleted
      ? await push.send('delete_contact', {}, { entityId: contactId, baseVersion: currentVersion })
      : await push.send('upsert_contact', { name: local.name, phone: local.phone, notes: local.notes }, { entityId: contactId, baseVersion: currentVersion });
    if (r && (r.status === 'accepted' || r.status === 'duplicate')) {
      setStep('local_sent');
      await rpc.run(() => resolveConflict(getBrowserClient(), conflictId, 'kept_local'));
    } else if (r?.status === 'conflict') {
      // Volvió a cambiar en el servidor: hay un conflicto nuevo con la versión vigente.
      router.refresh();
    }
  }

  return (
    <div className="mt-3 flex flex-col gap-2">
      <ResultMessage view={push.view} />
      <RpcError error={rpc.error} title="No se pudo marcar el conflicto como resuelto" />
      {step === 'local_sent' && !rpc.error ? <p className="text-sm text-ink-muted">Tu versión quedó guardada en el servidor.</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={keepServer} disabled={busy}>
          Conservar la versión del servidor
        </Button>
        {serverDeleted && !local.deleted ? (
          <p className="text-sm text-ink-muted">El contacto fue eliminado en el servidor y no se restaura automáticamente: créalo de nuevo si lo necesitas.</p>
        ) : (
          <Button onClick={keepLocal} disabled={busy || currentVersion === null}>
            {busy ? 'Enviando…' : local.deleted ? 'Eliminar de todas formas' : 'Conservar mi versión'}
          </Button>
        )}
      </div>
    </div>
  );
}

export function SettlementConflictActions({ settlementId, alreadyClosed, conflictId }: { settlementId: string; alreadyClosed: boolean; conflictId: string }) {
  const router = useRouter();
  const push = useSyncPush();
  const rpc = useRpcAction<unknown>();
  const busy = push.sending || rpc.sending;

  async function discard() {
    const r = await push.send('reverse_settlement', { settlement_id: settlementId, reason: 'Abono en revisión descartado: superaba el saldo' });
    if (r && (r.status === 'accepted' || r.status === 'duplicate')) router.refresh();
  }

  return (
    <div className="mt-3 flex flex-col gap-2">
      <ResultMessage view={push.view} />
      <RpcError error={rpc.error} />
      <div className="flex flex-wrap gap-2">
        {alreadyClosed ? (
          <Button variant="secondary" onClick={() => rpc.run(() => resolveConflict(getBrowserClient(), conflictId, 'discarded'))} disabled={busy}>
            Marcar como revisado (el abono ya no está en revisión)
          </Button>
        ) : (
          <Button variant="danger" onClick={discard} disabled={busy}>
            {busy ? 'Enviando…' : 'Descartar este abono'}
          </Button>
        )}
      </div>
    </div>
  );
}
