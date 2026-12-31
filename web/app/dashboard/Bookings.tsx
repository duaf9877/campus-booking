'use client';
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import BookingForm from '../../components/BookingForm';
import type { Resource } from '../../lib/api';
type Booking = { id: string; eventId: string; eventTitle?: string; seats: number; status: string };
async function call(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const body = await r.json();
  if (!r.ok) throw new Error(body.error?.message || 'Request failed');
  return body;
}
function List() {
  const qc = useQueryClient();
  const key = ['bookings'];
  const bookings = useQuery({ queryKey: key, queryFn: () => call('/api/bookings') });
  const resources = useQuery({ queryKey: ['resources'], queryFn: () => call('/api/resources') });
  const list: Resource[] = resources.data?.data ?? [];
  const add = useMutation({
    mutationFn: (v: { resourceId: string; seats: number }) => call('/api/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData(key);
      const temp = { id: 'temp', eventId: v.resourceId, seats: v.seats, status: 'saving…' };
      qc.setQueryData(key, (old: any) => ({ ...old, data: [temp, ...(old?.data ?? [])] }));
      return { previous };
    },
    onError: (_e, _v, ctx) => qc.setQueryData(key, ctx?.previous),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
  return (<>
    <BookingForm resources={list} onBook={add.mutate} error={add.error?.message} />
    {bookings.isPending && <p>Loading…</p>}
    {bookings.error && <p role="alert">{bookings.error.message}</p>}
    <ul>{bookings.data?.data.map((b: Booking) => (<li key={b.id} className="border-b py-2">
      {b.eventTitle || list.find((r) => r.id === b.eventId)?.title || b.eventId}: {b.seats} seat(s), {b.status}</li>))}</ul>
  </>);
}
export default function Bookings() {
  const [client] = useState(() => new QueryClient());
  return <QueryClientProvider client={client}><List /></QueryClientProvider>;
}
