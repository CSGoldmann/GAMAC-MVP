import { isIsoDate } from '@hortinexo/domain';

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export function str(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.trim() ? s.trim() : undefined;
}

export function dateParam(v: string | string[] | undefined): string | undefined {
  const s = str(v);
  return s && isIsoDate(s) ? s : undefined;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: string | undefined | null): v is string {
  return typeof v === 'string' && UUID_RE.test(v);
}
