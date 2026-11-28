/**
 * Presentación es-CL, zona America/Santiago (D14). Fechas comerciales `YYYY-MM-DD` se muestran
 * sin conversión horaria; eventos técnicos (timestamptz UTC) se convierten a hora de Chile.
 */
import { formatCLP, formatQuantity, unitLabel } from '@hortinexo/domain';

export const TIME_ZONE = 'America/Santiago';

/** Fecha de hoy en Chile como YYYY-MM-DD. */
export function todayCL(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Primer y último día del mes actual en Chile. */
export function currentMonthCL(now: Date = new Date()): { from: string; to: string } {
  const today = todayCL(now);
  const [y, m] = today.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

/** «2026-11-27» → «27 nov 2026». Sin conversión de zona (es una fecha comercial). */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return value;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

const DATE_TIME = new Intl.DateTimeFormat('es-CL', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** Evento técnico (ISO UTC) en hora de Chile: «27 nov 2026, 14:05». */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return DATE_TIME.format(d);
}

export function money(value: number | string | bigint | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  try {
    if (typeof value === 'string') return formatCLP(BigInt(value.split('.')[0] ?? '0'));
    return formatCLP(value);
  } catch {
    return String(value);
  }
}

/** Decimal de la base (número JSON o cadena) a cadena segura para el dominio. */
export function dec(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '0';
  if (typeof value === 'number') {
    const s = String(value);
    return /e/i.test(s) ? value.toFixed(4) : s;
  }
  return value;
}

/** «1.234,5 kilos». */
export function qty(value: number | string | null | undefined, unit?: string | null): string {
  let text: string;
  try {
    text = formatQuantity(dec(value));
  } catch {
    text = String(value ?? '—');
  }
  if (!unit) return text;
  return `${text} ${unitLabel(unit, dec(value))}`;
}

/** Precio unitario: «$600 por kilo». */
export function unitPrice(value: number | string | null | undefined, unit?: string | null): string {
  let text: string;
  try {
    text = `$${formatQuantity(dec(value))}`;
  } catch {
    text = String(value ?? '—');
  }
  return unit ? `${text} por ${unitLabel(unit)}` : text;
}

export function isPast(iso: string | null | undefined, now: Date = new Date()): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && t < now.getTime();
}

/** Desfase de America/Santiago (p. ej. «-03:00») vigente en una fecha dada. */
export function santiagoOffset(date: Date): string {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'longOffset' })
      .formatToParts(date)
      .find((p) => p.type === 'timeZoneName')?.value;
    const m = /GMT([+-]\d{2}):?(\d{2})?/.exec(part ?? '');
    if (m) return `${m[1]}:${m[2] ?? '00'}`;
  } catch {
    /* sin soporte de longOffset */
  }
  return '-03:00';
}

/** Fin del día comercial (23:59:59 en Chile) de una fecha YYYY-MM-DD, como ISO con desfase. */
export function endOfDayCL(date: string): string {
  const probe = new Date(`${date}T16:00:00Z`);
  return `${date}T23:59:59${santiagoOffset(probe)}`;
}

/** Instante ISO → fecha comercial en Chile (YYYY-MM-DD). */
export function isoToDateCL(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : todayCL(d);
}
