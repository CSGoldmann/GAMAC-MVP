'use client';
import { createContext, useContext, type ReactNode } from 'react';

export interface ClientSession {
  userId: string;
  organizationId: string;
  organizationName: string;
  role: string;
  canWrite: boolean;
  isOwner: boolean;
  inventoryEnabled: boolean;
}

const Ctx = createContext<ClientSession | null>(null);

export function SessionProvider({ value, children }: { value: ClientSession; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useClientSession(): ClientSession {
  const v = useContext(Ctx);
  if (!v) throw new Error('useClientSession fuera de SessionProvider');
  return v;
}
