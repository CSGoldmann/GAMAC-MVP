import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { BackButton, Choices, ListItem, Notice, P, Screen, StatusBadge, Title } from '../components/ui';
import { LOCAL_STATUS_LABELS, formatCLP, type LocalRecordStatus } from '../domain';
import { formatDate } from '../lib/dates';
import { historyItems, type HistoryKind } from '../lib/localData';
import { useSnapshot } from '../state/hooks';
import { useNav } from '../state/nav';
import { space } from '../theme';

type KindFilter = 'all' | HistoryKind;
type StatusFilter = 'all' | LocalRecordStatus;

const KIND_OPTIONS: ReadonlyArray<{ value: KindFilter; label: string }> = [
  { value: 'all', label: 'Todo' },
  { value: 'sale', label: 'Ventas' },
  { value: 'expense', label: 'Gastos' },
  { value: 'receipt', label: 'Cobros' },
  { value: 'payment', label: 'Pagos' },
  { value: 'harvest', label: 'Cosechas' },
];

const STATUS_OPTIONS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'Todos' },
  { value: 'needs_review', label: LOCAL_STATUS_LABELS.needs_review },
  { value: 'saved_local', label: LOCAL_STATUS_LABELS.saved_local },
  { value: 'pending', label: LOCAL_STATUS_LABELS.pending },
  { value: 'backed_up', label: LOCAL_STATUS_LABELS.backed_up },
];

const PAGE = 50;

export function HistoryScreen() {
  const nav = useNav();
  const { snap, error } = useSnapshot();
  const [kind, setKind] = useState<KindFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [limit, setLimit] = useState(PAGE);

  const items = useMemo(() => {
    if (!snap) return [];
    return historyItems(snap).filter((i) => (kind === 'all' || i.kind === kind) && (status === 'all' || i.status === status));
  }, [snap, kind, status]);

  return (
    <Screen>
      <BackButton onPress={nav.pop} />
      <Title>Historial</Title>
      <P muted small>Registros guardados en este teléfono, con su estado de respaldo.</P>
      {error ? <Notice kind="error">{error}</Notice> : null}
      <Choices label="Tipo" options={KIND_OPTIONS} value={kind} onChange={(k) => (setKind(k), setLimit(PAGE))} />
      <Choices label="Estado" options={STATUS_OPTIONS} value={status} onChange={(s) => (setStatus(s), setLimit(PAGE))} />
      {snap && items.length === 0 ? <Notice kind="info" title="Sin registros">No hay registros con estos filtros.</Notice> : null}
      <View style={{ gap: space.sm }}>
        {items.slice(0, limit).map((i) => (
          <ListItem
            key={i.key}
            title={i.title}
            subtitle={`${formatDate(i.date)}${i.subtitle ? ' · ' + i.subtitle : ''}`}
            right={i.amount !== null ? <P style={{ fontWeight: '700' }}>{formatCLP(i.amount)}</P> : undefined}
            onPress={() => nav.push({ name: 'record', entity: i.entity, id: i.id })}
            accessibilityLabel={`${i.title}, ${formatDate(i.date)}${i.amount !== null ? ', ' + formatCLP(i.amount) : ''}, estado ${LOCAL_STATUS_LABELS[i.status]}`}
          >
            <StatusBadge status={i.status} />
            {i.reviewMessage ? <P small style={{ color: '#B42318' }}>{i.reviewMessage}</P> : null}
          </ListItem>
        ))}
      </View>
      {items.length > limit ? <P muted small>{`Mostrando ${limit} de ${items.length}.`}</P> : null}
      {items.length > limit ? (
        <View>
          <ListItem title="Mostrar más" onPress={() => setLimit((l) => l + PAGE)} />
        </View>
      ) : null}
    </Screen>
  );
}
