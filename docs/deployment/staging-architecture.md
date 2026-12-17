# EdgePro Staging Architecture

**Scope:** controlled staging deployment topology for the Next.js trading journal in
`trading-journal/`. This document describes the implemented request paths and trust
boundaries; it does not assert that staging infrastructure has been provisioned.

## 1. Runtime Components

| Component | Implementation | Trust boundary |
| --- | --- | --- |
| Browser UI | Next.js App Router client components, React 19.3.0 | Untrusted input; no server secrets reach it |
| Application server | Next.js 16.4.2 (`trading-journal/`), Node.js 22 (Kysely requires >= 22) | Authenticated, server-side logic only |
| Page session middleware | `trading-journal/src/proxy.ts` (`auth.middleware`) | Protects pages; `/api/*` passes through to per-handler authentication |
| API route handlers | `trading-journal/src/app/api/**/route.ts` | Each handler must call `auth.getSession()` and scope records by `user.id` |
| Neon Postgres | `@neondatabase/serverless`, pooled `DATABASE_URL` at runtime | Private database credentials; server only |
| Neon Auth | `NEON_AUTH_BASE_URL` + `NEON_AUTH_COOKIE_SECRET`; `/api/auth/[...path]` proxy | Session cookie; identity provider |
| OANDA v20 | `trading-journal/src/lib/oanda.ts`, `src/lib/fx/oanda-provider.ts` | Server only; provider token never sent to browser |
| Object storage (optional) | S3-compatible client (`@aws-sdk/client-s3`) using `STORAGE_*` or documented aliases | Server only; note attachments |
| AI providers (optional) | Groq / Gemini / OpenAI SDKs, env keys only | Server only; UI falls back to local planner when unconfigured |
| Operational data | `trade_lifecycle_events`, `trade_idempotency`, `blocked_trade_attempts`, `rule_violations`, `trades` snapshot columns | Database audit trail |

## 2. Request and Data Flow

```text
Browser (HTTPS)
  -> TLS termination / reverse proxy (staging hostname)
  -> Next.js server (trading-journal)
       -> page requests: proxy.ts session middleware (public allowlist, redirect otherwise)
       -> API requests: route handler auth.getSession() + user/account ownership checks
            -> Neon Postgres (pooled DATABASE_URL)
            -> OANDA v20 over HTTPS (server-side, 8s timeout)
            -> S3-compatible storage (note attachments only)
            -> AI providers (Plan Copilot / Sanctuary, server-side only)
       -> response JSON / rendered HTML
```

### Authentication and authorization

- Pages are protected by `proxy.ts`. Public routes are `/`, `/sign-in`, `/sign-up`,
  `/legal`, and `/api/auth`. `/api/*` is not redirected by the middleware; API
  handlers authenticate themselves.
- Server auth is constructed from `NEON_AUTH_BASE_URL` and
  `NEON_AUTH_COOKIE_SECRET` in `trading-journal/src/lib/auth/server.ts`. There is no
  development fallback secret.
- Local HTTP cookie normalization applies only when `NODE_ENV !== "production"` and
  the hostname is `localhost`, `127.0.0.1`, or `[::1]`.
- Account-scoped routes derive `userId` from the session and verify record
  ownership in SQL; request bodies never supply the owning user.

### Financial trade flow (create and close)

1. `POST /api/trades` validates input with strict Zod schemas, resolves the
   instrument metadata in `src/lib/trade-financials.mjs` (forex, stocks, futures,
   crypto), takes the server-side account balance snapshot, resolves any required
   currency conversion on the server (`resolveServerConversionRate`), and computes
   financials with `evaluateTradeFinancials`.
2. Rule evaluation (`src/lib/services/rule-service.ts`) classifies violations.
   Hard blocks emit `BLOCK`; unavailable/unverifiable financial inputs emit
   `UNVERIFIED`; warning-only outcomes emit `WARN`; clean trades emit `ACCEPT`.
   Blocked attempts are recorded in `blocked_trade_attempts` and rule violations.
3. Accepted/warned trades are persisted through `createTrade` with initial risk
   snapshots (`risk_amount`, `risk_percent`, `risk_reward`, `account_balance_at_entry`,
   conversion provenance). Requests require an `Idempotency-Key` so retries replay
   the original response or report an in-progress/conflict outcome without duplicates.
4. `POST /api/trades/[id]/close` runs the same financial engine with total fees,
   computes realized R from the **stored initial risk snapshot**, updates the account
   balance once, writes lifecycle events, and is idempotent per close key.

### External provider boundary

- OANDA is the only market-data/FX source in the app. Configuration:
  `OANDA_ENVIRONMENT` (`practice` or `live`), `OANDA_API_TOKEN`, and
  `OANDA_ACCOUNT_ID` for live pricing. The historical candle endpoint requires the
  token but not the account ID.
- Conversion outcomes are explicit: `VALID`, `INVALID_INPUT`,
  `PROVIDER_UNAVAILABLE`, `MISSING_RATE`, `STALE_RATE`. Provider failures fail
  closed toward `UNVERIFIED` or an explicit error response; they are not silently
  treated as identity conversion.
- Server-side request timeout is 8 seconds. No background jobs or scheduled workers
  exist; all work is request-driven.

## 3. Staging Isolation Boundaries

Staging must use separate, non-production resources:

- a dedicated Neon project/branch for staging (the Phase 4.2 staging project is
  `shy-hill-10104749`, branch `staging`, separate from production project
  `flat-shadow-42631545`);
- a dedicated Neon Auth configuration and cookie secret;
- a dedicated S3 bucket/prefix with its own credentials;
- an OANDA **practice** account/token for staging;
- separate AI provider keys or none (local fallback remains available);
- staging-scoped hostname and TLS certificate.

Never point staging at production `DATABASE_URL`, auth cookies, storage buckets, or
OANDA live credentials. No production data, credentials, or historical trade rows
may be modified by staging preparation or cleanup.

## 4. Security and Operational Hardening Applied in Phase 4

- Removed the unauthenticated `/api/debug-env` diagnostics route.
- Removed runtime reads of `.env.local` (and `dotenv`/`fs`) from the Sanctuary and
  Plan Copilot routes; AI keys come only from `process.env`. Groq calls use a
  15-second timeout and one retry.
- Cleaned `.env.example` of stale `JWT_SECRET` / debug endpoint guidance and any
  real-looking provider key values.
- Removed the stale dummy `JWT_SECRET` from the CI build workflow.
- Extended Amplify's server-env pass-through to include OANDA, AI provider, and
  S3/AWS credential prefixes in addition to the original prefixes.

## 5. Known Architecture Gaps (staging follow-up)

- Phase 4.1 added server-side trade pagination and trade-list indexes
  (`migrations/0017_trade_list_pagination_indexes.sql`); the full-list wording in
  older reports is historical.
- Structured sanitized logs and `x-request-id` propagation are implemented
  (`src/lib/observability-server.ts`). Host-side log retention, drains, and
  request-ID verification remain **NOT VERIFIED** until a deployment exists.
- The migration runner `migrate.mjs` applies only `schema.sql`; numbered migrations
  `0012` through `0017` must be applied explicitly in order, using the direct Node
  commands in `staging-provisioning-guide.md`. The package `db:migrate*` scripts
  force `.env.local` and must not be used for staging.
- GitHub Actions and Amplify/Netlify configurations are prepared but have not been
  exercised against a real staging deployment in this environment.
