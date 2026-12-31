import pino from 'pino';
import { API } from '../../../lib/api';
export const dynamic = 'force-dynamic';
const log = pino();
export async function GET(req: Request) {
  const correlationId = req.headers.get('x-correlation-id');
  let up = false;
  try { up = (await fetch(new URL('/health', API), { cache: 'no-store', signal: AbortSignal.timeout(5000) })).ok; } catch {}
  log.info({ correlationId, api: up ? 'up' : 'down' }, 'health checked');
  return Response.json({ status: up ? 'ok' : 'error', uptime: process.uptime(), timestamp: new Date().toISOString(), dependencies: { api: up ? 'up' : 'down' } }, { status: up ? 200 : 503 });
}
