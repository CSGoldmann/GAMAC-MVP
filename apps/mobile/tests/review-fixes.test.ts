/**
 * Regresión de los hallazgos de revisión (M1–M3, L1, L3, L4) con el código REAL de la app.
 *  - M1: dos pestañas sobre el mismo localStorage no se pisan (no se pierde un «Guardado»).
 *  - M2: tras un 401 con sesión presente, renovar el token reanuda la sincronización.
 *  - M3: una respuesta no JSON (portal cautivo) no manda la cola a revisión ni muestra HTML.
 *  - L1: las llamadas de sesión/contexto tienen tiempo límite.
 *  - L3: venta + cobro completo en UNA transacción local (todo o nada).
 *  - L4: una clave service_role heredada (JWT) se rechaza.
 */

import { describe, expect, it } from 'vitest';
import {
  LocalStoreError,
  SyncEngine,
  TransportError,
  configureSyncContext,
  createSaleCommand,
  createSettlementCommand,
  type LocalStore,
  type PushResponse,
  type Transport,
} from '../src/domain';
import { recoverPausedAuth } from '../src/lib/authRecovery';
import { businessMessage, isSupabaseJsonBody, toTransportError } from '../src/lib/rpcErrors';
import { isLegacyServiceRoleKey } from '../src/lib/keyCheck';
import { withTimeout, TimeoutError } from '../src/lib/timeout';
import { joinedStore } from '../src/lib/joinedStore';
import { SupabaseTransport, type RpcClientLike } from '../src/lib/transport';
import { MemoryStorage, WEB_STORE_KEY, createWebStorageBundle } from '../src/storage/webStore';

const ORG = 'd0000000-0000-4000-8000-000000000001';
const randomUUID = (): string => (globalThis as unknown as { crypto: { randomUUID(): string } }).crypto.randomUUID();
const deps = { uuid: randomUUID };

const sale = (qty: string, price: string) => ({
  occurred_on: '2026-11-25',
  source: 'mobile' as const,
  lines: [{ product_id: null, concept: 'Tomate', quantity: qty, unit: 'kg', unit_price_clp: price }],
});

async function docsIn(ls: MemoryStorage): Promise<string[]> {
  const b = createWebStorageBundle(ls);
  return b.store.transaction(async (tx) => (await tx.listRecords('financial_documents')).map((r) => r.id).sort());
}

