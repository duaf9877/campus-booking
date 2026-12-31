| Page | Strategy | Reason |
|---|---|---|
| / | SSG | Text never changes per user or request |
| /resources | SSR (no-store) | Search, page and seat counts must be current |
| /resources/[id] | ISR, revalidate 60 | Details change rarely; fast, refreshed every minute |
| /dashboard | Client Component + TanStack Query | Private data, optimistic updates |
| /login | Client Component | Interactive form |
| /staff | SSR | Private, role checked on every request |
