import React from 'react';
import { View } from 'react-native';
import { COMMAND_LABELS, ReviewActions } from '../components/ReviewActions';
import { BackButton, Button, Card, H2, Notice, P, Row, Screen, StatusBadge, Title } from '../components/ui';
import { LOCAL_STATUS_LABELS, formatCLP, type LocalRecord, type OutboxEntry } from '../domain';
import { formatDate, formatDateTime } from '../lib/dates';
import { useApp } from '../state/AppContext';
import { useSnapshot } from '../state/hooks';
import { useNav } from '../state/nav';
import { space } from '../theme';

const STATE_LABELS: Record<string, string> = {
  idle: 'En espera',
  syncing: 'Sincronizando',
  ok: 'Correcto',
  offline: 'Sin conexión con el servidor',
  retrying: 'Reintentando más tarde',
  auth_required: 'Requiere iniciar sesión',
  error: 'Con error',
  not_configured: 'Teléfono sin vincular',
};

function describeEntry(e: OutboxEntry): string {
  const p = e.payload as Record<string, unknown>;
  const parts: string[] = [COMMAND_LABELS[e.command] ?? e.command];
  if (typeof p.total_clp === 'number') parts.push(formatCLP(p.total_clp));
  else if (typeof p.amount_clp === 'number') parts.push(formatCLP(p.amount_clp));
  if (typeof p.occurred_on === 'string') parts.push(formatDate(p.occurred_on));
  return parts.join(' · ');
}