describe('M1: dos pestañas sobre el mismo localStorage', () => {
  it('la segunda pestaña recarga antes de escribir: no borra lo que la primera guardó', async () => {
    const ls = new MemoryStorage();
    const a = createWebStorageBundle(ls);
    const b = createWebStorageBundle(ls);
    await configureSyncContext(a.store, { organizationId: ORG }, deps);
    // B ya cargó el estado (p. ej., mostró Inicio).
    await b.store.transaction((tx) => tx.getMeta());
    const s1 = await createSaleCommand(a.store, sale('100', '850'), deps);
    expect(s1.message).toBe('Guardado en este teléfono');
    const s2 = await createSaleCommand(b.store, sale('10', '500'), deps);
    const ids = await docsIn(ls);
    expect(ids).toEqual([s1.record.id, s2.record.id].sort());
    // La cola también conserva ambas operaciones.
    const outbox = await createWebStorageBundle(ls).store.transaction((tx) => tx.listOutbox());
    expect(outbox.map((e) => e.entity_id).sort()).toEqual([s1.record.id, s2.record.id].sort());
  });

  it('si otra pestaña escribe DURANTE la transacción, se rechaza sin éxito falso y el reintento funciona', async () => {
    const ls = new MemoryStorage();
    const a = createWebStorageBundle(ls);
    const b = createWebStorageBundle(ls);
    await configureSyncContext(a.store, { organizationId: ORG }, deps);
    const fromA = await createSaleCommand(a.store, sale('1', '100'), deps);
    // B empieza una transacción, y mientras «piensa», A guarda otra venta.
    let fromA2: string | null = null;
    const pending = b.store.transaction(async (tx) => {
      await tx.getMeta();
      fromA2 = (await createSaleCommand(a.store, sale('2', '100'), deps)).record.id;
      await tx.setMeta({ lastError: null });
      return 'b-done';
    });
    await expect(pending).rejects.toBeInstanceOf(LocalStoreError);
    await expect(pending).rejects.toThrow(/otra pestaña/);
    // Nada se perdió y B puede volver a escribir (recarga sola).
    const s3 = await createSaleCommand(b.store, sale('3', '100'), deps);
    expect(await docsIn(ls)).toEqual([fromA.record.id, fromA2!, s3.record.id].sort());
  });

  it('con Web Locks disponible, las transacciones de dos pestañas se serializan', async () => {
    const ls = new MemoryStorage();
    let held = 0;
    let maxHeld = 0;
    const tail = new Map<string, Promise<unknown>>();
    const locks = {
      request<T>(name: string, cb: () => Promise<T>): Promise<T> {
        const prev = tail.get(name) ?? Promise.resolve();
        const run = async () => {
          held++;
          maxHeld = Math.max(maxHeld, held);
          try {
            return await cb();
          } finally {
            held--;
          }
        };
        const p = prev.then(run, run);
        tail.set(name, p.catch(() => undefined));
        return p;
      },
    };
    const a = createWebStorageBundle(ls, { locks });
    const b = createWebStorageBundle(ls, { locks });
    await configureSyncContext(a.store, { organizationId: ORG }, deps);
    const results = await Promise.all([createSaleCommand(a.store, sale('1', '1'), deps), createSaleCommand(b.store, sale('2', '1'), deps)]);
    expect(maxHeld).toBe(1);
    expect(await docsIn(ls)).toEqual(results.map((r) => r.record.id).sort());
  });

  it('la falla de cuota (CA10) sigue rechazando sin cambiar nada', async () => {
    const ls = new MemoryStorage();
    const a = createWebStorageBundle(ls);
    await configureSyncContext(a.store, { organizationId: ORG }, deps);
    const before = ls.getItem(WEB_STORE_KEY);
    ls.failOnSet = () => true;
    await expect(createSaleCommand(a.store, sale('1', '1'), deps)).rejects.toBeInstanceOf(LocalStoreError);
    ls.failOnSet = null;
    expect(ls.getItem(WEB_STORE_KEY)).toBe(before);
    expect(await docsIn(ls)).toEqual([]);
  });
});

/** Cliente RPC falso cuyo comportamiento se cambia en cada paso. */
function fakeClient(rpcImpl: (fn: string) => { data: unknown; error: unknown; status: number }) {
  const client: RpcClientLike & { pushes: number } = {
    pushes: 0,
    auth: { getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }) },
    rpc(fn: string) {
      if (fn === 'sync_push') client.pushes++;
      const r = rpcImpl(fn);
      return { then: (res: (v: never) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(r as never).then(res, rej) } as never;
    },
  };
  return client;
}

async function engineWithOnePending(transport: Transport) {
  const ls = new MemoryStorage();
  const { store } = createWebStorageBundle(ls);
  await configureSyncContext(store, { organizationId: ORG }, deps);
  await createSaleCommand(store, sale('100', '850'), deps);
  let clock = Date.parse('2026-11-25T12:00:00Z');
  const engine = new SyncEngine({ store, transport, random: () => 0, now: () => (clock += 60 * 60_000) });
  return { store, engine };
}

const okPush = (fn: string) => {
  if (fn === 'sync_push') return { data: { results: [] as PushResponse['results'] }, error: null, status: 200 };
  if (fn === 'sync_pull') return { data: { changes: [], cursor: '1', has_more: false }, error: null, status: 200 };
  return { data: null, error: null, status: 200 };
};

