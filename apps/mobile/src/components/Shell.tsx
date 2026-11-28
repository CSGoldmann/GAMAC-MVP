import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APP_NAME } from '../config';
import { formatDateTime } from '../lib/dates';
import { useApp } from '../state/AppContext';
import { useNav, type TabName } from '../state/nav';
import { TOUCH, colors, font, space } from '../theme';
import { Icon, type IconName } from './ui';

export function DemoBanner() {
  return (
    <View style={styles.demo} accessibilityRole="text" accessibilityLabel="Entorno de demostración, datos ficticios">
      <Icon name="flask-outline" size={18} color="#7A4E10" />
      <Text style={styles.demoText}>Entorno de demostración — datos ficticios</Text>
    </View>
  );
}

/** Estado de conexión comprobado contra el servidor (no basta con detectar Wi-Fi). */
export function ConnectionBar() {
  const { connectivity, syncing, syncStatus, backendConfigured, storage } = useApp();
  const nav = useNav();
  let icon: IconName = 'help-circle-outline';
  let text = 'Comprobando conexión…';
  let fg: string = colors.textMuted;
  if (!backendConfigured || connectivity.backend === 'not_configured') {
    icon = 'cog-outline';
    text = 'Servidor sin configurar: solo funciones locales';
    fg = '#7A4E10';
  } else if (syncing) {
    icon = 'sync';
    text = 'Sincronizando…';
    fg = colors.primary;
  } else if (connectivity.network === 'none') {
    icon = 'wifi-off';
    text = 'Sin señal: lo que anotes queda guardado en este teléfono';
    fg = '#7A4E10';
  } else if (connectivity.backend === 'reachable') {
    icon = 'cloud-check-outline';
    text = `Servidor alcanzable (comprobado ${formatDateTime(connectivity.checkedAt).slice(-5)})`;
    fg = colors.success;
  } else if (connectivity.backend === 'unreachable') {
    icon = 'cloud-off-outline';
    text = 'El servidor no responde: trabajando en este teléfono';
    fg = '#7A4E10';
  } else if (connectivity.backend === 'server_error') {
    icon = 'cloud-alert';
    text = 'El servidor tiene problemas: se reintentará';
    fg = colors.error;
  }
  const pending = syncStatus?.pendingCount ?? 0;
  const review = syncStatus?.needsReviewCount ?? 0;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${text}. ${pending} pendientes, ${review} en revisión. Abrir estado de sincronización`}
        onPress={() => nav.open('home', { name: 'sync' })}
        style={styles.conn}
      >
        <Icon name={icon} size={20} color={fg} />
        <Text style={[styles.connText, { color: fg }]} numberOfLines={2}>
          {text}
        </Text>
        {pending > 0 ? (
          <View style={styles.pill}>
            <Icon name="clock-outline" size={16} color="#7A4E10" />
            <Text style={styles.pillText}>{pending}</Text>
          </View>
        ) : null}
        {review > 0 ? (
          <View style={[styles.pill, { backgroundColor: colors.errorBg }]}>
            <Icon name="alert-circle" size={16} color={colors.error} />
            <Text style={[styles.pillText, { color: colors.error }]}>{review}</Text>
          </View>
        ) : null}
      </Pressable>
      {storage?.warning ? (
        <View style={styles.storageWarn}>
          <Icon name="web" size={16} color="#7A4E10" />
          <Text style={styles.storageWarnText}>{storage.warning}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function Header() {
  const insets = useSafeAreaInsets();
  const { activeOrg } = useApp();
  return (
    <View style={{ paddingTop: insets.top, backgroundColor: colors.primary }}>
      <View style={styles.header}>
        <Icon name="sprout" size={26} color={colors.onPrimary} />
        <View style={{ flex: 1 }}>
          <Text style={styles.brand} accessibilityRole="header">
            {APP_NAME}
          </Text>
          {activeOrg ? (
            <Text style={styles.org} numberOfLines={1}>
              {activeOrg.name}
            </Text>
          ) : null}
        </View>
      </View>
      <DemoBanner />
    </View>
  );
}

const TABS: Array<{ tab: TabName; label: string; icon: IconName }> = [
  { tab: 'home', label: 'Inicio', icon: 'home-variant' },
  { tab: 'note', label: 'Anotar', icon: 'pencil-plus' },
  { tab: 'market', label: 'Comprar y vender', icon: 'storefront-outline' },
  { tab: 'account', label: 'Mi cuenta', icon: 'account-circle-outline' },
];

export function TabBar() {
  const insets = useSafeAreaInsets();
  const nav = useNav();
  return (
    <View style={[styles.tabbar, { paddingBottom: Math.max(insets.bottom, 4) }]} accessibilityRole="tablist">
      {TABS.map((t) => {
        const active = nav.tab === t.tab;
        return (
          <Pressable
            key={t.tab}
            accessibilityRole="tab"
            accessibilityLabel={t.label}
            accessibilityState={{ selected: active }}
            onPress={() => nav.setTab(t.tab)}
            style={({ pressed }) => [styles.tab, pressed && { backgroundColor: colors.infoBg }]}
          >
            <Icon name={t.icon} size={26} color={active ? colors.primary : colors.textMuted} />
            <Text style={[styles.tabText, active && styles.tabTextActive]} numberOfLines={2}>
              {t.label}
            </Text>
            {active ? <View style={styles.tabIndicator} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm },
  brand: { color: colors.onPrimary, fontSize: font.h2, fontWeight: '800' },
  org: { color: '#DCEBDD', fontSize: font.small },
  demo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#F6E3B8', paddingVertical: 6, paddingHorizontal: space.md },
  demoText: { color: '#5C3B0C', fontSize: font.small, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  conn: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, minHeight: TOUCH, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  connText: { flex: 1, fontSize: font.small, fontWeight: '700' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: colors.warningBg, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2 },
  pillText: { fontSize: font.small, fontWeight: '800', color: '#7A4E10' },
  storageWarn: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', backgroundColor: colors.warningBg, paddingHorizontal: space.lg, paddingVertical: 6 },
  storageWarnText: { flex: 1, fontSize: 13, color: '#5C3B0C', lineHeight: 18 },
  tabbar: { flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 60, paddingTop: 6, paddingHorizontal: 2 },
  tabText: { fontSize: 13, color: colors.textMuted, textAlign: 'center', fontWeight: '600' },
  tabTextActive: { color: colors.primary, fontWeight: '800' },
  tabIndicator: { position: 'absolute', top: 0, left: '20%', right: '20%', height: 3, backgroundColor: colors.primary, borderRadius: 2 },
});
