# Talel Client

The Client is supported with the `server1.1/` API on port `4101`. Do not launch it with the legacy `server/` API on port `4000`; the Client rejects that API base.

From the repository root, start the API in one terminal:

```powershell
npm run dev:api
```

In another terminal, start the Client:

```powershell
npm run dev:client
```

The Client is available at `http://localhost:3001`. Its example API configuration is in `.env.example` and targets `http://localhost:4101/api/v1`.
