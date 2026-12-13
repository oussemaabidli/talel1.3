# Talel — Unified Design System Implementation Specification

**Status:** Technical implementation specification  
**Scope:** Shared visual and interaction primitives for Client, Seller, and Admin  
**Authority:** Client product requirements are defined by [CLIENT_PRODUCT_SPECIFICATION.md](CLIENT_PRODUCT_SPECIFICATION.md). This document describes the package and integration approach; it does not approve changes to Auth, backend behavior, or role-specific product behavior.

## 1. Goals and boundaries

Create a shared package at packages/design-system/ for visual primitives, tokens, and accessible presentation. Keep application state, data access, routes, permissions, status meanings, business rules, and product workflows inside their owning apps.

The package must:

- Be independently buildable and consumed by Client, Seller, and Admin.
- Publish ESM JavaScript, TypeScript declarations, and a CSS subpath.
- Keep React and ReactDOM as peer dependencies.
- Avoid coupling components to Zustand or app-local helpers.
- Preserve existing Seller and Admin notification events and behavior when their toast renderer is replaced.
- Bundle into each consuming app's static output; it is not a separately deployed service.
- Leave Auth, backend behavior, and all marketplace business rules outside scope.

This specification records proposals and implementation checks. It does not authorize creating the package or changing application configuration.

## 2. Current repository findings

The reviewed repository uses separate npm packages and lockfiles for Client, Seller, and Admin. The root package is not currently configured as an npm workspace, and its root lockfile does not represent the app dependency graphs. The frontend apps use React/Vite and TypeScript with bundler module resolution. Their Tailwind content scans are app-local.

The current Client, Seller, and Admin UI component index files are identical in appearance, but some components depend on app-local state or business helpers. Status mappings and currency formatting also differ. Share only neutral presentation and interaction primitives; retain role-specific adapters and logic.

The existing CI frontend matrix includes Auth, Client, Seller, and Admin. It installs and builds each app from its own package directory and lockfile. The development runner and gateway route Auth separately. The inspected Nginx template gives Auth its own host/static root and routes the other apps separately.

The repository had unrelated uncommitted changes before this documentation task. Preserve them during implementation. The read-only review did not inspect files under auth/; Auth isolation must therefore be verified during implementation using the protected checks in Section 9.

## 3. Independent package and local resolution

### 3.1 Package strategy

Use an independent package at packages/design-system/, linked only from Client, Seller, and Admin with a local dependency:

    {
      "dependencies": {
        "@talel/design-system": "file:../packages/design-system"
      }
    }

Keep the current per-app installation model. Do not add npm workspaces as part of this proposal. Maintain:

- One package manifest and lockfile for packages/design-system/.
- Updated client/package.json and client/package-lock.json.
- Updated seller/package.json and seller/package-lock.json.
- Updated admin/package.json and admin/package-lock.json.
- The current root lockfile remains outside this package's dependency graph.

The local dependency must contain only built runtime files and peer dependencies at runtime. Build-tool and type-generation dependencies belong in the design-system package's development dependencies.

### 3.2 Vite and React resolution

Because the linked package lives outside each frontend's Vite root, explicitly allow the package directory through each consuming Vite dev server's filesystem policy. Confirm the linked package is served from its real path during development.

Declare react and react-dom as peer dependencies, externalize them in the library build, and configure/verify Vite resolution so app components and design-system components use the same React instance. Do not bundle a second copy of React in the shared library.

### 3.3 Local development build order

- First local use: install the design-system package's own locked development dependencies and build it.
- Consumer app development: make the built package output available before starting the app's Vite server.
- Package source changes: run the package in watch mode and let Client, Seller, and Admin consume its rebuilt output.
- Combined development orchestration: start the shared package build/watch for the three consuming apps. Auth must start independently and must not depend on this package build.
- Individual Auth development must remain usable without building or installing the design-system package.

Do not leave consumers pointing at unbuilt source unless Vite/TypeScript support for that mode is deliberately specified and verified.

## 4. Package exports and build outputs

### 4.1 JavaScript exports

Publish ESM JavaScript from dist/index.js and use named exports for the supported components and tokens. Keep the export surface explicit. Do not export app stores, route components, API clients, marketplace data models, status mappings, or authentication logic.

Proposed package entry fields:

    {
      "name": "@talel/design-system",
      "type": "module",
      "files": ["dist"],
      "main": "./dist/index.js",
      "module": "./dist/index.js",
      "types": "./dist/index.d.ts",
      "exports": {
        ".": {
          "types": "./dist/index.d.ts",
          "import": "./dist/index.js",
          "default": "./dist/index.js"
        },
        "./styles.css": "./dist/styles.css"
      },
      "sideEffects": ["**/*.css"],
      "peerDependencies": {
        "react": "^19.2.8",
        "react-dom": "^19.2.8"
      }
    }

