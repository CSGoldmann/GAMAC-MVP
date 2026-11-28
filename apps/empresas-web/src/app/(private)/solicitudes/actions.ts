'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { UNIT_CODES, formatDecimal, parseDecimalInput, validateQuantityForUnit } from '@hortinexo/domain';
import { requireBuyer } from '@/lib/data/context';
import {
  cancelPurchaseRequest,
  createPurchaseRequest,
  publishPurchaseRequest,
  selectOffer,
  type CreateRequestInput,
} from '@/lib/data/requests';
import { RpcError, errorState, type ActionState } from '@/lib/errors';
import { santiagoLocalToISO } from '@/lib/format';
import { REGIONS } from '@/lib/regions';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === 'string' ? v.trim() : '';
}

function authRedirect(e: unknown) {
  if (e instanceof RpcError && e.isAuth) redirect('/login');
}

const LIMITS: Record<string, number> = {
  variety: 80,
  quality: 120,
  destination_comuna: 80,
  payment_terms: 300,
  notes: 1000,
};

export async function createRequestAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const { org } = await requireBuyer();
  const errors: Record<string, string> = {};

  const id = UUID_RE.test(text(fd, 'id')) ? text(fd, 'id') : crypto.randomUUID();
  const audience = text(fd, 'audience') === 'direct' ? 'direct' : 'open';
  const target = text(fd, 'target_supplier_profile_id');
  if (audience === 'direct' && !UUID_RE.test(target)) errors.target = 'Falta el proveedor de la cotización dirigida.';

  const productId = text(fd, 'product_id');
  if (!UUID_RE.test(productId)) errors.product_id = 'Elige un producto del catálogo.';

  const unit = text(fd, 'unit_code');
  if (!(UNIT_CODES as string[]).includes(unit)) errors.unit_code = 'Elige una unidad.';

  let quantity = '';
  const rawQty = text(fd, 'quantity');
  if (!rawQty) errors.quantity = 'Indica la cantidad.';
  else {
    try {
      quantity = formatDecimal(parseDecimalInput(rawQty));
      if (!errors.unit_code) {
        const v = validateQuantityForUnit(quantity, unit);
        if (!v.ok) errors.quantity = v.message;
      }
    } catch {
      errors.quantity = 'Cantidad no válida (usa coma para decimales, p. ej. 12,5).';
    }
  }

  const expiresDate = text(fd, 'expires_date');
  const expiresTime = text(fd, 'expires_time') || '23:59';
  const expiresAt = DATE_RE.test(expiresDate) ? santiagoLocalToISO(expiresDate, expiresTime) : null;
  if (!expiresAt) errors.expires = 'Indica la fecha de vencimiento de la solicitud.';
  else {
    const t = new Date(expiresAt).getTime();
    if (t <= Date.now()) errors.expires = 'El vencimiento debe ser futuro.';
    else if (t > Date.now() + 90 * 86_400_000) errors.expires = 'El vencimiento no puede superar 90 días.';
  }

  const windowStart = text(fd, 'window_start');
  const windowEnd = text(fd, 'window_end');
  if (windowStart && !DATE_RE.test(windowStart)) errors.window = 'Fecha de inicio de entrega no válida.';
  if (windowEnd && !DATE_RE.test(windowEnd)) errors.window = 'Fecha de término de entrega no válida.';
  if (windowStart && windowEnd && windowEnd < windowStart) errors.window = 'La ventana de entrega termina antes de comenzar.';

  const logisticsRaw = text(fd, 'logistics');
  const logistics = logisticsRaw === 'pickup' || logisticsRaw === 'delivery' ? logisticsRaw : 'either';
  const region = text(fd, 'destination_region');
  if (region && !(REGIONS as readonly string[]).includes(region)) errors.destination_region = 'Región no válida.';

  for (const [k, max] of Object.entries(LIMITS)) {
    if (text(fd, k).length > max) errors[k] = `Máximo ${max} caracteres.`;
  }

  if (Object.keys(errors).length) {
    return { status: 'error', message: 'Revisa los campos marcados.', fieldErrors: errors };
  }

  const input: CreateRequestInput = {
    buyer_organization_id: org.organization_id,
    id,
    product_id: productId,
    variety: text(fd, 'variety') || null,
    quantity,
    unit_code: unit,
    quality: text(fd, 'quality') || null,
    destination_region: region || null,
    destination_comuna: text(fd, 'destination_comuna') || null,
    window_start: windowStart || null,
    window_end: windowEnd || null,
    expires_at: expiresAt!,
    payment_terms: text(fd, 'payment_terms') || null,
    logistics,
    notes: text(fd, 'notes') || null,
    audience,
    target_supplier_profile_id: audience === 'direct' ? target : null,
    status: text(fd, 'intent') === 'draft' ? 'draft' : 'published',
  };

  let createdId: string;
  try {
    const r = await createPurchaseRequest(input);
    createdId = r.id;
  } catch (e) {
    authRedirect(e);
    return errorState(e);
  }
  revalidatePath('/solicitudes');
  redirect(`/solicitudes/${createdId}?creada=1`);
}

export async function publishRequestAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireBuyer();
  const id = text(fd, 'request_id');
  try {
    await publishPurchaseRequest(id);
  } catch (e) {
    authRedirect(e);
    return errorState(e);
  }
  revalidatePath(`/solicitudes/${id}`);
  return { status: 'ok', message: 'Solicitud enviada a su audiencia.' };
}

export async function cancelRequestAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireBuyer();
  const id = text(fd, 'request_id');
  if (fd.get('confirm') !== '1') {
    return { status: 'error', message: 'Marca la casilla para confirmar la cancelación.' };
  }
  try {
    await cancelPurchaseRequest(id);
  } catch (e) {
    authRedirect(e);
    return errorState(e);
  }
  revalidatePath(`/solicitudes/${id}`);
  return { status: 'ok', message: 'Solicitud cancelada. Las ofertas pendientes quedaron no seleccionadas.' };
}

export async function selectOfferAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireBuyer();
  const offerId = text(fd, 'offer_id');
  const hours = Number.parseInt(text(fd, 'confirm_hours'), 10);
  const confirmHours = [24, 48, 72, 168].includes(hours) ? hours : 48;
  let orderId: string;
  try {
    const order = await selectOffer(offerId, confirmHours);
    orderId = order.id;
  } catch (e) {
    authRedirect(e);
    return errorState(e);
  }
  revalidatePath('/pedidos');
  redirect(`/pedidos/${orderId}?nuevo=1`);
}
