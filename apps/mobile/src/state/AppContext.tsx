/**
 * Estado global de la app: almacenamiento local, motor de sincronización, sesión,
 * conectividad comprobada contra el backend y disparadores de sincronización (14.1):
 *  - al abrir la app;
 *  - al recuperar conectividad (NetInfo) Y comprobar que el backend responde;
 *  - tras guardar algo con conexión;
 *  - al volver a primer plano y, mientras hay pendientes, cada cierto tiempo;
 *  - con el botón «Sincronizar ahora».
 */

import NetInfo from '@react-native-community/netinfo';
import type { Session } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { FOREGROUND_RETRY_MS, REQUEST_TIMEOUT_MS, isBackendConfigured } from '../config';
import { CommandValidationError, DEFAULT_META, SyncEngine, configureSyncContext, type SyncMeta, type SyncReport, type SyncStatus } from '../domain';
import { recoverPausedAuth } from '../lib/authRecovery';
import { businessMessage } from '../lib/rpcErrors';
import { checkBackendReachable, getSupabase, lastRetryAfter } from '../lib/supabase';
import { abortableWithTimeout, withTimeout } from '../lib/timeout';
import { SupabaseTransport } from '../lib/transport';
import { commandDeps } from '../lib/uuid';
import { createStorage } from '../storage/createStorage';
import { FaultInjectingStore, countUnbacked, wipeLocalStore, type StorageBundle } from '../storage/types';
import { WEB_STORE_KEY } from '../storage/webStore';
import { KV, type Cached, type MyContext, type MyContextOrg } from './types';

export type BackendState = 'unknown' | 'checking' | 'reachable' | 'unreachable' | 'server_error' | 'not_configured';

export interface Connectivity {
  /** Lo que informa el sistema operativo (no prueba alcance real). */
  network: 'unknown' | 'none' | 'yes';
  backend: BackendState;
  checkedAt: string | null;
}

export interface SessionInfo {
  userId: string;
  email: string | null;
  /** Cerró sesión a propósito (el titular se recuerda solo para aislar datos entre cuentas). */
  signedOut?: boolean;
}

interface AppValue {
  ready: boolean;
  initError: string | null;
  storage: StorageBundle | null;
  faults: FaultInjectingStore | null;
  engine: SyncEngine | null;
  backendConfigured: boolean;
  /** Sesión guardada en el teléfono (aunque no se pueda validar sin conexión). */
  session: SessionInfo | null;
  lastValidationAt: string | null;
  context: Cached<MyContext> | null;
  meta: SyncMeta;
  activeOrg: MyContextOrg | null;
  inventoryEnabled: boolean;
  connectivity: Connectivity;
  syncStatus: SyncStatus | null;
  lastReport: SyncReport | null;
  syncing: boolean;
  /** Cambia tras cada escritura o sincronización: las pantallas recargan sus datos. */
  dataVersion: number;
  notice: string | null;
  setNotice(msg: string | null): void;
  checkOnline(): Promise<boolean>;
  syncNow(reason?: string): Promise<SyncReport | null>;
  afterLocalWrite(): void;
  refresh(): Promise<void>;
  signIn(email: string, password: string): Promise<{ ok: boolean; message: string }>;
  signOut(): Promise<void>;
  chooseOrganization(orgId: string): Promise<{ ok: boolean; message: string }>;
  refreshContext(): Promise<{ ok: boolean; message: string }>;
}

const AppCtx = createContext<AppValue | null>(null);

export function useApp(): AppValue {
  const v = useContext(AppCtx);
  if (!v) throw new Error('useApp fuera de AppProvider');
  return v;
}

