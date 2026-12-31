import { API } from '../../../lib/api';
export const dynamic = 'force-dynamic';
export async function GET() {
  const r = await fetch(`${API}/resources?limit=100`, { cache: 'no-store' });
  return Response.json(await r.json(), { status: r.status });
}
