/**
 * Catálogo compartido (lectura RLS para autenticados).
 * Backend: from('products').select('id, name, synonyms, category, active')
 *          from('units').select('code, name, dimension, decimals')
 *          from('expense_categories').select('code, label, sort_order')
 */
import type { DB } from '../supabase/types';
import { fail, ok, type Result } from '../errors';

export interface Product {
  id: string;
  name: string;
  synonyms: string[];
  category: string;
  active: boolean;
}

export interface Unit {
  code: string;
  name: string;
  dimension: 'mass' | 'count' | 'package';
  decimals: number;
}

export interface ExpenseCategoryRow {
  code: string;
  label: string;
  sort_order: number;
}

export async function listProducts(sb: DB): Promise<Result<Product[]>> {
  const { data, error } = await sb.from('products').select('id, name, synonyms, category, active').eq('active', true).order('name');
  if (error) return fail(error);
  return ok((data ?? []) as Product[]);
}

export async function listUnits(sb: DB): Promise<Result<Unit[]>> {
  const { data, error } = await sb.from('units').select('code, name, dimension, decimals').order('code');
  if (error) return fail(error);
  return ok((data ?? []) as Unit[]);
}

export async function listExpenseCategories(sb: DB): Promise<Result<ExpenseCategoryRow[]>> {
  const { data, error } = await sb.from('expense_categories').select('code, label, sort_order').order('sort_order');
  if (error) return fail(error);
  return ok((data ?? []) as ExpenseCategoryRow[]);
}

export function productNameMap(products: Product[]): Map<string, string> {
  return new Map(products.map((p) => [p.id, p.name]));
}
