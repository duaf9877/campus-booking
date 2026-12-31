'use client';
import { useState } from 'react';
import type { Resource } from '../lib/api';
export default function BookingForm({ resources, onBook, error }: { resources: Resource[]; onBook: (v: { resourceId: string; seats: number }) => void; error?: string }) {
  const [id, setId] = useState('');
  const [seats, setSeats] = useState('1');
  const [msg, setMsg] = useState('');
  return (<form className="space-y-2" noValidate onSubmit={(e) => {
    e.preventDefault();
    const n = Number(seats);
    if (!id || !Number.isInteger(n) || n < 1 || n > 5) return setMsg('Choose an event and 1 to 5 seats');
    setMsg(''); onBook({ resourceId: id, seats: n });
  }}>
    <select aria-label="Event" value={id} onChange={(e) => setId(e.target.value)}>
      <option value="">Choose event</option>{resources.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
    </select>{' '}
    <input aria-label="Seats" type="number" value={seats} onChange={(e) => setSeats(e.target.value)} />{' '}
    <button>Book</button>
    {(msg || error) && <p role="alert" className="text-red-600">{msg || error}</p>}
  </form>);
}
