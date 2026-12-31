import Link from 'next/link';
export default function Home() {
  return (<><h1 className="text-3xl font-bold">Campus Resource Booking</h1><p>Browse campus events and reserve your seats.</p>
    <Link className="underline" href="/resources">Browse events</Link> · <Link className="underline" href="/dashboard">My bookings</Link></>);
}
