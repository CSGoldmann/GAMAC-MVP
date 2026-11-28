/**
 * Detección de claves que NUNCA deben ir en una app (L4): la clave secreta nueva
 * (`sb_secret_…`) y la clave service_role heredada, que es un JWT `eyJ…` con
 * `"role":"service_role"` en el payload (base64url, por eso no se ve como texto).
 * Decodificador propio: no depende de atob/Buffer (Hermes, Node y navegador).
 */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64UrlDecode(input: string): string | null {
  const s = input.replace(/-/g, '+').replace(/_/g, '/');
  let bits = 0;
  let acc = 0;
  const bytes: number[] = [];
  for (const ch of s) {
    if (ch === '=') break;
    const v = B64.indexOf(ch);
    if (v < 0) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  // El payload de un JWT de Supabase es JSON ASCII; los bytes > 127 no afectan a "role".
  return String.fromCharCode(...bytes);
}

/** ¿Es un JWT heredado de Supabase con role=service_role? */
export function isLegacyServiceRoleKey(key: string): boolean {
  const k = key.trim();
  if (!k.startsWith('eyJ')) return false;
  const parts = k.split('.');
  if (parts.length < 2 || !parts[1]) return false;
  const json = base64UrlDecode(parts[1]);
  if (!json) return false;
  try {
    const payload = JSON.parse(json) as { role?: unknown };
    return payload.role === 'service_role';
  } catch {
    return /"role"\s*:\s*"service_role"/.test(json);
  }
}

/** ¿La clave es secreta (nueva o heredada)? */
export function isSecretKey(key: string): boolean {
  return /service_role|sb_secret_/i.test(key) || isLegacyServiceRoleKey(key);
}
