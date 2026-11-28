import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Button, BackButton, Choices, ListItem, Notice, P, Screen, StatusBadge, Title } from '../components/ui';
import { formatCLP } from '../domain';
import { formatDate, todayISO } from '../lib/dates';
import { counterpartyLabel, describeDocument, openBalances } from '../lib/localData';
import { useSnapshot } from '../state/hooks';
import { useNav } from '../state/nav';
import { space } from '../theme';

type Side = 'sale' | 'expense';

/** Cuentas pendientes locales: ventas por cobrar y gastos por pagar, con acción de abonar. */
export function AccountsScreen() {
  const nav = useNav();
  const { snap, error } = useSnapshot();
  const [side, setSide] = useState<Side>('sale');
  const list = useMemo(() => (snap ? openBalances(snap, side) : []), [snap, side]);
  const total = list.reduce((acc, o) => acc + o.balance.balance_clp, 0);
  const today = todayISO();

  return (
    <Screen>
      <BackButton onPress={nav.pop} />
      <Title>Cuentas pendientes</Title>
      {error ? <Notice kind="error">{error}</Notice> : null}
      <Choices<Side>
        label="Ver"
        value={side}
        onChange={setSide}
        options={[
          { value: 'sale', label: 'Por cobrar' },
          { value: 'expense', label: 'Por pagar' },
        ]}
      />
      <Notice kind="info" title={side === 'sale' ? `Por cobrar: ${formatCLP(total)}` : `Por pagar: ${formatCLP(total)}`}>
        Calculado con lo guardado en este teléfono. Los abonos en revisión no descuentan el saldo. Un pedido «entregado» no significa cobrado.
      </Notice>
      {snap && list.length === 0 ? <P muted>{side === 'sale' ? 'No hay ventas con saldo por cobrar.' : 'No hay gastos con saldo por pagar.'}</P> : null}
      <View style={{ gap: space.sm }}>
        {snap
          ? list.map((o) => {
              const due = o.doc.due_on ?? null;
              const overdue = due !== null && due < today;
              return (
                <ListItem
                  key={o.doc.id}
                  title={`${counterpartyLabel(snap, o.doc) ?? 'Sin nombre'} · ${formatCLP(o.balance.balance_clp)}`}
                  subtitle={`${formatDate(o.doc.occurred_on)} · ${describeDocument(snap, o.doc)} · total ${formatCLP(o.doc.total_clp)}${due ? ` · vence ${formatDate(due)}${overdue ? ' (vencido)' : ''}` : ''}`}
                  onPress={() => nav.push({ name: 'record', entity: 'financial_documents', id: o.doc.id })}
                >
                  <StatusBadge status={o.record.sync_status} />
                  <Button
                    label={side === 'sale' ? 'Registrar cobro' : 'Registrar pago'}
                    icon="cash-plus"
                    variant="secondary"
                    onPress={() => nav.push({ name: 'settlement', kind: side === 'sale' ? 'receipt' : 'payment', documentId: o.doc.id })}
                  />
                </ListItem>
              );
            })
          : null}
      </View>
    </Screen>
  );
}
