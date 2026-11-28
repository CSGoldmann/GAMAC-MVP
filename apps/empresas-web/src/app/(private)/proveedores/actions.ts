'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireBuyer } from '@/lib/data/context';
import { setSupplierFavorite } from '@/lib/data/suppliers';
import { RpcError, errorState, type ActionState } from '@/lib/errors';

/** Guardar o quitar un favorito (idempotente en el servidor, CA34). */
export async function toggleFavoriteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { org } = await requireBuyer();
  const supplierProfileId = String(formData.get('supplier_profile_id') ?? '');
  const favorite = formData.get('favorite') === '1';
  try {
    await setSupplierFavorite(org.organization_id, supplierProfileId, favorite);
  } catch (e) {
    if (e instanceof RpcError && e.isAuth) redirect('/login');
    return errorState(e);
  }
  revalidatePath(`/proveedores/${supplierProfileId}`);
  revalidatePath('/favoritos');
  return { status: 'ok', message: favorite ? 'Proveedor guardado en favoritos.' : 'Proveedor quitado de favoritos.' };
}
