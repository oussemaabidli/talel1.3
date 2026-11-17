# AutoParts Pro - Admin App
Admin panel. Run: `npm install && npm run dev` → http://localhost:3003
# Talel Host / Admin

The Host portal uses the supported `server1.1/` API on port `4101`. The legacy API in `server/` is maintained separately and is not the current Host/Admin target.

1. Configure `server1.1/` as described in [`../server1.1/README.md`](../server1.1/README.md).
2. Copy `.env.example` to `.env.local`; the checked-in API base targets `http://localhost:4101/api/v1`.
3. From the repository root, run `npm run dev:api` in one terminal and `npm run dev:admin` in another.

The Admin app is served at `http://localhost:3003`. Host sessions use the shared HTTP-only `talel_session` cookie. Host-only API routes are under `/api/v1/host/`; there is no Host sign-up flow.
