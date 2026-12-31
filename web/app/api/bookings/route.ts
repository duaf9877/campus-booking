import { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';
import pino from 'pino';
import { API } from '../../../lib/api';
const log = pino();
async function proxy(req: NextRequest, path: string) {
  const token = await getToken({ req });
  if (!token) return Response.json({ error: { message: 'Please log in' } }, { status: 401 });
  const r = await fetch(API + path, { method: req.method, cache: 'no-store',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token.accessToken}` },
    body: req.method === 'POST' ? await req.text() : undefined });
  log.info({ correlationId: req.headers.get('x-correlation-id'), status: r.status }, 'booking API call');
  return Response.json(await r.json(), { status: r.status });
}
export const GET = (req: NextRequest) => proxy(req, '/bookings/mine?limit=100');
export const POST = (req: NextRequest) => proxy(req, '/bookings');
