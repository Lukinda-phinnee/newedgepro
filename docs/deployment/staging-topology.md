# EdgePro Staging Topology

**Status as of 2026-12-16:** the isolated Neon staging project, branch, Neon Auth
instance, and complete staging schema exist. The staging application host, its
staging URL, the host-side environment configuration, and the Neon Auth trusted
domain are **not yet provisioned**. No traffic has been served from a staging
deployment. See `PHASE_4_2_STAGING_DEPLOYMENT_REPORT.md`.

## 1. Selected Platform

**Primary recommendation: Netlify (separate `edgepro-staging` site).**

The application is a server-rendered Next.js 16.4.2 App Router application with
middleware (`trading-journal/src/proxy.ts`), server route handlers under
`trading-journal/src/app/api/**`, Neon Postgres, Neon Auth, and optional
server-only S3-compatible storage. A platform must therefore run the Next.js
server, not just export static files.

Netlify is the best fit for this repository:

- `netlify.toml` already builds the app from `trading-journal/` with Node 22,
  `npm run build`, and the `@netlify/plugin-nextjs` runtime plugin.
- `@netlify/plugin-nextjs` 5.16.10 is installed and supports current Next.js
  server deployments; the existing configuration requires no application code
  changes.
- It provides HTTPS, server runtime, environment-variable management, deployment
  rollback, and a distinct site boundary for staging.

Alternatives reviewed, not selected:

- **AWS Amplify Hosting:** `amplify.yml` exists and builds Next.js, but it pins
  Node 20 while the repository's `netlify.toml` targets Node 22, and Next.js 16
  compatibility was not validated. No AWS credentials were available.
- **Vercel:** first-class Next.js support, but there is no Vercel configuration
  or account access in this workspace. Choosing it would add a new provider
  without an authorization or deployment benefit.
- **Neon Functions:** useful for branch-local services, but EdgePro is a complete
  Next.js application with middleware, App Router pages, and API routes; it is
  not a drop-in replacement for the application host.

The existing configuration files are evidence of intent, not proof of a
provisioned site. No Netlify site currently exists in this workspace's verified
infrastructure.

## 2. Target Architecture

```text
Browser (HTTPS)
  |
  v
Netlify staging site (HTTPS, TLS managed by Netlify)
  |
  v
Next.js 16.4.2 server runtime (Node 22, trading-journal/)
  |
  +--> Neon Postgres, project shy-hill-10104749, branch staging, database neondb
  |       pooled DATABASE_URL at runtime; unpooled URL only for migrations
  |
  +--> Neon Auth (Better Auth) on the staging branch
  |       NEON_AUTH_BASE_URL + staging-only NEON_AUTH_COOKIE_SECRET
  |
  +--> Optional S3-compatible storage: dedicated staging bucket/prefix
  |       (note attachments only; not provisioned)
  |
  +--> Optional external providers (server-side only)
          OANDA practice (no credentials; NOT VERIFIED)
          AI providers (no staging key; local fallback available)
```

Request paths and trust boundaries are described in `staging-architecture.md`.
The environment-variable contract is in `staging-provisioning-guide.md`.

## 3. Provisioned and Pending Components

| Component | Identity / target | State |
| --- | --- | --- |
| Staging application host | Separate Netlify site `edgepro-staging` | **BLOCKED** — no hosting authorization or site |
| Staging URL | Netlify-assigned HTTPS hostname or approved custom subdomain | **NOT ASSIGNED** |
| Staging database | Neon project `shy-hill-10104749`, branch `staging`, database `neondb`, `aws-us-east-2`, PostgreSQL 18 | **PROVISIONED** |
| Staging auth | Neon Auth on branch `staging`, provider `better_auth`, base URL `https://ep-restless-base-begjophp.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth` | **PROVISIONED** (trusted domain pending host URL) |
| Staging cookie secret | Generated per-staging secret, kept out of Git | **GENERATED** locally; not yet installed in hosting secret store |
| Staging schema | Base schema, feature schemas, numbered migrations 0012–0017 | **PROVISIONED AND VERIFIED** |
| Staging storage | Separate bucket/prefix and staging-only credentials | **NOT PROVISIONED** (optional for current smoke scope) |
| AI provider | No staging key; local fallback | **OPTIONAL / NOT CONFIGURED** |
| OANDA | Practice-only credentials required if configured; none present | **BLOCKED / NOT VERIFIED** |
| Logging | Platform stdout/stderr capture of structured JSON logs | **CONFIGURED IN APP; host logging NOT VERIFIED** |

## 4. Isolation Boundaries

Staging must never be able to write to production data or storage. The following
controls are mandatory for this topology.

### Database

- Staging uses its own Neon project `shy-hill-10104749`, branch `staging`
  (`br-shiny-resonance-besr44te`), database `neondb`. It is not a branch of the
  production project `flat-shadow-42631545`.
