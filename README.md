# AutoParts Pro - Multi-App Architecture

## Backend transition

`server1.1/` is the target backend. From the repository root, run it with `npm run dev:api`; its default port is 4101. Root convenience commands also include `npm run build:api`, `npm run test:api`, `npm run typecheck:api`, and `npm run db:validate:api`. Database deploy and integration commands are `npm run db:deploy:api:dev`, `npm run db:deploy:api:test`, and `npm run test:api:integration`; they retain the backend's development/test target guards.

The legacy backend remains available as `npm run dev:server` on port 4000 during the compatibility transition, but the three frontends now default to the current API at `server1.1/` on port 4101. If you need to point them to the legacy backend instead, set `VITE_API_BASE_URL` in the app-specific `.env.local` file. Do not use the unguarded legacy database scripts for the new backend.

The project has been separated into 3 independent, dedicated applications:

---

### 1. `client/` — Client Application
Contains all client portal features:
- **Port**: `http://localhost:3001`
- **Features**: Spare part requests creation & tracking, browsing incoming offers, order history, messaging, notifications, profile.
- **Run**:
  ```bash
  npm run dev:client
  # or
  cd client && npm run dev
  ```

---

### 2. `seller/` — Seller Application
Contains all seller portal features:
- **Port**: `http://localhost:3002`
- **Features**: Browse buyer requests, quote offers, order fulfillment, inventory management, sales reports, client messaging, notifications.
- **Run**:
  ```bash
  npm run dev:seller
  # or
  cd seller && npm run dev
  ```

---

### 3. `admin/` — Admin Application
Contains all platform management features:
- **Port**: `http://localhost:3003`
- **Features**: Platform overview dashboard, user moderation (clients & sellers), system-wide request/offer/order tracking, financial transactions, categories, reports, audit logs, system settings.
- **Run**:
  ```bash
  npm run dev:admin
  # or
  cd admin && npm run dev
  ```

---

### Project Structure Overview

```
talel/
├── package.json         # Root scripts (run dev:client, dev:seller, dev:admin)
├── client/              # Standalone Client Vite/React App (Port 3001)
│   ├── src/
│   │   ├── layouts/     # ClientLayout
│   │   ├── pages/       # Client pages (Dashboard, Requests, Offers, Orders, etc.)
│   │   ├── components/  # Reusable UI widgets
│   │   ├── store/       # Zustand store
│   │   ├── types/       # TypeScript types
│   │   └── utils/       # Helpers
│   └── package.json
│
├── seller/              # Standalone Seller Vite/React App (Port 3002)
│   ├── src/
│   │   ├── layouts/     # SellerLayout
│   │   ├── pages/       # Seller pages (Dashboard, Inventory, Offers, Sales, etc.)
│   │   └── ...
│   └── package.json
│
└── admin/               # Standalone Admin Vite/React App (Port 3003)
    ├── src/
    │   ├── layouts/     # AdminLayout
    │   ├── pages/       # Admin pages (Overview, Users, Transactions, Reports, etc.)
    │   └── ...
    └── package.json
```

