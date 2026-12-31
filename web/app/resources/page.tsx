import Link from 'next/link';
import ResourceCard from '../../components/ResourceCard';
import { API, Resource } from '../../lib/api';
export const dynamic = 'force-dynamic';
export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const { q = '', page = '1' } = await searchParams;
  const res = await fetch(`${API}/resources?limit=5&page=${Number(page) || 1}&q=${encodeURIComponent(q)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not load events');
  const { data, meta } = await res.json();
  const href = (p: number) => `/resources?page=${p}&q=${encodeURIComponent(q)}`;
  return (<><h1 className="text-2xl font-bold">Events</h1>
    <form className="flex gap-2"><input name="q" defaultValue={q} placeholder="Search" /><button>Search</button></form>
    {data.length ? data.map((r: Resource) => <ResourceCard key={r.id} r={r} />) : <p>No events found.</p>}
    <div className="flex gap-4">{meta.page > 1 && <Link href={href(meta.page - 1)}>Previous</Link>}
      <span>Page {meta.page} of {meta.totalPages || 1}</span>
      {meta.page < meta.totalPages && <Link href={href(meta.page + 1)}>Next</Link>}</div></>);
}
