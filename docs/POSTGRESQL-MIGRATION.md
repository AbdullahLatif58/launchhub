# PostgreSQL and account configuration

Hosted LaunchHub uses the RWLA PostgreSQL database through Prisma 7 and the `pg` driver adapter. The local SQLite database remains available for offline development and regression tests. Application login, user-specific platform accounts, and extension sessions require PostgreSQL.

## Configure

Set these values in `.env.local` for local Next.js development or in the production environment. Do not commit the file.

```text
RWLA_DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require
RWLA_PG_POOL_MAX=8
APP_BASE_URL=http://127.0.0.1:3000
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
AUTH_SECRET=<at least 32 random characters>
PLATFORM_CREDENTIALS_KEY=<32 random bytes, base64 or hex>
```

Generate the credential encryption key once with `openssl rand -base64 32`. Keep it in the secret manager and retain the same key across deployments. Losing or rotating the key without re-encrypting account rows makes saved platform passwords unavailable; users must re-enter those passwords. Register `${APP_BASE_URL}/api/auth/google/callback` as the Google OAuth redirect URI.

LaunchHub login and signup authenticate users to the workspace. Platform account settings are separate and scoped by LaunchHub user and platform host. Email/password platform credentials are encrypted with AES-256-GCM, bound to the user, platform and account, and never included in saved products, recordings, run snapshots, logs or ordinary API responses. The extension background worker receives a one-time credential envelope encrypted to an ephemeral key; the extension decrypts it in memory immediately before it fills a verified platform form. Google authentication reuses the platform-specific selectors and recorded Continue steps without storing a Google password.

## Migrate and verify

1. Keep the project `data/` directory and its `assets/` folder on persistent storage. Recorder data moves into PostgreSQL as JSONB without changing its v1 structure; uploaded file bytes remain in the existing protected asset directory.
2. Keep the pre-migration checkpoint under `backups/pre-postgresql-migration-2026-12-17/` and the platform-auth structure checkpoint under `backups/pre-platform-auth-structure-2026-12-17/`. Their manifests record the preserved source data and checksums.
3. Set `RWLA_DATABASE_URL`, `AUTH_SECRET`, and `PLATFORM_CREDENTIALS_KEY`, then run:

```sh
npm run db:generate
npm run db:migrate
npm run db:verify
```

The Prisma migrations create the account, session, recorder, product, queue and workflow tables. The import uses migration markers so rerunning it does not overwrite later PostgreSQL data. Existing product, campaign, queue and imported-draft IDs and timestamps are retained. Existing recordings, scenarios if present in the snapshot, saved values, revision snapshots and historical runs remain in the recorder snapshot as-is. Migration verification checks the active NoonLaunch workflow still has 27 steps.

Production startup fails if `RWLA_DATABASE_URL` is missing. `npm run db:verify` requires a reachable, migrated RWLA database and does not substitute a local SQLite check.

## Source layout

- `server/auth/`: LaunchHub password hashing, Google OAuth and user-bound extension sessions.
- `server/platforms/auth/`: encrypted credential vault, account ownership, platform auth adapter contract and one-time encrypted extension handoff.
- `server/platforms/adapters/`: platform recording adapters, selectors, and site-specific recording configuration.
- `server/platforms/workflows/`: shared multi-platform validation, account resolution, retry and queue orchestration.
- `server/recordings/`: recording-only transformations; the stored source and step format remain unchanged.
- `server/workspace/`: product, campaign, queue and persistence implementations.
- `extension/src/`: background runner, content bridge, popup, authenticated API client, credential transport and shared browser driver.
- `types/`: domain types re-exported through `types/workspace.ts` for existing imports.

Extension tokens are random, stored by hash in PostgreSQL, tied to the signed-in LaunchHub user and time-limited. Platform passwords are never stored in extension storage or shown in its UI. Launch Llama remains hidden from the active platform catalog while its history stays in the recorder snapshot.
