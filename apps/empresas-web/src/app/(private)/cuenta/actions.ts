'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireBuyer } from '@/lib/data/context';
import { upsertBuyerProfile } from '@/lib/data/account';
import { RpcError, errorState, type ActionState } from '@/lib/errors';
import { REGIONS } from '@/lib/regions';

function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === 'string' ? v.trim() : '';
}

/** Límites idénticos a los CHECK de public.buyer_profiles / clean_text de upsert_buyer_profile. */
const LIMITS: Record<string, number> = {
  trade_name: 120,
  business_type: 80,
  comuna: 80,
  contact_person: 120,
  delivery_preferences: 500,
};

/**
 * Guarda el perfil de la empresa compradora (RF24). Solo buyer_admin (el servidor lo vuelve a
 * validar). No se solicita RUT: no tiene finalidad documentada en el MVP.
 */
export async function saveBuyerProfileAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const { org } = await requireBuyer();
  if (org.role !== 'buyer_admin') {
    return { status: 'error', message: 'Solo la administración de compras puede editar la cuenta empresarial.' };
  }

  const errors: Record<string, string> = {};
  const tradeName = text(fd, 'trade_name');
  if (!tradeName) errors.trade_name = 'Indica el nombre comercial.';
  for (const [k, max] of Object.entries(LIMITS)) {
    if (text(fd, k).length > max) errors[k] = `Máximo ${max} caracteres.`;
  }
  const region = text(fd, 'region');
  if (region && !(REGIONS as readonly string[]).includes(region)) errors.region = 'Región no válida.';
  if (Object.keys(errors).length) {
    return { status: 'error', message: 'Revisa los campos marcados.', fieldErrors: errors };
  }

  try {
    // Se envían todas las claves: un campo vacío (null) borra el valor anterior.
    await upsertBuyerProfile({
      organization_id: org.organization_id,
      trade_name: tradeName,
      business_type: text(fd, 'business_type') || null,
      region: region || null,
      comuna: text(fd, 'comuna') || null,
      contact_person: text(fd, 'contact_person') || null,
      delivery_preferences: text(fd, 'delivery_preferences') || null,
    });
  } catch (e) {
    if (e instanceof RpcError && e.isAuth) redirect('/login');
    return errorState(e);
  }
  revalidatePath('/cuenta');
  return { status: 'ok', message: 'Cuenta empresarial actualizada.' };
}
