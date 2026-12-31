import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getToken } from 'next-auth/jwt';
import { API } from '../../lib/api';
export default async function Staff() {
  const token = await getToken({ req: { cookies: await cookies(), headers: await headers() } as any });
  if (token?.role !== 'staff') redirect('/login'); // second role check, on the server
  const res = await fetch(`${API}/bookings?limit=100`, { cache: 'no-store', headers: { Authorization: `Bearer ${token.accessToken}` } });
  if (!res.ok) redirect('/login');
  const { data } = await res.json();
  return (<><h1 className="text-2xl font-bold">All bookings (staff)</h1>
    <ul>{data.map((b: any) => <li key={b.id}>{b.eventTitle || b.eventId}: {b.studentName || b.studentId}, {b.seats} seat(s), {b.status}</li>)}</ul></>);
}