function sessionInfo(s: Session | null): SessionInfo | null {
  return s?.user ? { userId: s.user.id, email: s.user.email ?? null } : null;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [storage, setStorage] = useState<StorageBundle | null>(null);
  const [faults, setFaults] = useState<FaultInjectingStore | null>(null);
  const [engine, setEngine] = useState<SyncEngine | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [lastValidationAt, setLastValidationAt] = useState<string | null>(null);
  const [context, setContext] = useState<Cached<MyContext> | null>(null);
  const [orgInfo, setOrgInfo] = useState<Record<string, unknown> | null>(null);
  const [meta, setMeta] = useState<SyncMeta>({ ...DEFAULT_META });
  const [connectivity, setConnectivity] = useState<Connectivity>({ network: 'unknown', backend: isBackendConfigured() ? 'unknown' : 'not_configured', checkedAt: null });
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [lastReport, setLastReport] = useState<SyncReport | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  const refs = useRef<{ storage: StorageBundle | null; engine: SyncEngine | null; syncing: Promise<SyncReport | null> | null; backend: BackendState }>({
    storage: null,
    engine: null,
    syncing: null,
    backend: 'unknown',
  });

  const backendConfigured = isBackendConfigured();

  // ─────────────── Inicialización ───────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const bundle = await createStorage();
        const faulty = new FaultInjectingStore(bundle.store);
        const wrapped: StorageBundle = { ...bundle, store: faulty };
        const transport = new SupabaseTransport({
          getClient: () => getSupabase(),
          getRetryAfter: lastRetryAfter,
          timeoutMs: REQUEST_TIMEOUT_MS,
          onBootstrap: async ({ organization }) => {
            const now = new Date().toISOString();
            if (organization) await bundle.kv.set(KV.orgInfo, { ...organization, downloaded_at: now });
            await bundle.kv.set(KV.catalogAt, now);
          },
        });
        const eng = new SyncEngine({ store: faulty, transport });
        if (cancelled) return;
        refs.current.storage = wrapped;
        refs.current.engine = eng;
        setStorage(wrapped);
        setFaults(faulty);
        setEngine(eng);
      } catch (e) {
        setInitError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(async () => {
    const st = refs.current.storage;
    const eng = refs.current.engine;
    if (!st || !eng) return;
    const [m, status, ctx, info, lv] = await Promise.all([
      st.store.transaction((tx) => tx.getMeta()),
      eng.getStatus(),
      st.kv.get<Cached<MyContext>>(KV.context),
      st.kv.get<Record<string, unknown>>(KV.orgInfo),
      st.kv.get<string>(KV.lastValidation),
    ]);
    setMeta(m);
    setSyncStatus(status);
    setContext(ctx);
    setOrgInfo(info);
    setLastValidationAt(lv);
    setDataVersion((v) => v + 1);
  }, []);

  // ─────────────── Conectividad real ───────────────
  const checkOnline = useCallback(async (): Promise<boolean> => {
    if (!isBackendConfigured()) {
      setConnectivity((c) => ({ ...c, backend: 'not_configured' }));
      return false;
    }
    setConnectivity((c) => ({ ...c, backend: c.backend === 'reachable' ? 'reachable' : 'checking' }));
    const r = await checkBackendReachable();
    const backend: BackendState = r.reachable ? 'reachable' : r.reason === 'server' ? 'server_error' : r.reason === 'not_configured' ? 'not_configured' : 'unreachable';
    refs.current.backend = backend;
    setConnectivity((c) => ({ ...c, backend, checkedAt: r.checkedAt }));
    return r.reachable;
  }, []);

  // ─────────────── Contexto (organizaciones) ───────────────
  const fetchContext = useCallback(async (): Promise<Cached<MyContext> | null> => {
    const st = refs.current.storage;
    const sb = getSupabase();
    if (!st || !sb) return null;
    // Con tiempo límite (L1): si se colgara, bloquearía toda sincronización posterior.
    let res: { data: unknown; error: { message?: string } | null };
    try {
      res = await abortableWithTimeout(sb.rpc('my_context'), REQUEST_TIMEOUT_MS);
    } catch {
      throw new Error('El servidor no respondió a tiempo al leer tu cuenta.');
    }
    const { data, error } = res;
    if (error || !data) throw new Error(businessMessage(error, 'No se pudo leer tu cuenta.'));
    const cached: Cached<MyContext> = { downloaded_at: new Date().toISOString(), organization_id: null, data: data as MyContext };
    await st.kv.set(KV.context, cached);
    await st.kv.set(KV.lastValidation, cached.downloaded_at);
    return cached;
  }, []);

  /** Vincula el teléfono a la organización productora (si hay una sola o ya estaba elegida). */
  const ensureSyncContext = useCallback(async (ctx: Cached<MyContext>): Promise<string | null> => {
    const st = refs.current.storage;
    if (!st) return null;
    const producers = ctx.data.organizations.filter((o) => o.kind === 'producer');
    const current = await st.store.transaction((tx) => tx.getMeta());
    if (current.organizationId && producers.some((o) => o.organization_id === current.organizationId)) {
      await configureSyncContext(st.store, { organizationId: current.organizationId }, commandDeps);
      return null;
    }
    if (producers.length === 1) {
      try {
        await configureSyncContext(st.store, { organizationId: producers[0]!.organization_id }, commandDeps);
        return null;
      } catch (e) {
        return e instanceof CommandValidationError ? e.message : String(e);
      }
    }
    if (producers.length === 0) return 'Esta cuenta no pertenece a una organización productora. La app es para productores (las empresas usan el portal web).';
    return 'Tu cuenta tiene varias organizaciones productoras: elige una en «Mi cuenta».';
  }, []);

  // ─────────────── Sincronización ───────────────
  const syncNow = useCallback(
    async (reason = 'manual'): Promise<SyncReport | null> => {
      if (refs.current.syncing) return refs.current.syncing;
      const run = (async (): Promise<SyncReport | null> => {
        const st = refs.current.storage;
        const eng = refs.current.engine;
        const sb = getSupabase();
        if (!st || !eng || !sb) return null;
        setSyncing(true);
        try {
          const online = await checkOnline();
          if (!online) {
            await refresh();
            return null;
          }
          // 401 previo con sesión guardada (M2): renovar el token y, si funciona, reanudar.
          const recovery = await recoverPausedAuth(sb, eng, REQUEST_TIMEOUT_MS);
          if (recovery === 'needs_login') setNotice('Respaldo en pausa: inicia sesión en «Mi cuenta» (con conexión) para seguir respaldando. Lo anotado sigue en el teléfono.');
          let hasSession = false;
          try {
            hasSession = Boolean((await withTimeout(sb.auth.getSession(), REQUEST_TIMEOUT_MS)).data.session);
          } catch {
            hasSession = false;
          }
          if (hasSession) {
            // Validación en línea de la sesión + contexto (organizaciones) actualizado.
            try {
              const ctx = await fetchContext();
              if (ctx) {
                const problem = await ensureSyncContext(ctx);
                if (problem) setNotice(problem);
              }
            } catch {
              // seguimos con lo guardado
            }
          }
          const report = await eng.syncNow();
          setLastReport(report);
          if (report.state === 'offline') refs.current.backend = 'unreachable';
          return report;
        } catch (e) {
          setNotice(`No se pudo sincronizar: ${e instanceof Error ? e.message : String(e)}`);
          return null;
        } finally {
          setSyncing(false);
          await refresh();
          void reason;
        }
      })();
      refs.current.syncing = run;
      try {
        return await run;
      } finally {
        refs.current.syncing = null;
      }
    },
    [checkOnline, ensureSyncContext, fetchContext, refresh],
  );

  const afterLocalWrite = useCallback(() => {
    void refresh();
    // «Tras guardar con conexión»: solo si la última comprobación dijo que el backend responde.
    if (refs.current.backend === 'reachable') void syncNow('after_save');
  }, [refresh, syncNow]);

  // Al tener almacenamiento: cargar estado, sesión guardada y sincronizar al abrir.
  useEffect(() => {
    if (!storage || !engine) return;
    let unsubAuth: (() => void) | null = null;
    (async () => {
      await refresh();
      const owner = await storage.kv.get<SessionInfo>(KV.owner);
      const sb = getSupabase();
      if (sb) {
        let saved: Session | null = null;
        try {
          saved = (await withTimeout(sb.auth.getSession(), REQUEST_TIMEOUT_MS)).data.session;
        } catch {
          saved = null;
        }
        // Sin red, la sesión guardada puede no renovarse: se sigue usando el titular guardado
        // (uso local con sesión guardada, 14.8) salvo que haya cerrado sesión a propósito.
        setSession(sessionInfo(saved) ?? (owner && !owner.signedOut ? owner : null));
        const sub = sb.auth.onAuthStateChange((event, s) => {
          if (event === 'SIGNED_OUT') setSession(null);
          else if (s) setSession(sessionInfo(s));
          // Token renovado (auto-refresh) del mismo titular: si la sync estaba pausada por 401, reanudar.
          if (event === 'TOKEN_REFRESHED' && s) {
            // Fuera del callback de auth (supabase-js recomienda no esperar dentro de él).
            setTimeout(() => {
              void (async () => {
                const eng = refs.current.engine;
                const st = refs.current.storage;
                if (!eng || !st) return;
                const owner = await st.kv.get<SessionInfo>(KV.owner);
                if (owner && owner.userId !== s.user.id) return;
                if ((await eng.getStatus()).authRequired) {
                  await eng.resumeAfterAuth();
                  void syncNow('token_refreshed');
                }
              })();
            }, 0);
          }
        });
        unsubAuth = () => sub.data.subscription.unsubscribe();
      } else {
        setSession(null);
      }
      void syncNow('app_open');
    })();
    return () => {
      unsubAuth?.();
    };
  }, [storage, engine, refresh, syncNow]);

  // NetInfo: solo como pista; el alcance real se comprueba contra el backend.
  useEffect(() => {
    if (!storage) return;
    try {
      NetInfo.configure({ reachabilityShouldRun: () => false });
    } catch {
      // configuración opcional
    }
    let prev: 'unknown' | 'none' | 'yes' = 'unknown';
    const unsub = NetInfo.addEventListener((state) => {
      const network = state.isConnected === false ? 'none' : state.isConnected ? 'yes' : 'unknown';
      setConnectivity((c) => ({ ...c, network, ...(network === 'none' ? { backend: isBackendConfigured() ? 'unreachable' : 'not_configured' } : {}) }));
      if (network === 'none') refs.current.backend = 'unreachable';
      if (network === 'yes' && prev !== 'yes') void syncNow('reconnect');
      prev = network;
    });
    return () => unsub();
  }, [storage, syncNow]);

  // Web: otra pestaña cambió el almacenamiento local → recargar lo que se muestra (M1).
  useEffect(() => {
    if (!storage || storage.kind !== 'web-localstorage' || Platform.OS !== 'web') return;
    const w = globalThis as { addEventListener?: (t: string, cb: (e: { key: string | null }) => void) => void; removeEventListener?: (t: string, cb: (e: { key: string | null }) => void) => void };
    if (typeof w.addEventListener !== 'function') return;
    const onStorage = (e: { key: string | null }) => {
      if (e.key === null || e.key === WEB_STORE_KEY) void refresh();
    };
    w.addEventListener('storage', onStorage);
    return () => w.removeEventListener?.('storage', onStorage);
  }, [storage, refresh]);

  // Primer plano + reintento periódico mientras haya pendientes.
  useEffect(() => {
    if (!storage) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void syncNow('foreground');
    });
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      void (async () => {
        const status = await refs.current.engine?.getStatus();
        if (status && status.pendingCount > 0 && !status.authRequired) void syncNow('retry_timer');
      })();
    }, FOREGROUND_RETRY_MS);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [storage, syncNow]);

  // ─────────────── Sesión ───────────────
  const signIn = useCallback(
    async (email: string, password: string) => {
      const st = refs.current.storage;
      const eng = refs.current.engine;
      const sb = getSupabase();
      if (!st || !eng || !sb) return { ok: false, message: 'El servidor no está configurado en esta app.' };
      const online = await checkOnline();
      if (!online) return { ok: false, message: 'Iniciar sesión requiere conexión con el servidor. Lo que ya está en el teléfono sigue guardado.' };
      let signInRes: Awaited<ReturnType<typeof sb.auth.signInWithPassword>>;
      try {
        signInRes = await withTimeout(sb.auth.signInWithPassword({ email: email.trim(), password }), REQUEST_TIMEOUT_MS);
      } catch {
        return { ok: false, message: 'El servidor no respondió a tiempo. Inténtalo de nuevo; lo que está en el teléfono sigue guardado.' };
      }
      const { data, error } = signInRes;
      if (error || !data.session) {
        const msg = /invalid login credentials/i.test(error?.message ?? '') ? 'Correo o contraseña incorrectos.' : error?.message ?? 'No se pudo iniciar sesión.';
        return { ok: false, message: msg };
      }
      const user = sessionInfo(data.session)!;
      // Cambio de cuenta (14.8): aislar datos. Si hay pendientes de otra cuenta, no se mezclan.
      const owner = await st.kv.get<SessionInfo>(KV.owner);
      if (owner && owner.userId !== user.userId) {
        const unbacked = await countUnbacked(st.store);
        if (unbacked > 0) {
          await sb.auth.signOut({ scope: 'local' });
          return {
            ok: false,
            message: `Este teléfono tiene ${unbacked} ${unbacked === 1 ? 'registro' : 'registros'} sin respaldar de otra cuenta (${owner.email ?? 'otra cuenta'}). Inicia sesión con esa cuenta y sincroniza antes de cambiar.`,
          };
        }
        await wipeLocalStore(st.store);
        await st.kv.clear();
      }
      await st.kv.set(KV.owner, user);
      setSession(user);
      let message = 'Sesión iniciada.';
      try {
        const ctx = await fetchContext();
        if (ctx) {
          const problem = await ensureSyncContext(ctx);
          if (problem) message = `Sesión iniciada. ${problem}`;
        }
      } catch (e) {
        message = `Sesión iniciada, pero no se pudo leer tu organización: ${e instanceof Error ? e.message : String(e)}`;
      }
      await eng.resumeAfterAuth();
      await refresh();
      void syncNow('login');
      return { ok: true, message };
    },
    [checkOnline, ensureSyncContext, fetchContext, refresh, syncNow],
  );

  const signOut = useCallback(async () => {
    const sb = getSupabase();
    const st = refs.current.storage;
    // Cierre local: la cola y los registros se conservan en el teléfono para el mismo titular.
    if (sb) {
      try {
        await sb.auth.signOut({ scope: 'local' });
      } catch {
        // sin red: la sesión local igual se elimina
      }
    }
    if (st) {
      const owner = await st.kv.get<SessionInfo>(KV.owner);
      if (owner) await st.kv.set(KV.owner, { ...owner, signedOut: true });
    }
    setSession(null);
    await refresh();
  }, [refresh]);

  const chooseOrganization = useCallback(
    async (orgId: string) => {
      const st = refs.current.storage;
      if (!st) return { ok: false, message: 'Almacenamiento no disponible.' };
      try {
        await configureSyncContext(st.store, { organizationId: orgId }, commandDeps);
        await st.kv.remove(KV.opportunities);
        await st.kv.remove(KV.orders);
        await refresh();
        void syncNow('org_change');
        return { ok: true, message: 'Organización activa actualizada.' };
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : String(e) };
      }
    },
    [refresh, syncNow],
  );

  const refreshContext = useCallback(async () => {
    const online = await checkOnline();
    if (!online) return { ok: false, message: 'Sin conexión con el servidor: se muestra lo guardado.' };
    const sb = getSupabase();
    const eng = refs.current.engine;
    if (sb && eng && (await recoverPausedAuth(sb, eng, REQUEST_TIMEOUT_MS)) === 'resumed') void syncNow('auth_resumed');
    try {
      const ctx = await fetchContext();
      if (ctx) {
        const problem = await ensureSyncContext(ctx);
        await refresh();
        return { ok: !problem, message: problem ?? 'Cuenta actualizada.' };
      }
      return { ok: false, message: 'No se pudo leer tu cuenta.' };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  }, [checkOnline, ensureSyncContext, fetchContext, refresh, syncNow]);

  const activeOrg = useMemo(
    () => context?.data.organizations.find((o) => o.organization_id === meta.organizationId) ?? null,
    [context, meta.organizationId],
  );
  const inventoryEnabled = useMemo(() => {
    if (orgInfo && orgInfo.id === meta.organizationId && typeof orgInfo.inventory_enabled === 'boolean') return orgInfo.inventory_enabled;
    return Boolean(activeOrg?.inventory_enabled);
  }, [orgInfo, activeOrg, meta.organizationId]);

  const value: AppValue = {
    ready: Boolean(storage && engine),
    initError,
    storage,
    faults,
    engine,
    backendConfigured,
    session,
    lastValidationAt,
    context,
    meta,
    activeOrg,
    inventoryEnabled,
    connectivity,
    syncStatus,
    lastReport,
    syncing,
    dataVersion,
    notice,
    setNotice,
    checkOnline,
    syncNow,
    afterLocalWrite,
    refresh,
    signIn,
    signOut,
    chooseOrganization,
    refreshContext,
  };

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
