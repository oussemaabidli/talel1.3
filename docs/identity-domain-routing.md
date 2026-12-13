# TALEL application-origin API routing

## One-port local development

Run `npm run dev:all` from the repository root and open `http://localhost:3000`. The gateway maps `/` to Auth, `/client/` to Client, `/seller/` to Seller, `/admin/` to Host/Admin, and `/api/v1/` to the shared `server1.1` API. The Vite apps and API still run on private local upstream ports; the browser uses one origin and one visible port. SSO callbacks use app-specific paths on that origin so each workspace can receive its own authorization code.

After email activation and password sign-in, the root Auth page routes to the single role returned by the API: `CLIENT` → `/client/`, `SELLER` → `/seller/`, `HOST` → `/admin/`. Registration creates a pending account, email activation is the next required step, and optional SMS phone verification follows it. Users can skip phone verification and use the account with an unverified phone, then verify later from account security settings. SMS remains required for SMS-dependent recovery and sensitive actions. The workspace completes the same authorization-code exchange as before. Requests to protected APIs continue to derive role and permissions from the authenticated session.

This deployment pattern keeps the shared `server1.1` backend while making the browser call `/api/v1` on the application it is using. The reverse proxy forwards all four application origins to the same API process and does not add a cookie `Domain` attribute.

## Cookie ownership

- Auth serves and proxies `/api/v1` on the Auth origin. The central `talel_sso` cookie is host-only on that origin.
- Client, Seller, and Admin each proxy `/api/v1` on their own origin. The backend sets their distinct application session cookies through that same-origin response, so each cookie is host-only on the corresponding application origin.
- Keep the public apps on HTTPS. The API sets `HttpOnly`, `Secure`, `SameSite=Lax`, and `Path=/api/v1` in production.
- Do not add a parent-domain cookie rewrite or share the SSO cookie with the three workspace origins.

## Routing setup

`deploy/nginx/talel-apps.conf.template` shows four static frontends with `/api/v1/` forwarded to one `server1.1` upstream. Fill the template variables from deployment configuration and render it with `envsubst` using an explicit variable list, for example:

```sh
envsubst '${SERVER1_1_UPSTREAM} ${AUTH_DOMAIN} ${CLIENT_DOMAIN} ${SELLER_DOMAIN} ${ADMIN_DOMAIN} ${AUTH_ROOT} ${CLIENT_ROOT} ${SELLER_ROOT} ${ADMIN_ROOT} ${TLS_CERTIFICATE} ${TLS_PRIVATE_KEY}' \
  < deploy/nginx/talel-apps.conf.template > /etc/nginx/conf.d/talel-apps.conf
```

The API upstream must be reachable only from trusted proxy/network paths. Configure `ALLOWED_ORIGINS` with the exact four HTTPS origins. Configure `SSO_REDIRECT_URIS` with the exact Client, Seller, and Admin `/sso/callback` URIs and set `AUTH_APP_URL` to the Auth frontend origin. Do not include wildcards.

Set `VITE_API_BASE_URL=/api/v1` for all four frontend builds. On the three workspaces, set `VITE_AUTH_BASE_URL` to the Auth frontend origin. The Auth frontend validates the `continue` URL against its own `/api/v1/sso/authorize` origin. During local development each Vite config proxies `/api/v1` to `http://localhost:4101`.

The template is not a production deployment by itself: DNS, certificate provisioning, upstream network policy, static artifact paths, proxy health checks, and live cookie/SSO browser verification must be supplied and validated by the deployment environment.
