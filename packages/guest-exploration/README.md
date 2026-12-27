# Découvrir Talel

The Client and Seller applications expose discovery entry points at
`/decouvrir` when run independently and at `/client/decouvrir` and
`/seller/decouvrir` through the development gateway.

Discovery renders the existing workspace layouts and page components. Client
pages receive an example view of their existing store shape. Seller pages use
the same read adapter with either example responses or the existing API client.
The shared discovery provider supplies contextual registration dialogs using
each application's existing modal.

For separate deployments, configure `VITE_CLIENT_EXPLORER_URL` and
`VITE_SELLER_EXPLORER_URL` at build time. The applications also use the
existing `VITE_AUTH_BASE_URL` setting.

Run `npm --prefix packages/guest-exploration test` for fixture, shared
dashboard/layout rendering and development deep-link tests.

## Remaining work

Discovery is still selected by its entry URL. Server-confirmed mode selection,
session transitions, authentication continuation, authenticated draft restoration
and backend authorization verification remain outstanding. Browser interaction
and accessibility checks also remain outstanding. Seller messages, documents
and settings have no corresponding standalone pages in the current workspace.
