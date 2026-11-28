import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Choices, H2, Notice, P, Row, Screen, StatusBadge, Title } from '../components/ui';
import { formatCLP, localSummary, SUMMARY_FORMULA, type LocalSummary } from '../domain';
import { firstDayOfMonthISO, firstDayOfYearISO, formatDate, formatDateTime, todayISO } from '../lib/dates';
import { statusCounts } from '../lib/localData';
import { useApp } from '../state/AppContext';
import { useSnapshot } from '../state/hooks';
import { useNav } from '../state/nav';
import { space } from '../theme';

type PeriodKey = 'month' | 'year';

export function HomeScreen() {
  const app = useApp();
  const nav = useNav();
  const { snap } = useSnapshot();
  const [periodKey, setPeriodKey] = useState<PeriodKey>('month');
  const [summary, setSummary] = useState<LocalSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!app.storage) return;
    const to = todayISO();
    const from = periodKey === 'month' ? firstDayOfMonthISO() : firstDayOfYearISO();
    localSummary(app.storage.store, { from, to })
      .then((s) => (setSummary(s), setError(null)))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [app.storage, app.dataVersion, periodKey]);

  const counts = snap ? statusCounts(snap) : null;
  const notConfigured = !app.meta.organizationId;

  return (
    <Screen>
      <Title>Inicio</Title>
      {app.notice ? (
        <Notice kind="warning" title="Aviso">
          {app.notice}
        </Notice>
      ) : null}
      {notConfigured ? (
        <Notice kind="info" title="Primer uso">
          Inicia sesión con conexión una vez (en «Mi cuenta») para vincular este teléfono a tu organización. Después podrás anotar sin señal.
        </Notice>
      ) : null}

      <Card>
        <H2>Resumen guardado en este teléfono</H2>
        <Choices<PeriodKey>
          label="Período"
          value={periodKey}
          onChange={setPeriodKey}
          options={[
            { value: 'month', label: 'Este mes' },
            { value: 'year', label: 'Este año' },
          ]}
        />
        {error ? <Notice kind="error">{error}</Notice> : null}
        {summary ? (
          <View>
            <P muted small>
              Del {formatDate(summary.period.from)} al {formatDate(summary.period.to)}
            </P>
            <Row label="Ventas registradas" value={formatCLP(summary.sales_clp)} strong />
            <Row label="Cobros registrados" value={formatCLP(summary.receipts_clp)} />
            <Row label="Gastos registrados" value={formatCLP(summary.expenses_clp)} strong />
            <Row label="Pagos registrados" value={formatCLP(summary.payments_clp)} />
            <Row label="Por cobrar (acumulado)" value={formatCLP(summary.receivable_clp)} strong />
            <Row label="Por pagar (acumulado)" value={formatCLP(summary.payable_clp)} strong />
            <Row label="Flujo neto (cobros − pagos)" value={formatCLP(summary.net_cash_flow_clp)} />
            <Row label="Resultado registrado (ventas − gastos)" value={formatCLP(summary.recorded_result_clp)} />
            <View style={{ marginTop: space.sm, gap: space.sm }}>
              <Notice kind={summary.coverage.unsynced_count > 0 || summary.coverage.in_review_count > 0 ? 'warning' : 'info'} title="Cobertura de estas cifras">
                {snap && snap.documents.length === 0 && snap.settlements.length === 0
                  ? 'Calculado solo con lo que hay en este teléfono. Aún no hay ventas, gastos, cobros ni pagos guardados aquí.'
                  : `Calculado solo con lo que hay en este teléfono. ${summary.coverage.note}`}
              </Notice>
              <P muted small>
                {SUMMARY_FORMULA.disclaimer} Una venta no es un cobro: el dinero recibido se anota aparte.
              </P>
            </View>
          </View>
        ) : (
          <P muted>Cargando…</P>
        )}
      </Card>

      <Card>
        <H2>Estado de respaldo</H2>
        <Row label="Último respaldo correcto" value={app.syncStatus?.lastSyncOkAt ? formatDateTime(app.syncStatus.lastSyncOkAt) : 'Nunca'} strong />
        <P small>{app.syncStatus?.message ?? ''}</P>
        {counts ? (
          <View style={{ gap: space.sm, marginTop: space.xs }}>
            {(['saved_local', 'pending', 'backed_up', 'needs_review'] as const).map((s) => (
              <View key={s} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <StatusBadge status={s} />
                <P>{counts[s]}</P>
              </View>
            ))}
          </View>
        ) : null}
        <P muted small>
          Lo que aún no se sincroniza no tiene respaldo en el servidor: si se pierde el teléfono antes de sincronizar, esos registros se pierden.
        </P>
        <Button label="Sincronizar ahora" icon="sync" onPress={() => void app.syncNow('manual')} loading={app.syncing} disabled={!app.backendConfigured} />
        <Button label="Ver estado de sincronización" variant="secondary" icon="cloud-sync-outline" onPress={() => nav.push({ name: 'sync' })} />
      </Card>

      <View style={{ gap: space.sm }}>
        <Button label="Historial de registros" variant="secondary" icon="history" onPress={() => nav.push({ name: 'history' })} />
        <Button label="Cuentas pendientes (por cobrar y por pagar)" variant="secondary" icon="cash-clock" onPress={() => nav.push({ name: 'accounts' })} />
      </View>
    </Screen>
  );
}
