import * as Crypto from 'expo-crypto';
import type { CommandDeps } from '../domain';

/**
 * UUID v4 con fuente criptográfica: expo-crypto (incluido en Expo Go y Snack). En Hermes no
 * siempre existe `crypto.randomUUID`, por eso se inyecta en los comandos del dominio.
 */
export function uuid(): string {
  try {
    return Crypto.randomUUID();
  } catch {
    const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (c?.randomUUID) return c.randomUUID();
    throw new Error('No hay generador seguro de identificadores en este dispositivo.');
  }
}

export const commandDeps: CommandDeps = { uuid };