Treat this as the proposed package contract. Validate it against the repository's Node, npm, Vite, and TypeScript versions during implementation. React must remain external in the JavaScript build.

### 4.2 TypeScript declarations

Generate declaration files into dist/, including dist/index.d.ts, and expose them from both the top-level types field and the types condition of the root export. The build must fail if a public component/type export has no declaration.

The public API should type its props and supported toast tones explicitly. App-local models should not leak into package declarations. The package output should resolve under the consuming apps' existing TypeScript bundler module resolution without adding app-local path aliases.

### 4.3 CSS export and Tailwind integration

Proposed CSS entry: @talel/design-system/styles.css, backed by dist/styles.css. The package should publish compiled, ordinary CSS with design tokens and component styles. Import package CSS before app-local index.css so app-specific styles can override it intentionally.

The proposed integration does not require Tailwind to scan design-system source, and it does not require changing the current app-local Tailwind content globs. Avoid publishing uncompiled Tailwind utility classes that depend on a consumer's Tailwind configuration.

**Clarification A — confirm during implementation:** Verify the exact CSS subpath and the final import/layer order in all three apps. Confirm whether package CSS remains plain compiled CSS or requires any Tailwind processing. Do not modify Tailwind configuration unless the need is demonstrated and reviewed. Check for selector collisions with existing app styles.

## 5. Build and CI order

The package must be built before each consuming frontend is tested or built:

1. Install the design-system package with its own lockfile using npm ci.
2. Build the design-system package, producing ESM, declarations, and CSS under dist/.
3. Run the consuming app's existing npm ci using that app's lockfile.
4. Run the app's existing tests and production build.

For CI, apply steps 1–2 only to Client, Seller, and Admin jobs. Include both the app lockfile and design-system lockfile in the relevant dependency cache key. Preserve existing Auth install, test, build, and cache behavior.

For local development, provide an initial package build and a watch workflow for package changes. Do not require Auth or the backend to install or build the package.

**Clarification B — verify actual compatibility during implementation:** The proposed file:../packages/design-system dependency and this install order have not been verified by running npm. Verify the real dependency declaration and npm ci behavior independently for Client, Seller, and Admin using their lockfiles, plus the package's own locked install. Verify that the linked build output is present and consumed by Vite and TypeScript. Do not install dependencies or run these checks as part of the present documentation-only task. If the local dependency fails, stop and review the package strategy; do not silently convert the repository to workspaces or change Auth's install path.

## 6. Shared component boundaries

Good package candidates are visual primitives whose behavior can be expressed through props, such as buttons, inputs, dialogs, badges, skeletons, tabs, pagination, and toast rendering.

Each app retains its own:

- State stores and event triggers.
- API calls, validation, and persistence.
- Routes, navigation, permissions, and business workflows.
- Status translations, currency formatting, marketplace models, and role-specific copy.
- Authentication, authorization, and session behavior.

A shared component may offer visual variants, but it must not decide what an app's status means or call an app's store/API itself. Use thin app-local adapters where an existing app contract needs to feed a shared visual component.

## 7. Seller and Admin toast adapter contract

### 7.1 Existing behavior to preserve

Seller and Admin currently have matching local toast stores and matching toast renderers. Each store holds a list with id, type, and message; current types are success, error, and info. Existing calls append to the list, auto-remove each toast after 4,000 ms, and allow manual dismissal. The renderer displays the ordered stack in the top-right corner at z-index 100, with the current entry/exit styling and responsive width constraints.

Do not change the callers, messages, triggers, store ownership, order, timeout, or dismissal outcome when adopting the shared renderer.

### 7.2 Shared renderer API

The shared toast renderer must be presentation-only, with a contract equivalent to:

    type ToastTone = "success" | "error" | "warning" | "info";

    interface ToastItem {
      id: string;
      type: ToastTone;
      message: string;
    }

    interface ToastViewportProps {
      items: readonly ToastItem[];
      onDismiss: (id: string) => void;
    }

Each app-local adapter reads the existing app store and passes its toast items plus removeToast as onDismiss. Keep timing and queue/stack state in the app store; the shared renderer must not start a second timer, store, or independent event queue. It must render items in existing order and allow each item's existing dismissal callback.

The shared renderer should meet the Client accessibility target with screen-reader announcements, an accessible dismiss control, visible focus, keyboard operation, and reduced-motion support. These presentation improvements must not change Seller/Admin notification triggers or messages.