describe('M2: 401 con sesión presente', () => {
  it('renovar el token reanuda la sincronización (antes quedaba en auth_required para siempre)', async () => {
    let mode: 'expired' | 'ok' = 'expired';
    const client = fakeClient((fn) => {
      if (mode === 'expired') return { data: null, error: { message: 'JWT expired', code: 'PGRST303', hint: null }, status: 401 };
      if (fn === 'sync_push') {
        return { data: { results: pushedOps.map((op) => ({ operation_id: op, status: 'accepted', entity_id: op, server_version: 1 })) }, error: null, status: 200 };
      }
      return okPush(fn);
    });
    let pushedOps: string[] = [];
    const transport = new SupabaseTransport({ getClient: () => client });
    const realPush = transport.push.bind(transport);
    transport.push = async (o, d, ops) => {
      pushedOps = ops.map((x) => x.operation_id);
      return realPush(o, d, ops);
    };
    const { engine } = await engineWithOnePending(transport);
    expect((await engine.syncNow()).state).toBe('auth_required');

    // Sin renovar, sigue pausado (comportamiento del motor, por diseño).
    mode = 'ok';
    expect((await engine.syncNow()).state).toBe('auth_required');

    let refreshed = 0;
    const authClient = {
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'old' } }, error: null }),
        refreshSession: async () => {
          refreshed++;
          return { data: { session: { access_token: 'new' } }, error: null };
        },
      },
    };
    expect(await recoverPausedAuth(authClient, engine, 1000)).toBe('resumed');
    expect(refreshed).toBe(1);
    const report = await engine.syncNow();
    expect(report.state).toBe('ok');
    expect((await engine.getStatus()).pendingCount).toBe(0);
    // Sin pausa no hay nada que recuperar.
    expect(await recoverPausedAuth(authClient, engine, 1000)).toBe('not_paused');
  });

  it('si la renovación falla, pide volver a iniciar sesión y la cola sigue intacta', async () => {
    const client = fakeClient(() => ({ data: null, error: { message: 'JWT expired', code: 'PGRST303' }, status: 401 }));
    const { engine } = await engineWithOnePending(new SupabaseTransport({ getClient: () => client }));
    await engine.syncNow();
    const noRefresh = {
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'old' } }, error: null }),
        refreshSession: async () => ({ data: { session: null }, error: { name: 'AuthApiError', status: 400, message: 'Invalid Refresh Token' } }),
      },
    };
    expect(await recoverPausedAuth(noRefresh, engine, 1000)).toBe('needs_login');
    const noSession = { auth: { getSession: async () => ({ data: { session: null }, error: null }), refreshSession: async () => ({ data: { session: null }, error: null }) } };
    expect(await recoverPausedAuth(noSession, engine, 1000)).toBe('needs_login');
    const offline = {
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'old' } }, error: null }),
        refreshSession: async () => ({ data: { session: null }, error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' } }),
      },
    };
    expect(await recoverPausedAuth(offline, engine, 1000)).toBe('offline');
    const hanging = { auth: { getSession: async () => ({ data: { session: { access_token: 'old' } }, error: null }), refreshSession: () => new Promise<never>(() => undefined) } };
    expect(await recoverPausedAuth(hanging, engine, 20)).toBe('offline');
    const st = await engine.getStatus();
    expect(st.authRequired).toBe(true);
    expect(st.pendingCount).toBe(1);
  });
});

describe('M3: respuesta no JSON (portal cautivo / proxy)', () => {
  const html = '<html><body>Acepta los términos del Wi-Fi</body></html>';

  it('HTML con status 200 → reintento por red, sin revisión ni HTML en el mensaje', async () => {
    const client = fakeClient(() => ({ data: null, error: { message: html }, status: 200 }));
    const { engine } = await engineWithOnePending(new SupabaseTransport({ getClient: () => client }));
    const report = await engine.syncNow();
    expect(report.state).toBe('offline');
    const st = await engine.getStatus();
    expect(st.needsReviewCount).toBe(0);
    expect(st.pendingCount).toBe(1);
    expect(JSON.stringify(st)).not.toContain('<html');
  });

  it('HTML con 403/404/407 de un proxy tampoco manda a revisión; un 404 real de PostgREST sí es error http', () => {
    for (const status of [302, 403, 404, 407]) {
      const e = toTransportError({ message: html }, status);
      expect(e.kind, `status ${status}`).toBe('network');
      expect(e.code).toBe('UNEXPECTED_RESPONSE');
      expect(e.message).not.toContain('<');
    }
    const pg404 = toTransportError({ message: 'Could not find the function public.sync_push', code: 'PGRST202', hint: null }, 404);
    expect(pg404.kind).toBe('http');
    const forbidden = toTransportError({ message: 'FORBIDDEN: sin permiso', code: 'P0001', hint: 'FORBIDDEN' }, 403);
    expect(forbidden.kind).toBe('http');
    expect(forbidden.code).toBe('FORBIDDEN');
    // 5xx con HTML: sigue siendo transitorio del servidor, pero sin mostrar el cuerpo.
    const bad = toTransportError({ message: html }, 502);
    expect(bad.kind).toBe('http');
    expect(bad.message).not.toContain('<');
  });

  it('businessMessage nunca devuelve HTML crudo', () => {
    expect(businessMessage({ message: html }, 'fallback')).toBe('fallback');
  });

  it('la comprobación de alcance exige JSON de Supabase, no una página HTML', () => {
    expect(isSupabaseJsonBody('{"version":"v2.170.0","name":"GoTrue","description":"…"}')).toBe(true);
    expect(isSupabaseJsonBody('{"message":"Invalid API key"}')).toBe(true);
    expect(isSupabaseJsonBody(html)).toBe(false);
    expect(isSupabaseJsonBody('')).toBe(false);
    expect(isSupabaseJsonBody('[]')).toBe(false);
  });
});

