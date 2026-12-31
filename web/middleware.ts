import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import pino from 'pino';
const log = pino();
export async function middleware(req: NextRequest) {
  const id = req.headers.get('x-correlation-id') || crypto.randomUUID();
  const path = req.nextUrl.pathname;
  log.info({ correlationId: id, method: req.method, path }, 'request received');
  const headers = new Headers(req.headers);
  headers.set('x-correlation-id', id);
  let res = NextResponse.next({ request: { headers } });
  if (path.startsWith('/dashboard') || path.startsWith('/staff')) {
    const token = await getToken({ req });
    if (!token) res = NextResponse.redirect(new URL(`/login?callbackUrl=${path}`, req.url));
    else if (path.startsWith('/staff') && token.role !== 'staff') res = NextResponse.redirect(new URL('/', req.url));
  }
  res.headers.set('x-correlation-id', id);
  log.info({ correlationId: id, status: res.status }, 'middleware finished');
  return res;
}
export const config = { runtime: 'nodejs', matcher: ['/((?!_next|favicon.ico).*)'] };
