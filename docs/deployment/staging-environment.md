# EdgePro Staging Environment Configuration

This is the configuration contract for a controlled staging deployment. Values in
this document are placeholders only. Never place real credentials in the repository.

## 1. Required Variables

| Variable | Used by | Notes |
| --- | --- | --- |
| `DATABASE_URL` | App runtime (`src/lib/db/index.ts`) | Pooled Neon Postgres connection string; server-side only |
| `DATABASE_URL_UNPOOLED` | Migration scripts | Direct/unpooled connection; `migrate-propfirms.mjs` requires it, other migration scripts prefer it and fall back to `DATABASE_URL` |
| `NEON_AUTH_BASE_URL` | `src/lib/auth/server.ts` | Staging Neon Auth base URL |
| `NEON_AUTH_COOKIE_SECRET` | `src/lib/auth/server.ts` | 32+ character cookie encryption secret; there is no development fallback |

## 2. Optional Variables

| Variable | Used by | Notes |
| --- | --- | --- |
| `OANDA_ENVIRONMENT` | `src/lib/oanda.ts` | `practice` uses the practice API; anything else (including unset) uses live. Set `practice` for staging |
| `OANDA_API_TOKEN` | `src/lib/oanda.ts` | Personal access token; required for every OANDA request, including historical candles |
| `OANDA_ACCOUNT_ID` | `src/lib/oanda.ts` | Required for live pricing/quote endpoints; not required for historical candles |
| `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_ENDPOINT_URL`, `STORAGE_REGION`, `STORAGE_BUCKET` | Note attachments / S3 client | Canonical names. Alias order: `STORAGE_*` then `S3_*` then `APP_AWS_*` then `AWS_*`; endpoint also accepts `AWS_ENDPOINT_URL_S3`; bucket falls back to `S3_BUCKET` or `"assets"` |
| `GROQ_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENAI_API_KEY` | Plan Copilot / Sanctuary | Optional; priority Groq, Gemini, OpenAI, then local fallback. No `.env.local` runtime reads |
| `PORT` | Local run scripts | Default 3001 in `package.json`; hosting platforms set their own port |
| `NODE_ENV` | Next.js / local cookie compatibility | Leave unset on hosting platforms so production mode applies |

Legacy `JWT_SECRET` is not used by active authentication and must not be set for
staging. `NEON_AUTH_JWKS_URL` and `NEXT_PUBLIC_APP_URL` are not read by the active
application after removal of the debug endpoint.

## 3. Environment Separation Rules

- Use a Neon project/branch dedicated to staging. Do not reuse the production
  database or its credentials. The staging branch lives in project
  `shy-hill-10104749`; `.env.local` points to production project
  `flat-shadow-42631545`, so it must never be used for staging.
- Provision a staging Neon Auth configuration and a distinct
  `NEON_AUTH_COOKIE_SECRET`. Do not copy production session secrets.
- Use an OANDA **practice** account for staging. Do not use live trading
  credentials for staging tests.
- Use a separate S3-compatible bucket or key namespace for staging attachments.
- Set staging variables in the hosting platform's environment/secret manager; do
  not create a committed `.env.*` file. `.env.example` contains placeholders only.
  `.env.local` is local and currently points at the production project; do not
  load it for staging. The package `db:migrate*` scripts force
  `--env-file=.env.local` and are unsafe for staging.
- Rotate the AI provider key that was previously present in `.env.example` before
  any staging or production release (see the acceptance report), then configure a
  new key only in the platform secret store.

## 4. Node.js and Build Configuration

- Node.js requirement: use **Node 22** (or 24) for build and runtime. Next.js
  16.4.2 requires `>= 20.9.0`, but the installed Kysely dependency reached through
  Neon Auth requires `>= 22.0.0`. Pin Node 22, matching `netlify.toml`; the
  Amplify and GitHub Actions Node 20 settings must be corrected before use.
- Install with `npm install --legacy-peer-deps` (or `npm ci --legacy-peer-deps`
  with a lockfile) so `postinstall` runs the two local patch scripts.
- Build command: `npm run build` from `trading-journal/`. The Amplify config passes
  these server-side prefixes into `.env.production` during build:
  `NEON_`, `DATABASE_`, `STORAGE_`, `NEXT_PUBLIC_`, `OANDA_`, `GROQ_`, `GEMINI_`,
  `GOOGLE_`, `OPENAI_`, `AWS_`, `S3_`, `APP_AWS_`.
