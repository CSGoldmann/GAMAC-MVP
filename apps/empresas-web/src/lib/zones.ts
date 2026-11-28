/**
 * Comunas del directorio. Desde la migración 20261127000200, search_suppliers compara región y comuna
 * con private.zone_key (sin mayúsculas, tildes ni espacios extra), igual que zoneKey aquí. La resolución
 * en el cliente se mantiene para mostrar la comuna tal como figura en las fichas y sugerirla (datalist).
 */
export interface DirectoryZone {
  region: string | null;
  comuna: string;
}

/** Clave de comparación: minúsculas, sin tildes ni diéresis, ñ→n, espacios colapsados. */
export function zoneKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Comunas únicas (por clave) ordenadas en español; si se indica región, solo las de esa región. */
export function comunasFor(zones: DirectoryZone[], region?: string | null): string[] {
  const seen = new Map<string, string>();
  for (const z of zones) {
    if (region && z.region !== region) continue;
    const k = zoneKey(z.comuna);
    if (k && !seen.has(k)) seen.set(k, z.comuna);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'es-CL'));
}

/**
 * Devuelve la comuna tal como está escrita en las fichas («rengo» → «Rengo», «Vina del Mar» →
 * «Viña del Mar»). Si no coincide con ninguna conocida, devuelve el texto recortado sin cambios
 * (el servidor responderá sin resultados, que es lo correcto).
 */
export function resolveComuna(input: string, zones: DirectoryZone[], region?: string | null): string {
  const raw = input.trim();
  const k = zoneKey(raw);
  if (!k) return raw;
  const inRegion = zones.filter((z) => !region || z.region === region);
  return (
    inRegion.find((z) => zoneKey(z.comuna) === k)?.comuna ??
    zones.find((z) => zoneKey(z.comuna) === k)?.comuna ??
    raw
  );
}
