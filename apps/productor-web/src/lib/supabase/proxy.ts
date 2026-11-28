import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getPublicEnv } from '../env';

/** Rutas accesibles sin sesión. */
const PUBLIC_PATHS = ['/login', '/acerca'];

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Refresca la sesión de Supabase en cada navegación (D13) y protege las rutas privadas.
 * Patrón de @supabase/ssr: getAll/setAll sobre la solicitud y la respuesta.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const env = getPublicEnv();

  let response = NextResponse.next({ request });
  let hasSession = false;

  if (env) {
    const supabase = createServerClient(env.url, env.publishableKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
          for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
        },
      },
    });
    try {
      // Valida el JWT (y lo refresca si venció). Sin cookies de sesión no hay llamada de red.
      const { data } = await supabase.auth.getClaims();
      hasSession = Boolean(data?.claims?.sub);
    } catch {
      hasSession = false;
    }
  }

  if (!hasSession && !isPublic(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    if (pathname !== '/') url.searchParams.set('next', `${pathname}${search}`);
    const redirect = NextResponse.redirect(url);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    redirect.headers.set('Cache-Control', 'private, no-store');
    return redirect;
  }

  if (!isPublic(pathname)) {
    // Páginas privadas: nunca en caché compartida.
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
  }
  return response;
}