- Verified staging database host:
  `ep-restless-base-begjophp.c-9.us-east-2.aws.neon.tech`.
- Verified local/development production database host:
  `ep-nameless-bar-b5o6emn4.c-7.us-east-2.aws.neon.tech`.
- Both databases are named `neondb`; the isolation boundary is the project host,
  not the database name. Every migration and deployment preflight must compare the
  host/endpoint, not just `current_database()`.
- Only `DATABASE_URL` (pooled) is needed by the deployed runtime.
  `DATABASE_URL_UNPOOLED` is used from an operator shell for migrations and is not
  required by the Next.js runtime.
- Never set staging variables to the `ep-nameless-bar-b5o6emn4...` host. Never run
  the package `db:migrate*` scripts for staging: they force
  `--env-file=.env.local`, which belongs to the local/development environment.

### Authentication

- Staging Neon Auth is enabled on the staging branch and uses provider
  `better_auth`.
- `NEON_AUTH_COOKIE_SECRET` is generated specifically for staging and must not be
  copied from development or production. The server has no fallback secret.
- After the staging hostname exists, add it as a Neon Auth trusted domain. Local
  `localhost`/`127.0.0.1` origins are pre-approved only for local testing; they
  do not substitute for the staging HTTPS origin.
- Production uses secure HTTPS cookies (`__Secure-neon-auth.*`). The localhost
  HTTP cookie compatibility branch is disabled when `NODE_ENV=production`.

### Hosting and configuration

- Use a **separate Netlify site** for staging. Do not reuse a production site's
  deploy context or environment variables.
- Store all staging values in the staging site's environment/secret settings.
  Do not commit `.env*` files. Do not share environment variables across sites.
- The staging site's own production deploy context is the staging deployment;
  make sure any branch/preview context allowed for staging also receives staging
  credentials only, never production ones.
- No production build hook, deploy key, or promotion is permitted from this
  topology. Promotion to production is out of scope.

### Storage

- If note attachments are enabled, create a separate staging bucket; the current
  storage client has no application-level key-prefix setting, so a shared bucket
  cannot be safely isolated in code. Use staging-only credentials scoped to that
  bucket. Never reuse production `AWS_*`/`S3_*`/`APP_AWS_*` credentials or the
  production bucket.
- Until a staging bucket is provisioned, leave all storage variables unset and
  keep attachments out of staging acceptance scope.

### External providers

- OANDA: no staging credentials are available. Do not create live credentials or
  fabricate rates. Keep the provider abstraction and fail-closed behavior, and
  keep live OANDA verification marked **NOT VERIFIED**. Deterministic fixtures
  and mocked provider tests are the verification path.
- AI: omit provider keys initially so the local fallback path is used. If AI is
  enabled later, rotate the previously exposed Groq key first and set the new key
  only in the hosting secret store. Rotation has not been performed or verified.

## 5. Deployment Configuration

The repository's `netlify.toml` is the deployment contract:

- base directory: `trading-journal`
- build command: `npm run build`
- publish directory: `.next`
- Node version: `22`
- install flags: `--legacy-peer-deps`
- Next.js runtime plugin: `@netlify/plugin-nextjs`
- secret-scan omit keys: `NEON_BRANCH`, `PORT`, `NEXT_PUBLIC_APP_URL`

The staging site must use its own site ID, its own environment variables, and
the staging branch. The current workspace contains uncommitted application
changes, so the code must be reviewed, committed, and pushed to an approved
branch before a git-connected Netlify site can build the current application.

## 6. Operational Boundaries

- No request path, scheduled job, or background worker writes outside the
  request-scoped application handlers. There is no production data copy step.
- Logging uses structured JSON lines on stdout/stderr with request correlation
  via the `x-request-id` header and sanitization of credentials. No logging
  environment variable is required.
- The application has no dedicated `/api/health` route. Availability checks use
  `/` and `/sign-in`; auth proxy health uses `/api/auth/ok`. See the provisioning
  guide for the full smoke checklist.
- There is no CSV export feature in the current application; that smoke-test
  item is reported as not applicable rather than simulated.

## 7. Change and Recovery Policy

- Application rollback: redeploy the previous known-good staging artifact from
  the staging site's deploy history; do not use `git reset` on the working tree.
- Database recovery: use a Neon staging point-in-time restore or a new branch
  created from the confirmed staging branch, after re-verifying the project ID
  and host. Never restore, truncate, or drop production resources as part of
  staging recovery.
- Migrations are additive and must be fixed forward or restored from a staging
  backup; do not drop audit history (`trade_lifecycle_events`,
  `trade_idempotency`, `blocked_trade_attempts`, `rule_violations`) to force a
  rollback.
- A staging deployment is blocked if preflight finds a production database host,
  production auth URL, production storage credentials, or a missing required
  runtime secret.