Support warning in the shared component for the approved design-system API. Do not change existing Seller/Admin store unions or emit new warning events during extraction. Any future app adoption of warning toasts is an app-specific change.

## 8. Proposed semantic tokens and contrast verification

The following token values are proposed technical defaults, not additional approved product decisions. Foreground/surface ratios were calculated from the sRGB values below.

| Semantic role | Proposed foreground | Proposed surface | Contrast |
|---|---:|---:|---:|
| Border/default | #737373 | #FFFFFF | 4.74:1 |
| Border/default | #737373 | #F4F4F4 | 4.31:1 |
| Disabled text | #525252 | #E5E5E5 | 6.20:1 |
| Focus indicator | #005FCC | #FFFFFF | 5.98:1 |
| Focus indicator | #005FCC | #F4F4F4 | 5.44:1 |
| Success | #166534 | #F0FDF4 | 6.81:1 |
| Warning | #854D0E | #FFFBEB | 6.61:1 |
| Error | #B91C1C | #FEF2F2 | 5.91:1 |
| Information | #1D4ED8 | #EFF6FF | 6.16:1 |

The approved core palette has these calculated checks:

- #101010 on #F4F4F4: 17.30:1.
- #292929 on #F4F4F4: 13.23:1.
- #DC2626 on white: 4.83:1.
- #DC2626 on #F4F4F4: 4.39:1.

The approved accent red does not meet the 4.5:1 normal-text target on the approved page background. Keep it for accents and uses that meet the relevant criterion; use an accessible semantic text token for normal text on #F4F4F4. Do not change the approved palette decision.

Before release, verify every actual foreground/background pairing for normal and large text, icons, component boundaries, error states, disabled controls, focus rings, hover states, and filled semantic variants. WCAG 2.2 AA requires 4.5:1 for normal text and 3:1 for large text and relevant non-text UI contrast. Check visible focus and that focused content is not obscured. Include automated contrast checks and manual keyboard, screen-reader, zoom/reflow, and reduced-motion review. Record the tested color pairs and results. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

The contrast values above are proposed-pair calculations, not a completed audit of every component state. Automated and manual accessibility checks remain required during implementation.

## 9. Auth isolation protections

The design-system package is for Client, Seller, and Admin only. Auth is explicitly outside its dependency and deployment graph.

During implementation:

- Do not add the package dependency to Auth.
- Do not modify files under auth/, including its manifest, lockfile, source, TypeScript/Vite configuration, or scripts.
- Do not make Auth a package workspace or require it to install/build the design-system package.
- Preserve Auth's existing development command, environment, port, gateway routing, CI install/test/build commands, cache dependency path, and deployment host/static root.
- Keep Auth capable of starting independently when the design-system build fails or is unavailable.
- Keep package assets bundled into Client/Seller/Admin outputs; do not add an Auth asset route, static root, or deployment step.

**Clarification C — verify Auth isolation during implementation:** Before and after package integration, review the planned diff and CI/dev/deployment configuration to confirm Auth's manifest, lockfile, command, cache inputs, job behavior, routing, and deployment configuration have not changed. This verification was not performed on files under auth/ during the read-only review. If an integration approach requires changing Auth, stop and revise the plan rather than treating that change as implicit.

## 10. Deployment

The package is a build-time dependency of Client, Seller, and Admin. Its JavaScript and CSS are included in the normal static build outputs of those apps. Keep existing application hosts, paths, API routing, and Nginx topology. Do not deploy the design-system package as a standalone application. Do not change Auth deployment behavior.

## 11. Remaining technical clarifications and release gates

The following are required implementation-time confirmations:

1. **Exact CSS export and Tailwind integration:** Confirm @talel/design-system/styles.css, CSS processing, import order/layers, and whether any Tailwind integration is actually needed. The proposed default is compiled plain CSS, imported before each app's local stylesheet, with no Tailwind content-glob changes.
2. **Actual file: and npm ci compatibility:** Verify the real package link, lockfile updates, package build order, and clean installs for all three consuming apps. No install was run for this documentation task.
3. **Auth isolation:** Verify the actual diff and all Auth-related dependency, development, CI, routing, and deployment references during implementation. Auth must remain outside the package graph.

Do not mark any of these checks complete based only on this document. Record the verification results in implementation review notes before release.

## 12. Documentation-only review record

This specification is based on the accepted read-only review and the approved Client product specification. It does not itself create a package, edit app code/configuration, install dependencies, run tests/builds, touch backend or Auth files, or stage/commit/push changes.

Current repository configuration and package behavior must be rechecked when implementation begins, since this document is a proposal and explicit verification checklist rather than evidence that the package integration has already been performed.
