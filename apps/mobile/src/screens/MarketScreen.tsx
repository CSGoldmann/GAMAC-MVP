import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Icon, ListItem, Notice, P, Screen, Title } from '../components/ui';
import { STATUS_LABELS, formatQuantity, statusLabel, unitLabel } from '../domain';
import { formatDateTime } from '../lib/dates';
import { downloadOpportunities, isRequestExpired, listOfferDrafts, readCached, type MarketClient } from '../lib/market';
import { getSupabase } from '../lib/supabase';
import { useApp } from '../state/AppContext';
import { useNav } from '../state/nav';
import { KV, type Cached, type OfferDraft, type SupplierRequest } from '../state/types';
import { colors, space } from '../theme';

function qty(q: string): string {
  try {
    return formatQuantity(q);
  } catch {
    return q;
  }
}

/** Oportunidades de venta descargadas (copia local con fecha) y acceso a pedidos. */
export function MarketScreen() {
  const app = useApp();
  const nav = useNav();
  const orgId = app.meta.organizationId;
  const kv = app.storage?.kv ?? null;
  const [cached, setCached] = useState<Cached<SupplierRequest[]> | null>(null);
  const [drafts, setDrafts] = useState<Record<string, OfferDraft>>({});
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'info' | 'warning' | 'error' | 'success'; text: string } | null>(null);

  const loadLocal = useCallback(async () => {
    if (!kv) return;
    setCached(await readCached<SupplierRequest[]>(kv, KV.opportunities, orgId));
    setDrafts(await listOfferDrafts(kv));
  }, [kv, orgId]);

  const refresh = useCallback(
    async (manual: boolean) => {
      if (!kv || !orgId) return;
      const sb = getSupabase();
      if (!sb || !app.session) {
        if (manual) setMsg({ kind: 'warning', text: 'Para descargar oportunidades inicia sesión (con conexión) en «Mi cuenta».' });
        return;
      }
      setLoading(true);
      try {
        const online = await app.checkOnline();
        if (!online) {
          if (manual) setMsg({ kind: 'warning', text: 'Sin conexión con el servidor: se muestra la última copia descargada.' });
          return;
        }
        const r = await downloadOpportunities(sb as unknown as MarketClient, kv, orgId);
        if (r.ok) {
          setCached(r.value);
          setMsg(manual ? { kind: 'success', text: `Oportunidades actualizadas (${r.value.data.length}).` } : null);
        } else {
          setMsg({ kind: 'error', text: r.message });
        }
      } finally {
        setLoading(false);
      }
    },
    [app, kv, orgId],
  );

  useEffect(() => {
    void loadLocal().then(() => refresh(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kv, orgId]);

  if (!orgId) {
    return (
      <Screen>
        <Title>Comprar y vender</Title>
        <Notice kind="info" title="Falta vincular el teléfono">
          Inicia sesión con conexión en «Mi cuenta» para ver oportunidades de venta de tu organización.
        </Notice>
      </Screen>
    );
  }

  const items = cached?.data ?? [];
  const draftCount = Object.values(drafts).filter((d) => d.organization_id === orgId && !d.server_status).length;

  return (
    <Screen>
      <Title>Comprar y vender</Title>
      <P muted small>Solicitudes de empresas compradoras abiertas o dirigidas a tu organización.</P>
      <Card>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <Icon name="download-outline" color={colors.textMuted} />
          <P small>{cached ? `Copia descargada el ${formatDateTime(cached.downloaded_at)}` : 'Aún no hay oportunidades descargadas en este teléfono.'}</P>
        </View>
        {app.connectivity.backend !== 'reachable' && cached ? (
          <P small muted>Sin conexión confirmada: lo que ves puede estar desactualizado (otra empresa pudo cerrar o cambiar la solicitud).</P>
        ) : null}
        <Button label="Actualizar oportunidades" icon="refresh" variant="secondary" loading={loading} onPress={() => void refresh(true)} disabled={!app.backendConfigured} />
      </Card>
      {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
      {draftCount > 0 ? (
        <Notice kind="info" title="Borradores de oferta">
          {`Tienes ${draftCount} ${draftCount === 1 ? 'borrador guardado' : 'borradores guardados'} solo en este teléfono. Un borrador NO se envía hasta que lo publiques con conexión.`}
        </Notice>
      ) : null}

      {cached && items.length === 0 ? <P muted>No hay solicitudes vigentes para tu organización en la última descarga.</P> : null}
      <View style={{ gap: space.sm }}>
        {items.map((r) => {
          const expired = isRequestExpired(r);
          const draft = drafts[r.id];
          const offerText = r.my_offer
            ? `Tu oferta: ${statusLabel('offer', r.my_offer.status)}`
            : draft && draft.organization_id === orgId
              ? 'Borrador de oferta en este teléfono (no enviado)'
              : null;
          return (
            <ListItem
              key={r.id}
              title={`${r.product_name ?? 'Producto'}${r.variety ? ' ' + r.variety : ''} · ${qty(r.remaining_quantity)} ${unitLabel(r.unit_code, r.remaining_quantity)}`}
              subtitle={`${r.buyer_trade_name ?? 'Empresa compradora'}${r.destination_comuna ? ' · ' + r.destination_comuna : r.destination_region ? ' · ' + r.destination_region : ''} · vence ${formatDateTime(r.expires_at)}`}
              onPress={() => nav.push({ name: 'request', id: r.id })}
            >
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {r.is_direct_to_me ? <P small style={{ fontWeight: '700', color: colors.primary }}>Dirigida a tu organización</P> : null}
                {expired ? <P small style={{ fontWeight: '700', color: colors.error }}>{`Vencida (${STATUS_LABELS.request.expired})`}</P> : null}
              </View>
              {offerText ? <P small>{offerText}</P> : null}
            </ListItem>
          );
        })}
      </View>

      <Card>
        <P style={{ fontWeight: '700' }}>Pedidos</P>
        <P small muted>Pedidos de empresas que eligieron tu oferta. En la app son solo de lectura.</P>
        <Button label="Ver pedidos" icon="clipboard-list-outline" variant="secondary" onPress={() => nav.push({ name: 'orders' })} />
      </Card>
    </Screen>
  );
}
