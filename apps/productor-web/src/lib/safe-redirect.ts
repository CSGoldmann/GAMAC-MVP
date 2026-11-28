/**
 * Destino interno seguro para redirecciones tras iniciar sesión o cambiar de organización.
 *
 * No basta con revisar prefijos («/», «//», «/\»): el analizador WHATWG URL del navegador elimina tabuladores y
 * saltos de línea y trata «\» como «/», así que «/\t/evil.com» se resolvería a https://evil.com/. Se rechaza todo
 * carácter de control, espacio o barra invertida y, además, se resuelve contra un origen ficticio: solo se acepta si
 * el resultado conserva ese origen. Se devuelve la ruta normalizada (pathname + search + hash).
 */
const PROBE_ORIGIN = 'http://hortinexo.invalid';

export function safeInternalPath(value: unknown, fallback = '/inicio'): string {
  if (typeof value !== 'string') return fallback;
  const v = value;
  if (v.length === 0 || v.length > 2048) return fallback;
  if (!v.startsWith('/') || v.startsWith('//')) return fallback;
  // Controles C0/C1, espacios de cualquier tipo y barra invertida.
  if (/[\u0000-\u001F\u007F-\u009F\s\\]/.test(v)) return fallback;
  let url: URL;
  try {
    url = new URL(v, PROBE_ORIGIN);
  } catch {
    return fallback;
  }
  if (url.origin !== PROBE_ORIGIN) return fallback;
  const path = `${url.pathname}${url.search}${url.hash}`;
  return path.startsWith('/') && !path.startsWith('//') ? path : fallback;
}