describe('L1: tiempo límite', () => {
  it('withTimeout rechaza con TimeoutError y llama a onTimeout', async () => {
    let aborted = false;
    await expect(withTimeout(new Promise(() => undefined), 10, () => (aborted = true))).rejects.toBeInstanceOf(TimeoutError);
    expect(aborted).toBe(true);
    await expect(withTimeout(Promise.resolve(7), 1000)).resolves.toBe(7);
  });

  it('el transporte no se cuelga si getSession no responde', async () => {
    const client: RpcClientLike = {
      auth: { getSession: () => new Promise<never>(() => undefined) },
      rpc: () => {
        throw new Error('no debería llegar');
      },
    };
    const t = new SupabaseTransport({ getClient: () => client, timeoutMs: 20 });
    const err = await t.pull(ORG, null, 10).catch((e) => e);
    expect(err).toBeInstanceOf(TransportError);
    expect((err as TransportError).kind).toBe('network');
  });
});

describe('L3: venta + cobro completo en una sola transacción local', () => {
  it('si el cobro falla, tampoco queda la venta (todo o nada)', async () => {
    const ls = new MemoryStorage();
    const { store } = createWebStorageBundle(ls);
    await configureSyncContext(store, { organizationId: ORG }, deps);
    const attempt = store.transaction(async (tx) => {
      const inner: LocalStore = joinedStore(tx);
      const res = await createSaleCommand(inner, sale('100', '850'), deps);
      // Monto mayor que el total → el dominio rechaza el abono.
      await createSettlementCommand(inner, { document_id: res.record.id, kind: 'receipt', occurred_on: '2026-11-25', amount_clp: 999_999, method: 'cash' }, deps);
    });
    await expect(attempt).rejects.toThrow();
    expect(await docsIn(ls)).toEqual([]);
    const outbox = await createWebStorageBundle(ls).store.transaction((tx) => tx.listOutbox());
    expect(outbox).toEqual([]);
  });

  it('si todo valida, quedan venta, cobro y sus dos operaciones con la dependencia correcta', async () => {
    const ls = new MemoryStorage();
    const { store } = createWebStorageBundle(ls);
    await configureSyncContext(store, { organizationId: ORG }, deps);
    const { saleOp, setOp } = await store.transaction(async (tx) => {
      const inner = joinedStore(tx);
      const res = await createSaleCommand(inner, sale('100', '850'), deps);
      const s = await createSettlementCommand(inner, { document_id: res.record.id, kind: 'receipt', occurred_on: '2026-11-25', amount_clp: res.record.data.total_clp, method: 'cash' }, deps);
      return { saleOp: res.operation, setOp: s.operation };
    });
    const outbox = await createWebStorageBundle(ls).store.transaction((tx) => tx.listOutbox());
    expect(outbox.map((e) => e.operation_id)).toEqual([saleOp.operation_id, setOp.operation_id]);
    expect(outbox[1]!.depends_on).toEqual([saleOp.operation_id]);
  });
});

describe('L4: clave service_role heredada (JWT)', () => {
  const b64url = (o: unknown) =>
    (globalThis as unknown as { btoa(s: string): string })
      .btoa(JSON.stringify(o))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  const jwt = (payload: unknown) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.firma`;

  it('detecta role=service_role y acepta anon / publicable', () => {
    expect(isLegacyServiceRoleKey(jwt({ iss: 'supabase', ref: 'abcd', role: 'service_role' }))).toBe(true);
    expect(isLegacyServiceRoleKey(jwt({ iss: 'supabase', ref: 'abcd', role: 'anon' }))).toBe(false);
    expect(isLegacyServiceRoleKey('sb_publishable_abc123')).toBe(false);
    expect(isLegacyServiceRoleKey('eyJbasura.%%%.x')).toBe(false);
  });
});
