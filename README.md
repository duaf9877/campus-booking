# Run locally (two terminals)
1. Edit `web/lib/me.ts` (name and registration number).
2. Backend (needs PostgreSQL, e.g. a free Neon database): `cd backend`, copy `.env.example` to `.env`, set DATABASE_URL, `npm install`, `npm run seed`, `npm start`.
3. Frontend: `cd web`, copy `.env.example` to `.env.local`, `npm install`, `npm run dev`.
Logins: student1 / pass1234, staff1 / pass1234. Use a fresh database (old demo users keep old passwords).

# Evidence
- Tests: `npm test`, screenshot to `web/evidence/tests.png`.
- E2E: `npx playwright install chromium`, then `npm run e2e`.
- Logs: `npm run dev | tee evidence/logs.txt`, then `curl -i -H "x-correlation-id: exam-129" http://localhost:3000/api/health`

# Deploy
- Backend on Render: root `backend`, build `npm install`, start `npm start`. Set DATABASE_URL, JWT_SECRET, ACCESS_TTL=8h, RATE_LIMIT_AUTH_MAX=200.
- Frontend on Vercel: root `web`. Set API_BASE_URL (https://YOUR-API.onrender.com/api/v1), NEXTAUTH_SECRET, NEXTAUTH_URL (your Vercel URL).
