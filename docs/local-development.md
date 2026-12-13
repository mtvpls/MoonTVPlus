# Local SamTV development

Use Node.js 24 and pnpm 10.14.0 (same major toolchain as Cloudflare CI).
From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm dev:local
```

Open http://localhost:3000/admin or http://localhost:3000/tv. Login is sam-local; read the generated password with `cat .data/local-dev/owner-password`. The launcher uses a separate SQLite database and owner identity, loopback-only binding, and disables the production Upstash/TV env credentials. No Cloudflare deployment and no new service. Existing project env files should not contain production secrets in a dev checkout. The development launcher overrides the main storage and TV credential settings. Keep any local authorization distinct from production; a real provider login can occupy a separate device slot. Local test data is never automatically copied to production.

In another terminal:
```sh
pnpm check:network
pnpm typecheck
```

The network probe uses DNS and unsigned HTTPS HEAD requests, no account tokens. Any HTTP response shows transport worked; it does not prove authorization or POST compatibility. Compare Mac results to Worker diagnostics. Local Next.js dev has hot reload; for Cloudflare-specific compatibility use a separate local Worker build/preview with isolated bindings, never a remote database. Run `pnpm build:cloudflare` only with a suitable isolated build configuration, before a release. Local Node and Cloudflare egress are different.
