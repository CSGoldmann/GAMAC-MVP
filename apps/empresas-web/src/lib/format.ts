import { formatCLP, formatQuantity, parseDecimal, unitLabel } from '@hortinexo/domain';

export const TZ = 'America/Santiago';

const dateFmt = new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayFmt = new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });
const dateTimeFmt = new Intl.DateTimeFormat('es-CL', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: TZ,
});

/** Fecha comercial 'YYYY-MM-DD' (tipo date, sin zona) → «12 dic 2026». */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return value;
  return dateFmt.format(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))));
}

/** Evento técnico timestamptz (UTC) → fecha y hora en America/Santiago. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${dateTimeFmt.format(d)} h`;
}

/** Día (sin hora) de un timestamptz, en Chile. */
export function formatDayCL(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return dayFmt.format(d);
}

/** Hoy en Chile como 'YYYY-MM-DD'. */
export function todayCL(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(isoDate: string, days: number): string {
  const [y = 1970, m = 1, d = 1] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function offsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' }).formatToParts(at);
  const name = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!m) return 0;
  const sign = m[1] === '-' ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

/** Fecha y hora locales de Chile ('YYYY-MM-DD', 'HH:MM') → instante ISO UTC. */
export function santiagoLocalToISO(date: string, time = '23:59'): string | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dm || !tm) return null;
  const guess = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]));
  let instant = guess - offsetMinutes(new Date(guess)) * 60_000;
  // Segundo paso por si un cambio de horario cae entre la suposición y el resultado.
  instant = guess - offsetMinutes(new Date(instant)) * 60_000;
  return new Date(instant).toISOString();
}

/** Cantidad decimal del backend ("200.0000") + unidad → «200 kilos». */
export function formatQty(quantity: string | null | undefined, unit: string): string {
  if (quantity === null || quantity === undefined || quantity === '') return '—';
  try {
    return `${formatQuantity(quantity)} ${unitLabel(unit, quantity)}`;
  } catch {
    return `${quantity} ${unit}`;
  }
}

/** Precio unitario decimal ("612.5000") → «$612,5 por kilo». */
export function formatUnitPrice(price: string | null | undefined, unit: string): string {
  if (!price) return '—';
  try {
    const scaled = parseDecimal(price);
    const body = scaled % 10_000n === 0n ? formatCLP(scaled / 10_000n) : `$${formatQuantity(price)}`;
    return `${body} por ${unitLabel(unit)}`;
  } catch {
    return `${price} por ${unit}`;
  }
}

/** Importe CLP entero (número JSON o cadena) → «$120.000». */
export function formatMoney(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  try {
    return formatCLP(typeof value === 'string' ? BigInt(value) : value);
  } catch {
    return String(value);
  }
}

export const TAX_LABELS: Record<string, string> = {
  included: 'Incluidos',
  excluded: 'No incluidos',
  not_specified: 'No especificados',
};

export const LOGISTICS_LABELS: Record<string, string> = {
  pickup: 'Retiro por el comprador',
  delivery: 'Despacho del proveedor',
  either: 'Retiro o despacho',
};

export const ROLE_LABELS: Record<string, string> = {
  buyer_admin: 'Administración de compras',
  buyer_member: 'Integrante de compras',
  owner: 'Titular (productor)',
  collaborator: 'Colaborador (productor)',
  advisor: 'Asesor (productor)',
};

/**
 * Pedido esperando al proveedor cuyo plazo de confirmación ya venció (spec 8.1). El backend no
 * cambia el estado automáticamente, así que la UI lo deriva para no presentarlo como «a tiempo».
 */
export function isConfirmDeadlinePassed(
  o: { status: string; confirm_deadline: string | null | undefined },
  now: number = Date.now(),
): boolean {
  return o.status === 'awaiting_supplier' && !!o.confirm_deadline && new Date(o.confirm_deadline).getTime() <= now;
}
