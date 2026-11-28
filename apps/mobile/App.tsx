import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ConnectionBar, Header, TabBar } from './src/components/Shell';
import { Notice } from './src/components/ui';
import { AccountScreen } from './src/screens/AccountScreen';
import { AccountsScreen } from './src/screens/AccountsScreen';
import { ExpenseForm } from './src/screens/ExpenseForm';
import { HarvestForm } from './src/screens/HarvestForm';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { MarketScreen } from './src/screens/MarketScreen';
import { NoteScreen } from './src/screens/NoteScreen';
import { OrdersScreen } from './src/screens/OrdersScreen';
import { RecordScreen } from './src/screens/RecordScreen';
import { RequestScreen } from './src/screens/RequestScreen';
import { SaleForm } from './src/screens/SaleForm';
import { SettlementForm } from './src/screens/SettlementForm';
import { SyncScreen } from './src/screens/SyncScreen';
import { AppProvider, useApp } from './src/state/AppContext';
import { NavProvider, useNav, type Route } from './src/state/nav';
import { colors, font, space } from './src/theme';

function renderRoute(route: Route) {
  switch (route.name) {
    case 'home':
      return <HomeScreen />;
    case 'sync':
      return <SyncScreen />;
    case 'history':
      return <HistoryScreen />;
    case 'accounts':
      return <AccountsScreen />;
    case 'record':
      return <RecordScreen entity={route.entity} id={route.id} />;
    case 'note':
      return <NoteScreen />;
    case 'sale':
      return <SaleForm prefill={route.prefill ?? null} />;
    case 'expense':
      return <ExpenseForm prefill={route.prefill ?? null} />;
    case 'settlement':
      return <SettlementForm kind={route.kind} documentId={route.documentId ?? null} />;
    case 'harvest':
      return <HarvestForm />;
    case 'market':
      return <MarketScreen />;
    case 'request':
      return <RequestScreen id={route.id} />;
    case 'orders':
      return <OrdersScreen />;
    case 'account':
      return <AccountScreen />;
  }
}

function Main() {
  const app = useApp();
  const nav = useNav();
  if (app.initError) {
    return (
      <View style={styles.center}>
        <Notice kind="error" title="No se pudo abrir el almacenamiento local">
          {app.initError}
        </Notice>
      </View>
    );
  }
  if (!app.ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} size="large" />
        <Text style={styles.loading}>Abriendo los datos de este teléfono…</Text>
      </View>
    );
  }
  // key: cada pantalla se monta de nuevo al cambiar de ruta (formularios limpios).
  return (
    <View style={{ flex: 1 }} key={`${nav.tab}:${nav.depth}:${JSON.stringify(nav.route)}`}>
      {renderRoute(nav.route)}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <NavProvider>
          <View style={styles.root}>
            <StatusBar style="light" />
            <Header />
            <ConnectionBar />
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
              <Main />
            </KeyboardAvoidingView>
            <TabBar />
          </View>
        </NavProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.md, backgroundColor: colors.background },
  loading: { fontSize: font.body, color: colors.textMuted },
});
