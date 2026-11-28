import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { supabaseEnv } from '../env';

/** Rutas accesibles sin sesión. Todo lo demás es privado. */
const PUBLIC_PATHS = ['/login'];

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Refresca la sesión de Supabase en cada solicitud (patrón de @supabase/ssr) y protege las rutas
 * privadas. En Next 16 este código corre en `src/proxy.ts` (la convención middleware.ts quedó obsoleta).
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const { url, key } = supabaseEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [h, v] of Object.entries(headers ?? {})) response.headers.set(h, v);
      },
    },
  });

  // No intercalar código entre createServerClient y getClaims: aquí se refresca el token.
  let signedIn = false;
  try {
    const { data } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims?.sub);
  } catch {
    signedIn = false;
  }

  const { pathname, search } = request.nextUrl;
  const withCookies = (target: NextResponse) => {
    for (const c of response.cookies.getAll()) target.cookies.set(c);
    target.headers.set('Cache-Control', 'private, no-store');
    return target;
  };

  if (!signedIn && !isPublic(pathname)) {
    const login = request.nextUrl.clone();
    login.pathname = '/login';
    login.search = '';
    if (pathname !== '/') login.searchParams.set('next', `${pathname}${search}`);
    return withCookies(NextResponse.redirect(login));
  }
  if (signedIn && pathname === '/login') {
    const home = request.nextUrl.clone();
    home.pathname = '/inicio';
    home.search = '';
    return withCookies(NextResponse.redirect(home));
  }

  // Páginas personalizadas: nunca en caché compartida (16.1).
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
