/**
 * Fechas de presentación en America/Santiago (D14). Fechas comerciales como 'AAAA-MM-DD';
 * eventos técnicos como ISO UTC. Si el motor JS no soporta zonas horarias de Intl, se usa la
 * hora local del teléfono (normalmente la misma en Chile).
 */

const TZ = 'America/Santiago';

interface Parts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
}

function partsInSantiago(d: Date): Parts {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const p: Record<string, string> = {};
    for (const part of fmt.formatToParts(d)) p[part.type] = part.value;
    if (p.year && p.month && p.day) {
      return { year: p.year, month: p.month, day: p.day, hour: p.hour === '24' ? '00' : p.hour ?? '00', minute: p.minute ?? '00' };
    }
  } catch {
    // sin soporte de zona horaria → hora local
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return { year: String(d.getFullYear()), month: pad(d.getMonth() + 1), day: pad(d.getDate()), hour: pad(d.getHours()), minute: pad(d.getMinutes()) };
}

/** Fecha de hoy en Chile, 'AAAA-MM-DD'. */
export function todayISO(now: Date = new Date()): string {
  const p = partsInSantiago(now);
  return `${p.year}-${p.month}-${p.day}`;
}

export function firstDayOfMonthISO(now: Date = new Date()): string {
  const p = partsInSantiago(now);
  return `${p.year}-${p.month}-01`;
}

export function firstDayOfYearISO(now: Date = new Date()): string {
  return `${partsInSantiago(now).year}-01-01`;
}

/** 'AAAA-MM-DD' → 'DD-MM-AAAA'. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Instante (ISO UTC o epoch ms) → 'DD-MM-AAAA HH:MM' en Chile. */
export function formatDateTime(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const d = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const p = partsInSantiago(d);
  return `${p.day}-${p.month}-${p.year} ${p.hour}:${p.minute}`;
}

/** Días completos transcurridos desde un instante ISO. */
export function daysSince(iso: string | null | undefined, now: number = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.floor((now - t) / 86_400_000);
}

/**
 * Último segundo de un día comercial en Chile como instante ISO con desfase explícito
 * (p. ej. vigencia de una oferta «hasta el 05-12-2026»). Prueba −03:00 y −04:00 (horario de
 * verano/invierno); si el motor no tiene zonas horarias, usa −04:00 (más conservador).
 */
export function endOfDaySantiagoISO(dateIso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!m) return dateIso;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  for (const off of [3, 4]) {
    const t = new Date(Date.UTC(y, mo - 1, d, 23 + off, 59, 59));
    const p = partsInSantiago(t);
    if (Number(p.day) === d && p.hour === '23') return `${dateIso}T23:59:59-0${off}:00`;
  }
  return `${dateIso}T23:59:59-04:00`;
}
