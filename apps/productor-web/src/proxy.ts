import type { NextRequest } from 'next/server';
import { updateSession } from './lib/supabase/proxy';

// Next.js 16: «middleware» pasó a llamarse «proxy» (runtime Node.js).
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};
