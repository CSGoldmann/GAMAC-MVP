import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Field, H2, ListItem, Notice, P, Row, Screen, Title } from '../components/ui';
import { APP_NAME, APP_NAME_NOTE, COMPANY, OFFLINE_SESSION_DAYS, SUPABASE_URL, backendConfigProblem } from '../config';
import { daysSince, formatDateTime } from '../lib/dates';
import { countUnbacked } from '../storage/types';
import { useApp } from '../state/AppContext';
import { space } from '../theme';

const ROLE_LABELS: Record<string, string> = {
  owner: 'Dueño/a',
  collaborator: 'Colaborador/a',
  advisor: 'Asesor/a (solo lectura)',
  buyer_admin: 'Administrador/a de compras',
  buyer_member: 'Integrante de compras',
};

function hostOf(url: string): string {
  const m = /^https?:\/\/([^/]+)/.exec(url);
  return m ? m[1]! : url || '—';
}

export function AccountScreen() {
  const app = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error' | 'warning' | 'info'; text: string } | null>(null);
  const [unbacked, setUnbacked] = useState<number | null>(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const [faultArmed, setFaultArmed] = useState(false);

  useEffect(() => {
    if (!app.storage) return;
    void countUnbacked(app.storage.store).then(setUnbacked).catch(() => setUnbacked(null));
    setFaultArmed(Boolean(app.faults?.isArmed()));
  }, [app.storage, app.dataVersion, app.faults]);

  // Sesión guardada pero la sincronización está pausada por 401 y no se pudo renovar (M2).
  const needsReauth = Boolean(app.session && app.syncStatus?.authRequired);
  useEffect(() => {
    if (needsReauth && app.session?.email) setEmail((cur) => cur || app.session!.email!);
  }, [needsReauth, app.session]);

  const problem = backendConfigProblem();
  const producers = app.context?.data.organizations.filter((o) => o.kind === 'producer') ?? [];
  const buyers = app.context?.data.organizations.filter((o) => o.kind === 'buyer') ?? [];
  const days = daysSince(app.lastValidationAt);
  const stale = days !== null && days >= OFFLINE_SESSION_DAYS;

  async function signIn() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await app.signIn(email, password);
      setMsg({ kind: r.ok ? 'success' : 'error', text: r.message });
      if (r.ok) setPassword('');
    } finally {
      setBusy(false);
    }
  }

  async function doSignOut() {
    setBusy(true);
    try {
      await app.signOut();
      setConfirmOut(false);
      setMsg({ kind: 'info', text: 'Sesión cerrada en este teléfono. Lo anotado sigue guardado aquí; para respaldarlo vuelve a iniciar sesión con la misma cuenta.' });
    } finally {
      setBusy(false);
    }
  }

  async function syncFirst() {
    const r = await app.syncNow('before_sign_out');
    if (app.storage) setUnbacked(await countUnbacked(app.storage.store));
    setMsg({ kind: r && r.state === 'ok' ? 'success' : 'warning', text: r ? r.message : 'No se pudo sincronizar ahora (sin conexión con el servidor).' });
  }

  return (
    <Screen>
      <Title>Mi cuenta</Title>
      {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}

      {problem ? (
        <Notice kind="warning" title="Servidor sin configurar">
          {`${problem} Mientras tanto la app no puede iniciar sesión ni sincronizar.`}
        </Notice>
      ) : null}

      {!app.session || needsReauth ? (
        <Card>
          <H2>{needsReauth ? 'Vuelve a iniciar sesión' : 'Iniciar sesión'}</H2>
          {needsReauth ? (
            <Notice kind="warning" title="Sesión vencida">
              El servidor ya no acepta la sesión guardada, así que el respaldo está en pausa. Entra de nuevo con la misma cuenta (requiere conexión): lo anotado sigue en este teléfono y se enviará después.
            </Notice>
          ) : (
            <P small muted>
              El primer acceso requiere conexión. Después puedes anotar sin señal con la sesión guardada en este teléfono.
            </P>
          )}
          <Field label="Correo" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="productor1@demo.hortinexo.test" />
          <Field label="Contraseña" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="password" />
          <Button label="Entrar" icon="login" onPress={() => void signIn()} loading={busy} disabled={!email.trim() || !password || Boolean(problem)} />
          {unbacked && !needsReauth ? (
            <Notice kind="warning" title="Registros sin respaldar">
              {`Este teléfono tiene ${unbacked} ${unbacked === 1 ? 'registro' : 'registros'} sin respaldar. Inicia sesión con la misma cuenta para enviarlos; siguen guardados aquí.`}
            </Notice>
          ) : null}
        </Card>
      ) : null}
      {app.session ? (
        <Card>
          <H2>Sesión</H2>
          <Row label="Cuenta" value={app.session.email ?? app.session.userId} />
          <Row label="Última validación en línea" value={app.lastValidationAt ? formatDateTime(app.lastValidationAt) : 'Sin validar'} />
          <P small muted>
            {`Política de sesión sin conexión: puedes seguir anotando con la sesión guardada; tras ${OFFLINE_SESSION_DAYS} días sin validar en línea se pide conectarse para confirmar tu acceso.`}
          </P>
          {stale ? (
            <Notice kind="warning" title="Conéctate para validar tu sesión">
              {`Han pasado ${days} días sin validar la sesión en línea. Tus registros siguen en el teléfono; conéctate y sincroniza.`}
            </Notice>
          ) : null}
          <Button label="Actualizar mi cuenta" icon="account-sync-outline" variant="secondary" loading={busy} onPress={() => void app.refreshContext().then((r) => setMsg({ kind: r.ok ? 'success' : 'warning', text: r.message }))} />
        </Card>
      ) : null}

      <Card>
        <H2>Organización activa</H2>
        {app.activeOrg ? (
          <>
            <Row label="Nombre" value={app.activeOrg.name} strong />
            <Row label="Rol" value={ROLE_LABELS[app.activeOrg.role] ?? app.activeOrg.role} />
            <Row label="Zona" value={[app.activeOrg.comuna, app.activeOrg.region].filter(Boolean).join(', ') || '—'} />
            <Row label="Inventario" value={app.inventoryEnabled ? 'Activado' : 'No activado'} />
            {app.activeOrg.role === 'advisor' ? <P small>Tu rol es de solo lectura: lo que anotes quedará en revisión al sincronizar.</P> : null}
          </>
        ) : app.meta.organizationId ? (
          <P small>{`Vinculado a la organización ${app.meta.organizationId}. Conéctate para ver su nombre.`}</P>
        ) : (
          <P small muted>Aún no hay organización vinculada en este teléfono.</P>
        )}
        {producers.length > 1 ? (
          <View style={{ gap: space.sm }}>
            <P small>Elige la organización productora con que trabajará este teléfono:</P>
            {producers.map((o) => (
              <ListItem
                key={o.organization_id}
                title={`${o.name}${o.organization_id === app.meta.organizationId ? ' (activa)' : ''}`}
                subtitle={ROLE_LABELS[o.role] ?? o.role}
                onPress={() => void app.chooseOrganization(o.organization_id).then((r) => setMsg({ kind: r.ok ? 'success' : 'error', text: r.message }))}
              />
            ))}
          </View>
        ) : null}
        {buyers.length > 0 ? <P small muted>{`También perteneces a ${buyers.length} ${buyers.length === 1 ? 'empresa compradora' : 'empresas compradoras'}: esas se gestionan en el portal web de empresas.`}</P> : null}
      </Card>

      <Card>
        <H2>Este teléfono</H2>
        <Row label="Id de dispositivo" value={app.meta.deviceId ?? 'Se asigna al vincular'} />
        <Row label="Almacenamiento" value={app.storage?.label ?? '—'} />
        {app.storage?.warning ? <Notice kind="warning">{app.storage.warning}</Notice> : null}
        <Row label="Servidor" value={hostOf(SUPABASE_URL)} />
        <Row label="Sin respaldar" value={unbacked === null ? '—' : String(unbacked)} strong />
        <P small muted>Lo que no se ha sincronizado no tiene respaldo en el servidor: si se pierde el teléfono o se borra la app, se pierde.</P>
      </Card>

      {app.session ? (
        <Card>
          <H2>Cerrar sesión</H2>
          {confirmOut ? (
            <View style={{ gap: space.sm }}>
              {unbacked ? (
                <Notice kind="warning" title={`${unbacked} ${unbacked === 1 ? 'registro sin respaldar' : 'registros sin respaldar'}`}>
                  Te recomendamos sincronizar antes. Si cierras sesión, los registros NO se borran: quedan en este teléfono y se enviarán cuando vuelvas a entrar con la misma cuenta.
                </Notice>
              ) : (
                <P small>Todo está respaldado.</P>
              )}
              {unbacked ? <Button label="Sincronizar primero" icon="sync" onPress={() => void syncFirst()} loading={app.syncing} /> : null}
              <Button label={unbacked ? 'Cerrar sesión igualmente' : 'Confirmar cierre de sesión'} variant="danger" icon="logout" onPress={() => void doSignOut()} loading={busy} />
              <Button label="Cancelar" variant="ghost" onPress={() => setConfirmOut(false)} />
            </View>
          ) : (
            <Button label="Cerrar sesión" variant="secondary" icon="logout" onPress={() => setConfirmOut(true)} />
          )}
        </Card>
      ) : null}

      <Card>
        <H2>Herramientas de demostración</H2>
        <P small muted>
          Simula que el teléfono no puede guardar (falta de espacio). El próximo guardado debe fallar SIN mostrar «Guardado en este teléfono» y conservar el formulario (CA10).
        </P>
        <Button
          label={faultArmed ? 'Falla armada: intenta guardar algo' : 'Simular falla en el próximo guardado'}
          variant="ghost"
          icon="flask-outline"
          disabled={faultArmed}
          onPress={() => {
            app.faults?.armFailure();
            setFaultArmed(true);
          }}
        />
      </Card>

      <Card>
        <H2>Acerca de</H2>
        <P>{`${APP_NAME} (${APP_NAME_NOTE}) · ${COMPANY}`}</P>
        <P small muted>MVP académico. Entorno de demostración con datos ficticios. Las sugerencias de la app son por reglas fijas, no inteligencia artificial.</P>
      </Card>
    </Screen>
  );
}
