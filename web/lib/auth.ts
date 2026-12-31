import type { NextAuthOptions } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { API } from './api';
export const authOptions: NextAuthOptions = {
  session: { strategy: 'jwt', maxAge: 8 * 3600 },
  pages: { signIn: '/login' },
  providers: [Credentials({
    credentials: { username: {}, password: {} },
    async authorize(c) {
      const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) });
      if (!r.ok) return null;
      const { user, accessToken } = await r.json();
      return { ...user, accessToken };
    },
  })],
  callbacks: {
    jwt({ token, user }) {
      if (user) Object.assign(token, { role: (user as any).role, accessToken: (user as any).accessToken });
      return token;
    },
    session({ session, token }) { (session.user as any).role = token.role; return session; },
  },
};