- On Windows sandboxed verification, a CLI flag `--webpack` was needed for the
  isolated build because Turbopack worker spawning was denied; this is an
  environment limitation, not a required production flag. Linux CI/hosting can use
  the default `next build`.

## 5. Database Provisioning and Migration Procedure

Run migrations against the staging database using the unpooled connection. Never
run them against production from this procedure.

1. Create the staging database/branch and confirm the target:
   - verify the host/database name matches the staging resource;
   - confirm `DATABASE_URL_UNPOOLED` points to that staging database.
2. Apply the base schema runner from `trading-journal/` using the direct Node
   invocation, with only the staging environment loaded in the shell:
   ```sh
   cd trading-journal
   node src/lib/db/migrate.mjs
   ```
   `src/lib/db/migrate.mjs` applies only `schema.sql`. It splits statements and runs
   them over the unpooled connection. `schema.sql` already contains the final
   definitions for tables, columns, constraints, indexes, and the trade invalidation
   triggers.
3. Apply the optional feature schema scripts needed by the deployment directly:
   `node src/lib/db/migrate-profile.mjs`,
   `node src/lib/db/migrate-dashboard.mjs`,
   `node src/lib/db/migrate-propfirms.mjs`,
   `node src/lib/db/migrate-notes.mjs`,
   `node src/lib/db/migrate-plans.mjs`,
   `node src/lib/db/migrate-chat.mjs`. `migrate-propfirms.mjs` requires
   `DATABASE_URL_UNPOOLED`.
4. Apply numbered migrations in order (they are not automatic):
   - `migrations/0012_routine_completions.sql`
   - `migrations/0013_trade_financial_specs.sql`
   - `migrations/0014_trade_lifecycle_integrity.sql`
   - `migrations/0015_trade_financial_snapshots.sql`
   - `migrations/0016_financial_integrity_constraints.sql`
   - `migrations/0017_trade_list_pagination_indexes.sql`
   Each file is idempotent where written with `IF NOT EXISTS`/guarded blocks. Run
   with a migration tool or `psql` against the unpooled staging URL and verify
   completion rows/constraints.
5. Verify schema:
   - `trades` columns include `risk_amount`, `risk_percent`, `risk_reward`,
     `realized_r`, `financial_status`, `financial_reason`,
     `account_balance_at_entry`, `is_planned`, `fees`, `contract_size`,
     `quote_to_account_rate`, `return_on_account_percent`,
     `notional_exposure_percent`.
   - tables `blocked_trade_attempts`, `trade_idempotency`,
     `trade_lifecycle_events`, `routine_completions` exist.
   - trigger functions `invalidate_trade_submissions_for_rule_set` and triggers on
     `rules`/`rule_sets` exist.
   - indexes `idx_trades_financial_status` and
     `idx_trades_user_opened_at_id` exist.
6. Verify row counts before/after migration on the staging database only. Never
   alter existing trade rows to force validation.

## 6. Configuration Verification Checklist

Before enabling staging traffic:

- [ ] All four required variables are set and non-empty in the hosting platform.
- [ ] `NEON_AUTH_COOKIE_SECRET` is at least 32 characters and unique to staging.
- [ ] Staging database host is not the production host.
- [ ] `OANDA_ENVIRONMENT=practice` and the OANDA token is a practice token.
- [ ] `schema.sql` migration completed with exit code 0.
- [ ] Migrations `0012`-`0017` applied in order and verified.
- [ ] Build and start succeed with staging environment variables.
- [ ] `/sign-in` loads over HTTPS and an account can be created in staging only.
- [ ] `/api/auth/ok` returns a healthy response (see provider docs for its shape).
- [ ] A malformed service test proves provider failure fails closed.
- [ ] Storage upload works if attachments are in staging scope; otherwise the
      failure path returns a generic server error and does not corrupt DB rows.

## 7. Provider Credentials and Secret Hygiene

- OANDA personal access token and account ID: set only in the staging platform
  environment; `OANDA_ENVIRONMENT=practice` prevents live account use.
- AI provider keys: optional; omit to exercise the local fallback. Use a rotated
  key, never the value formerly present in `.env.example`.
- Storage keys: use a staging-only bucket with least-privilege object permissions.
- Rotate any credential that was ever committed. Removing it from the working tree
  does not invalidate it.
