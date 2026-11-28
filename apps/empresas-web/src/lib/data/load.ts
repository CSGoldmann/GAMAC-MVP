import { redirect } from 'next/navigation';
import { RpcError } from '../errors';

export type Loaded<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

/**
 * Ejecuta una lectura para una página: sesión vencida → /login; otros errores se muestran como
 * aviso (nunca se inventan datos de reemplazo).
 */
export async function load<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof RpcError) {
      if (e.isAuth) redirect('/login');
      return { ok: false, code: e.code, message: e.message };
    }
    throw e;
  }
}
