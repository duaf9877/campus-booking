import './globals.css';
import Link from 'next/link';
import { ME } from '../lib/me';
export const metadata = { title: 'Campus Booking' };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body className="min-h-screen flex flex-col">
    <nav className="flex gap-4 p-4 bg-gray-900 text-white">
      {[['/', 'Home'], ['/resources', 'Events'], ['/dashboard', 'Dashboard'], ['/staff', 'Staff'], ['/login', 'Login']].map(([h, t]) => <Link key={h} href={h}>{t}</Link>)}
    </nav>
    <main className="flex-1 w-full max-w-3xl mx-auto p-4 space-y-4">{children}</main>
    <footer className="p-4 text-center border-t">{ME}</footer>
  </body></html>);
}
