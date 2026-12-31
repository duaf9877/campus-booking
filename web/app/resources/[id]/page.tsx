import { notFound } from 'next/navigation';
import { API } from '../../../lib/api';
export const revalidate = 60;
export function generateStaticParams() { return []; }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await fetch(`${API}/resources/${encodeURIComponent(id)}`, { next: { revalidate: 60 } });
  if (res.status === 404) notFound();
  if (!res.ok) throw new Error('Could not load event');
  const { event: e } = await res.json();
  return (<><h1 className="text-2xl font-bold">{e.title}</h1><p>{e.description}</p><p>{e.venue} · {new Date(e.startsAt).toUTCString()}</p>
    <p>{e.seatsLeft} of {e.capacity} seats left</p><a className="underline" href="/dashboard">Book a seat</a></>);
}
