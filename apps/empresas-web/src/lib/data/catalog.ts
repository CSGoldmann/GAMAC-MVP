import { cache } from 'react';
import { getSupabase } from '../supabase/server';
import { toRpcError } from '../errors';
import type { Product } from './types';

/** from('products').select('id, name, synonyms, category').eq('active', true) — catálogo compartido. */
export const listProducts = cache(async (): Promise<Product[]> => {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('products')
    .select('id, name, synonyms, category')
    .eq('active', true)
    .order('name');
  if (error) throw toRpcError(error);
  return (data ?? []) as Product[];
});
