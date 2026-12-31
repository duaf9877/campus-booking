import Link from 'next/link';
import type { Resource } from '../lib/api';
export default function ResourceCard({ r }: { r: Resource }) {
  return (<div className="border rounded p-4">
    <Link className="font-bold underline" href={`/resources/${r.id}`}>{r.title}</Link>
    <p>{r.venue}</p><p>{r.seatsLeft > 0 ? `${r.seatsLeft} of ${r.capacity} seats left` : 'No seats left'}</p>
  </div>);
}
