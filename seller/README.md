# Talel Seller

Seller portal built with React, TypeScript, and Vite. The current Seller and Host API is `server1.1/` on port `4101`, matching the checked-in `.env.example`.

## Run locally

From the repository root, start the API in one terminal:

```powershell
npm run dev:api
```

In another PowerShell window, start Seller:

```powershell
npm run dev:seller
```

The Seller app runs at `http://localhost:3002`. API environment configuration and routes are documented in [server1.1/README.md](../server1.1/README.md). The legacy API in `server/` remains available for legacy-only work and is not selected by the current Seller API example.
