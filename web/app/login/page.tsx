'use client';
import { signIn } from 'next-auth/react';
import { useState } from 'react';
export default function Login() {
  const [error, setError] = useState('');
  return (<form className="flex flex-col gap-2 max-w-xs" onSubmit={async (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await signIn('credentials', { username: f.get('username'), password: f.get('password'), redirect: false });
    if (!r?.ok) return setError('Invalid username or password');
    const to = new URLSearchParams(location.search).get('callbackUrl') || '';
    location.href = /^\/(dashboard|staff)$/.test(to) ? to : '/dashboard';
  }}>
    <input name="username" placeholder="Username" required /><input name="password" type="password" placeholder="Password" required />
    <button>Log in</button>{error && <p role="alert" className="text-red-600">{error}</p>}
  </form>);
}
