# @talel/design-system

Shared presentational components and tokens for the Client, Seller, and Admin applications. Auth and backend code are outside this package.

## Local development

From the repository root, on a fresh checkout:

    npm ci --prefix packages/design-system
    npm run build --prefix packages/design-system

Then install the consuming app and start it from a separate terminal:

    npm ci --prefix client
    npm run dev --prefix client

Use seller or admin in place of client when working in those apps. The application packages link to this directory using file:../packages/design-system. The package must be built first because the public exports resolve to dist/.

To rebuild JavaScript, CSS, and TypeScript declarations automatically while editing the package, leave this watcher running in another terminal:

    npm run dev --prefix packages/design-system

The watcher emits the initial outputs before watching subsequent source changes. Client, Seller, and Admin Vite configurations allow the linked package path and deduplicate React. CSS consumers import @talel/design-system/styles.css before their app-local stylesheet.

## Build and verification

    npm ci --prefix packages/design-system
    npm run build --prefix packages/design-system
    npm test --prefix packages/design-system

Client, Seller, and Admin CI jobs install and build this package before running the corresponding app install, tests, and production build. The package has no runtime dependencies; React and ReactDOM are peers supplied by each consuming application.
