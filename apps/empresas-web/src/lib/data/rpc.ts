import type { SupabaseClient } from '@supabase/supabase-js';
import { RpcError, toRpcError } from '../errors';

/**
 * Llama una RPC y devuelve su jsonb o lanza RpcError con el código de negocio
 * (`error.hint ?? error.message.split(':')[0]`, contracts/errors.md).
 */
export async function callRpc<T>(supabase: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let result;
  try {
    result = await supabase.rpc(fn, args);
  } catch (e) {
    throw toRpcError({ message: e instanceof Error ? e.message : String(e) });
  }
  if (result.error) throw toRpcError(result.error);
  return result.data as T;
}

export { RpcError };