/** Estado de sincronización (14.1, 14.5): pendientes, en revisión, último respaldo y errores. */
export function SyncScreen() {
  const app = useApp();
  const nav = useNav();
  const { snap } = useSnapshot();
  const st = app.syncStatus;
  const pending = snap?.outbox.filter((e) => e.status === 'pending') ?? [];
  const review = snap?.outbox.filter((e) => e.status === 'needs_review') ?? [];
  const recordOf = (e: OutboxEntry): LocalRecord | null => {
    if (!snap) return null;
    const all = [...snap.documents, ...snap.settlements, ...snap.harvests, ...snap.contacts, ...snap.movements] as unknown as LocalRecord[];
    return all.find((r) => r.entity === e.entity && r.id === e.entity_id) ?? null;
  };

  const conn = app.connectivity;
  const connText = !app.backendConfigured
    ? 'Servidor sin configurar'
    : conn.network === 'none'
      ? 'El teléfono no tiene señal'
      : conn.backend === 'reachable'
        ? 'El servidor responde'
        : conn.backend === 'server_error'
          ? 'El servidor responde con errores'
          : conn.backend === 'checking'
            ? 'Comprobando…'
            : conn.backend === 'unreachable'
              ? 'El servidor no responde'
              : 'Sin comprobar';

  return (
    <Screen>
      <BackButton onPress={nav.pop} />
      <Title>Estado de sincronización</Title>

      {st?.authRequired ? (
        <Notice kind="warning" title="Inicia sesión para seguir respaldando">
          <View style={{ gap: space.sm }}>
            <P small>{st.message}</P>
            <Button label="Ir a Mi cuenta" icon="login" onPress={() => nav.open('account')} />
          </View>
        </Notice>
      ) : null}
      {st?.state === 'not_configured' ? (
        <Notice kind="info" title="Teléfono sin vincular">
          Inicia sesión con conexión en «Mi cuenta» para vincular este teléfono a tu organización.
        </Notice>
      ) : null}

      <Card>
        <Row label="Estado" value={st ? STATE_LABELS[st.state] ?? st.state : '—'} strong />
        <Row label="Conexión" value={connText} />
        {conn.checkedAt ? <Row label="Comprobada" value={formatDateTime(conn.checkedAt)} /> : null}
        <Row label="Pendientes de enviar" value={String(st?.pendingCount ?? 0)} strong />
        <Row label="En revisión" value={String(st?.needsReviewCount ?? 0)} strong />
        <Row label="Último respaldo correcto" value={st?.lastSyncOkAt ? formatDateTime(st.lastSyncOkAt) : 'Nunca'} />
        {st?.nextAttemptAt ? <Row label="Próximo reintento" value={formatDateTime(st.nextAttemptAt)} /> : null}
        {st ? <P small>{st.message}</P> : null}
        {st?.lastError ? (
          <Notice kind="warning" title="Último problema">
            {`${st.lastError.message}${st.lastError.http_status ? ` (HTTP ${st.lastError.http_status})` : ''}`}
          </Notice>
        ) : null}
        {app.lastReport ? (
          <P small muted>
            {`Última sincronización: enviados ${app.lastReport.sent}, confirmados ${app.lastReport.confirmed}, en revisión ${app.lastReport.needsReview}, para más tarde ${app.lastReport.retryLater}, recibidos ${app.lastReport.pulled}${app.lastReport.resynced ? ', descarga completa' : ''}. ${app.lastReport.message}`}
          </P>
        ) : null}
        <Button label="Sincronizar ahora" icon="sync" onPress={() => void app.syncNow('manual')} loading={app.syncing} disabled={!app.backendConfigured} />
        {!app.backendConfigured ? <P small muted>Configura el servidor (src/config.ts o .env) para poder sincronizar.</P> : null}
      </Card>

      <Notice kind="info" title="Sin respaldo remoto hasta sincronizar">
        Lo pendiente o en revisión solo existe en este teléfono. Si se pierde o se borra la app antes de sincronizar, esos registros se pierden. Cerrar sesión no borra la cola.
      </Notice>

      <H2>{`Requieren revisión (${review.length})`}</H2>
      {review.length === 0 ? <P muted small>Nada requiere revisión.</P> : null}
      {review.map((e) => {
        const rec = recordOf(e);
        return (
          <Card key={e.operation_id}>
            <StatusBadge status="needs_review" />
            <P style={{ fontWeight: '700' }}>{describeEntry(e)}</P>
            <Notice kind="error" title={e.last_error?.code ?? e.result?.code ?? 'Revisión'}>
              {e.last_error?.message ?? e.result?.message ?? rec?.review?.message ?? 'El servidor no aceptó este cambio.'}
            </Notice>
            {rec ? <Button label="Ver registro" variant="ghost" icon="file-document-outline" onPress={() => nav.push({ name: 'record', entity: rec.entity, id: rec.id })} /> : null}
            <ReviewActions entry={e} record={rec} />
          </Card>
        );
      })}

      <H2>{`Pendientes de enviar (${pending.length})`}</H2>
      {pending.length === 0 ? <P muted small>No hay pendientes.</P> : null}
      {pending.slice(0, 100).map((e) => {
        const rec = recordOf(e);
        return (
          <Card key={e.operation_id}>
            <StatusBadge status={rec?.sync_status === 'saved_local' ? 'saved_local' : 'pending'} />
            <P>{describeEntry(e)}</P>
            <P small muted>
              {`Intentos: ${e.attempts}${e.next_attempt_at ? ` · próximo: ${formatDateTime(e.next_attempt_at)}` : ''}${e.depends_on.length ? ` · depende de ${e.depends_on.length} ${e.depends_on.length === 1 ? 'envío previo' : 'envíos previos'}` : ''}`}
            </P>
            {e.last_error ? <P small>{e.last_error.message}</P> : null}
          </Card>
        );
      })}
      {pending.length > 100 ? <P small muted>{`Y ${pending.length - 100} más.`}</P> : null}

      <Card>
        <H2>Almacenamiento local</H2>
        <Row label="Tipo" value={app.storage?.label ?? '—'} />
        {app.storage?.warning ? <Notice kind="warning">{app.storage.warning}</Notice> : null}
        <Row label="Id de este dispositivo" value={app.meta.deviceId ?? 'Sin asignar'} />
        <P small muted>{`Estados posibles: ${Object.values(LOCAL_STATUS_LABELS).join(' · ')}.`}</P>
      </Card>
    </Screen>
  );
}
