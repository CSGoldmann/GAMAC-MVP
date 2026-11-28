import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { BackButton, Button, Card, Notice, P, Row, Screen, Title } from '../components/ui';
import { formatCLP, formatQuantity, statusLabel, unitLabel } from '../domain';
import { formatDateTime } from '../lib/dates';
import { downloadOrders, readCached, type MarketClient } from '../lib/market';
import { getSupabase } from '../lib/supabase';
import { useApp } from '../state/AppContext';
import { useNav } from '../state/nav';
import { KV, type Cached, type Order } from '../state/types';
import { space } from '../theme';

function qty(q: string): string {
  try {
    return formatQuantity(q);
  } catch {
    return q;
  }
}

const RESERVATION_LABELS: Record<string, string> = {
  active: 'Stock reservado',
  consumed: 'Reserva convertida en salida',
  released: 'Reserva liberada',
};

/** Pedidos del lado proveedor: SOLO LECTURA en la app (confirmar requiere conexión y la web). */
export function OrdersScreen() {
  const app = useApp();
  const nav = useNav();
  const kv = app.storage?.kv ?? null;
  const orgId = app.meta.organizationId;
  const [cached, setCached] = useState<Cached<Order[]> | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const refresh = useCallback(
    async (manual: boolean) => {
      if (!kv || !orgId) return;
      const sb = getSupabase();
      if (!sb || !app.session) {
        if (manual) setMsg('Para descargar pedidos inicia sesión (con conexión) en «Mi cuenta».');
        return;
      }
      setLoading(true);
      try {
        if (!(await app.checkOnline())) {
          if (manual) setMsg('Sin conexión con el servidor: se muestra la última copia descargada.');
          return;
        }
        const r = await downloadOrders(sb as unknown as MarketClient, kv, orgId);
        if (r.ok) {
          setCached(r.value);
          setMsg(null);
        } else setMsg(r.message);
      } finally {
        setLoading(false);
      }
    },
    [app, kv, orgId],
  );

  useEffect(() => {
    if (!kv) return;
    void readCached<Order[]>(kv, KV.orders, orgId).then((c) => {
      setCached(c);
      void refresh(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kv, orgId]);

  const items = cached?.data ?? [];

  return (
    <Screen>
      <BackButton onPress={nav.pop} />
      <Title>Pedidos</Title>
      <Notice kind="warning" title="Solo lectura">
        Confirmar pedido requiere conexión. Confírmalo, registra la entrega o complétalo desde la web del productor.
      </Notice>
      <P small muted>{cached ? `Copia descargada el ${formatDateTime(cached.downloaded_at)}.` : 'Aún no hay pedidos descargados en este teléfono.'}</P>
      <Button label="Actualizar pedidos" icon="refresh" variant="secondary" loading={loading} onPress={() => void refresh(true)} disabled={!app.backendConfigured || !orgId} />
      {msg ? <Notice kind="info">{msg}</Notice> : null}
      {cached && items.length === 0 ? <P muted>No hay pedidos para tu organización.</P> : null}
      <View style={{ gap: space.sm }}>
        {items.map((o) => (
          <Card key={o.id}>
            <P style={{ fontWeight: '700' }}>{`${o.product_name ?? 'Producto'} · ${qty(o.quantity)} ${unitLabel(o.unit_code, o.quantity)}`}</P>
            <Row label="Empresa" value={o.buyer_trade_name ?? '—'} />
            <Row label="Estado" value={statusLabel('order', o.status)} strong />
            <Row label="Total" value={formatCLP(o.total_clp)} />
            {o.status === 'awaiting_supplier' && o.confirm_deadline ? <Row label="Confirmar antes de" value={formatDateTime(o.confirm_deadline)} /> : null}
            {o.delivered_at ? <Row label="Entregado" value={formatDateTime(o.delivered_at)} /> : null}
            {o.cancelled_at ? <Row label="Cancelado" value={`${formatDateTime(o.cancelled_at)}${o.cancelled_reason ? ' · ' + o.cancelled_reason : ''}`} /> : null}
            {app.inventoryEnabled && o.reservation_status ? <Row label="Inventario" value={RESERVATION_LABELS[o.reservation_status] ?? o.reservation_status} /> : null}
            {o.status === 'delivered' || o.status === 'completed' ? (
              <P small muted>«Entregado» no significa «cobrado»: el cobro se anota aparte sobre la venta del pedido.</P>
            ) : null}
            {o.sale_document_id ? (
              <Button
                label="Ver la venta generada"
                variant="ghost"
                icon="file-document-outline"
                onPress={() => nav.open('home', { name: 'record', entity: 'financial_documents', id: o.sale_document_id! })}
              />
            ) : null}
          </Card>
        ))}
      </View>
    </Screen>
  );
}
