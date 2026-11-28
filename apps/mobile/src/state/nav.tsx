/**
 * Navegación mínima propia (sin dependencias): 4 pestañas, cada una con su pila de pantallas.
 * El botón «atrás» de Android vuelve en la pila de la pestaña activa.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { BackHandler } from 'react-native';

export type TabName = 'home' | 'note' | 'market' | 'account';

export type Route =
  | { name: 'home' }
  | { name: 'sync' }
  | { name: 'history' }
  | { name: 'accounts' }
  | { name: 'record'; entity: string; id: string }
  | { name: 'note' }
  | { name: 'sale'; prefill?: Record<string, unknown> }
  | { name: 'expense'; prefill?: Record<string, unknown> }
  | { name: 'settlement'; kind: 'receipt' | 'payment'; documentId?: string }
  | { name: 'harvest' }
  | { name: 'market' }
  | { name: 'request'; id: string }
  | { name: 'orders' }
  | { name: 'account' };

const ROOTS: Record<TabName, Route> = {
  home: { name: 'home' },
  note: { name: 'note' },
  market: { name: 'market' },
  account: { name: 'account' },
};

interface Nav {
  tab: TabName;
  route: Route;
  depth: number;
  setTab(tab: TabName): void;
  push(route: Route): void;
  pop(): void;
  /** Cambia de pestaña y abre una pantalla sobre su raíz. */
  open(tab: TabName, route?: Route): void;
  reset(): void;
}

const NavCtx = createContext<Nav | null>(null);

export function useNav(): Nav {
  const n = useContext(NavCtx);
  if (!n) throw new Error('useNav fuera de NavProvider');
  return n;
}

export function NavProvider({ children }: { children: React.ReactNode }) {
  const [tab, setTabState] = useState<TabName>('home');
  const [stacks, setStacks] = useState<Record<TabName, Route[]>>({
    home: [ROOTS.home],
    note: [ROOTS.note],
    market: [ROOTS.market],
    account: [ROOTS.account],
  });

  const push = useCallback((route: Route) => setStacks((s) => ({ ...s, [tab]: [...s[tab], route] })), [tab]);
  const pop = useCallback(() => setStacks((s) => (s[tab].length > 1 ? { ...s, [tab]: s[tab].slice(0, -1) } : s)), [tab]);
  const reset = useCallback(() => setStacks((s) => ({ ...s, [tab]: [ROOTS[tab]] })), [tab]);
  const setTab = useCallback((t: TabName) => {
    setTabState((cur) => {
      // Tocar la pestaña activa vuelve a su raíz.
      if (cur === t) setStacks((s) => ({ ...s, [t]: [ROOTS[t]] }));
      return t;
    });
  }, []);
  const open = useCallback((t: TabName, route?: Route) => {
    setTabState(t);
    setStacks((s) => ({ ...s, [t]: route ? [ROOTS[t], route] : [ROOTS[t]] }));
  }, []);

  const stack = stacks[tab];
  const route = stack[stack.length - 1]!;

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length > 1) {
        pop();
        return true;
      }
      if (tab !== 'home') {
        setTabState('home');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [stack.length, pop, tab]);

  const value = useMemo<Nav>(() => ({ tab, route, depth: stack.length, setTab, push, pop, open, reset }), [tab, route, stack.length, setTab, push, pop, open, reset]);
  return <NavCtx.Provider value={value}>{children}</NavCtx.Provider>;
}
