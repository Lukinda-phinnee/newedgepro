# EdgePro Phase 4.2 — Staging Infrastructure Provisioning & Deployment Report

**Date:** 2026-12-16
**Scope:** establish an isolated EdgePro staging environment and verify the application outside the development workspace.
**Production:** untouched. No production database, storage, authentication, or hosting resource was modified. OANDA live verification was not performed. This report does not declare production readiness.

## 1. Final Verdict

**STAGING BLOCKED BY ENVIRONMENT**

A dedicated staging Neon project, branch, Neon Auth instance, and complete schema
were provisioned and verified. No hosting account/token was available, so no
separate staging application site, staging URL, hosting environment variables,
authenticated deployment, trusted auth domain, or application smoke tests exist.
No deployment was simulated.

## 2. Hosting Platform Selected

**Primary recommendation: Netlify, as a new site dedicated to staging
(`edgepro-staging`), built from the repository's existing `netlify.toml`.**

Rationale:

- The repository already targets Next.js on Netlify with
  `@netlify/plugin-nextjs`, `base = "trading-journal"`,
  `command = "npm run build"`, `publish = ".next"`, and Node 22.
- The application depends on Next.js route handlers, middleware, SSR pages, and
  server-side database/auth access. Netlify's Next.js runtime supports these
  without a rewrite.
- Amplify has an `amplify.yml` but it is Node 20, writes build-time
  `.env.production` values, and has no evidence of server-side Next.js runtime
  support for this application's middleware/API routes. It is not preferred.
- Vercel is technically viable for Next.js but has no existing configuration or
  linked account in this workspace; it would add a new provider relationship.
- Neon Functions could host responses near the database, but it would require
  adapting the Next.js server build and is not an existing deployment path.
- Netlify is therefore the lowest-change target. A new site is mandatory; a
  previously existing or production site must not be reused. No paid
  infrastructure or paid add-on was created or authorized.

## 3. Infrastructure Status

| Component | Status | Evidence / required action |
| --- | --- | --- |
| Isolated Neon staging project | **PASS — created** | Project `shy-hill-10104749`, name `edgepro-staging`, region `aws-us-east-2`, PostgreSQL 18. |
| Isolated staging branch | **PASS — created** | Branch `staging`, id `br-shiny-resonance-besr44te`, ready and default. |
| Isolated Neon staging database | **PASS — created and migrated** | Database `neondb` on staging project only. |
| Neon Auth instance | **PASS — created** | Provider `better_auth`, database `neondb`, base URL `https://ep-restless-base-begjophp.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth`. |
| Staging cookie secret | **PASS — generated** | Fresh staging-only `NEON_AUTH_COOKIE_SECRET` generated and installed only in the temporary operator env file; the file was deleted after use. Not yet installed in a hosting site. |
| High-entropy staging cookie secret | **PASS** | 48 random bytes represented as 96 hex characters; never printed or committed. |
| Separate staging application host | **BLOCKED** | No Netlify CLI, Netlify token/account authorization, Vercel, or AWS access in the workspace. No site created. |
| Staging application URL | **BLOCKED** | No real URL exists. None was invented. |
| Neon Auth trusted domain for staging URL | **BLOCKED** | Requires the real site URL. `neon neon-auth domain add` was not run against a fabricated URL. |
| Hosting environment variables | **BLOCKED** | Values are defined in the provisioning guide; no hosting site exists to install them. |
| Staging storage bucket/namespace | **BLOCKED / NOT PROVISIONED** | Application storage is optional for note attachments; no dedicated staging bucket or staging-only storage credential exists. |
| Repository staging branch / commit | **BLOCKED** | Current working tree contains uncommitted Phase 4.1 application changes on `main`; no reviewed commit or push to an approved staging branch was made. |
| Paid infrastructure | **PASS — none created** | No paid hosting, storage, or upgrades were purchased. |

## 4. Database Isolation Evidence

Verified staging identity:

- Staging Neon project: `shy-hill-10104749` (`edgepro-staging`).
- Staging branch: `staging` (`br-shiny-resonance-besr44te`).
- Staging database host observed from the operator environment:
  `ep-restless-base-begjophp.c-9.us-east-2.aws.neon.tech`.
- Local/development source `.env.local` referenced a different Neon project,
  `flat-shadow-42631545`, and host
  `ep-nameless-bar-b5o6emn4.c-7.us-east-2.aws.neon.tech`. It was treated as
  production-like and was **not** used for staging migrations or tests.
- The staging connection URLs were never printed. Values were loaded from an
  untracked `.tmp-staging/staging.env`, which was removed after verification.
- The staging database contains no genuine user data. After migration:
  `public.users = 0`, `public.trading_accounts = 0`, `public.trades = 0`,
  `public.rule_sets = 0`, and `neon_auth."user" = 0`.
- `public.app_information.environment` was changed from its seed value
  `production` to `staging` on the staging project only. Result:
  `environment = staging`, `UPDATE 1`.
- The staging application was not connected to any database yet because no
  staging host exists. The isolation claim is therefore limited to the
  provisioned Neon resources and the operator verification; live
  production/staging separation in a deployed host remains **NOT VERIFIED**.
- No staging/permanent production host has been verified as absent of
  production credentials; that check must be performed on the real host once it
  exists.

**Database isolation status: PASS for provisioned resources; BLOCKED for
host-level verification (no staged host).**

## 5. Migration Execution Evidence

All migrations were applied against the isolated staging database only.

Executed from `trading-journal/` using the staging environment in process (not
`npm run db:migrate*`, which force `.env.local`):

1. `src/lib/db/migrate.mjs` — base `schema.sql`.
2. `src/lib/db/migrate-profile.mjs`.
3. `src/lib/db/migrate-dashboard.mjs`.
4. `src/lib/db/migrate-propfirms.mjs` — requires `DATABASE_URL_UNPOOLED`.
5. `src/lib/db/migrate-notes.mjs`.
6. `src/lib/db/migrate-plans.mjs`.
7. `src/lib/db/migrate-chat.mjs`.
8. In order:
   - `migrations/0012_routine_completions.sql`
   - `migrations/0013_trade_financial_specs.sql`
   - `migrations/0014_trade_lifecycle_integrity.sql`
   - `migrations/0015_trade_financial_snapshots.sql`
   - `migrations/0016_financial_integrity_constraints.sql`
   - `migrations/0017_trade_list_pagination_indexes.sql`

Every script exited `0`. The complete sequence was run **twice** to verify that
the intended idempotent re-run is safe; the second pass also exited `0` for all
scripts, with expected `already exists` notices. Migrations were not applied to
production and no experimental migration was added.

Post-migration verification on staging:

- `27` tables in schema `public`.
- `8` required key tables present: `routine_completions`,
  `blocked_trade_attempts`, `trade_idempotency`, `trade_lifecycle_events`,
  `trades`, `trading_accounts`, `rule_violations`, `legal_documents`.
- `18` required columns present on `public.trades`, covering risk, realized R,
  financial status/reason, balance snapshot, planned flag, fees, contract size,
  quote-to-account rate, calculation version/inputs, account currency,
  conversion source/timestamp, return on account, and notional exposure.
- `12` trade `CHECK` constraints present, including
  `trades_financial_status_check`, `trades_account_balance_snapshot_check`,
  `trades_fees_nonnegative_check`, and `trades_contract_size_positive_check`.
- Required indexes present: `idx_trades_user_opened_at_id` and
  `idx_trades_financial_status`.
- Invalidation function `invalidate_trade_submissions_for_rule_set` present.
- Invalidation triggers present: `rule_sets_invalidate_trade_submissions` and
  `rules_invalidate_trade_submissions`.
- `rule_violations_blocked_attempt_fk` foreign key present.
- Seed metadata: `public.legal_documents = 4`; no user/account/trade rows.
- Application startup-style dependency checks, using the staging env:
  pooled `@neondatabase/serverless` query returned
  `POOLED_RUNTIME_CHECK_OK db=neondb users=0 trades=0 app_environment=staging`;
  direct requests to `${NEON_AUTH_BASE_URL}/ok` and
  `${NEON_AUTH_BASE_URL}/get-session` both returned HTTP `200`.
- The application's actual deployed startup check was **NOT RUN** (no host).

**Migration status: PASS.** **Fresh-database compatibility: PASS for schema and
runtime database/auth dependency checks; full application startup on a deployed
host NOT RUN.**

## 6. Environment Configuration

Full classification and checklist: `docs/deployment/staging-provisioning-guide.md`,
section 2. Key results:

- **Required at runtime:** `DATABASE_URL` (staging pooled URL),
  `NEON_AUTH_BASE_URL` (staging auth URL), `NEON_AUTH_COOKIE_SECRET` (fresh
  staging secret, no development fallback).
- **Required for migration/ops:** `DATABASE_URL_UNPOOLED` (staging direct URL);
  not needed by the Next.js web runtime.
- **Application URL:** `NEXT_PUBLIC_APP_URL` is optional/legacy and not read by
  current code. The real staging URL must be created and recorded; it is
  currently unassigned.
- **OANDA:** provider variables are external configuration and unavailable.
  `OANDA_ENVIRONMENT` must be `practice` if ever set. No credentials were
  fabricated; live verification is **NOT VERIFIED**; mocked provider tests pass.
- **Groq / other AI providers:** `GROQ_API_KEY` rotation is outstanding and not
  performed. The previously exposed key must not be reused. Local fallback is
  the only verified no-key path; a staging AI call is NOT RUN.
- **Storage:** canonical `STORAGE_*` variables (aliases `S3_*`,
  `APP_AWS_*`, `AWS_*`) remain unset; no staging bucket exists.
- **Logging:** no logging environment variable is required. Structured
  sanitized JSON logs and `x-request-id` propagation are covered by passing unit
  tests; live hosting log capture is NOT RUN.
- **Development-only/forbidden:** `PORT` is supplied by the platform;
  `NODE_ENV` is platform-managed and must not be set manually; legacy
  `JWT_SECRET` is not used and must not be set.
- **Build configuration in `netlify.toml`:** Node `22`, `NPM_FLAGS =
  --legacy-peer-deps`, `SECRETS_SCAN_OMIT_KEYS =
  NEON_BRANCH,PORT,NEXT_PUBLIC_APP_URL`.
- `netlify.toml` also defines `base = "trading-journal"`, build command
  `npm run build`, publish `.next`, and `@netlify/plugin-nextjs`.
- No secret values are recorded in this report or the new guides. The temporary
  operator env file `.tmp-staging/staging.env` was deleted.

**Hosting environment configuration: BLOCKED** (no hosting site or authorization).

## 7. Deployment Result

- **Staging deployment URL:** none. **NOT DEPLOYED.**
- **Hosting site created:** no. **BLOCKED.**
- **Staging build:** **NOT RUN** against a staging host. Existing Phase 4.1
  evidence includes an isolated production build; that is not a staging
  deployment. A Phase 4.2 attempt to make an isolated staging-config copy for a
  build hit the workspace sandbox ACL (`Access is denied`; robocopy exit 16) and
  no build ran. The failed attempt was not an application build failure and was
  not represented as success. The temporary build directory was removed.
- **Repository state for a host build:** working tree has uncommitted Phase 4.1
  changes; origin is `https://github.com/Lukinda-phinnee/newedgepro.git`, branch
  `main`, last commit `8146ac9`. No commit/push was made as part of Phase 4.2.
- **Health endpoint:** the current application has no dedicated `/api/health`
  route; availability must be checked through `/`, `/sign-in`, and authenticated
  APIs. The Neon auth service endpoints `/ok` and `/get-session` returned `200`
  as dependency checks, not as a deployment health check.
- **Server-side logs from staging:** **NOT RUN** (no deployment).

**Deployment status: BLOCKED.**

## 8. Test and Validation Results

### 8.1 Automated tests (application, pre-existing workspace)

`npm test` could not run under the Windows sandbox because Node's test runner
spawned a child process and hit `Error: spawn EPERM`. Each of the 15 test files
was then run directly with `node test/<file>.test.mjs`; all passed:

**137 passed, 0 failed.** Coverage includes AI provider bounds, deployment
configuration, financial audit, multi-asset/FX/futures financials, governance
policy, trade financials/lifecycle/idempotency/pagination, OANDA provider
contract, observability (request IDs and sanitized logs), and SQL splitting.
These are unit/integration tests, not post-deployment smoke tests.

### 8.2 Authentication results

- **Neon Auth service reachability: PASS** — `/ok` and `/get-session` returned
  HTTP `200` from the operator environment.
- **Application login/logout/session persistence on staging: NOT RUN** — no
  deployed application.
- **Application auth callbacks / trusted domain: BLOCKED** — no staging URL.
- **Secure-cookie behavior in a production-mode host: BLOCKED** — code supports
  secure `__Secure-neon-auth.*` cookies in production and normalizes only
  localhost development cookies, but this has not been observed on a deployed
  HTTPS host.
- **Session isolation/authorization in a deployed host: NOT RUN** (unit tests
  cover policy pieces; live checks remain outstanding).

### 8.3 Browser smoke tests

**All NOT RUN — BLOCKED by absence of a staging URL.** No browser session was
possible. Required cases remain the 15 items in the Phase 4.2 brief:

1. Application availability — NOT RUN.
2. Login and logout — NOT RUN.
3. Session persistence — NOT RUN.
4. Protected page access — NOT RUN.
5. Database connectivity through the app — NOT RUN (operator dependency check
   passed separately).
6. Account retrieval — NOT RUN.
7. Trade journal retrieval — NOT RUN.
8. Trade creation — NOT RUN.
9. Trade closure — NOT RUN.
10. Governance BLOCK enforcement — NOT RUN.
11. Deposit and withdrawal — NOT RUN.
12. Pagination — NOT RUN.
13. CSV export — **NOT IMPLEMENTED / NOT RUN**; no CSV export route or
    implementation exists in the current application.
14. AI provider timeout behavior on staging — NOT RUN (unit tests cover bounded
    provider behavior and fallback).
15. FX provider failure handling on staging — NOT RUN (no OANDA credentials;
    unit/contract tests cover explicit failure behavior).

### 8.4 API smoke tests

**All NOT RUN — BLOCKED by absence of a staging URL.** No synthetic staging
data was created through the deployed app because no app exists to accept it.
The staging database currently contains no users, accounts, or trades.

### 8.5 Database persistence results

- Schema, constraints, indexes, triggers, function, and absence of genuine user
  data: **PASS** on the isolated staging database.
- Application-created synthetic account/trade/lifecycle rows verified in
  staging: **NOT RUN** (no deployment).
- Migration repeatability: **PASS** (full sequence executed twice).
- Post-test cleanup or lingering synthetic data: not applicable; no smoke data
  was created.

## 9. Security Results

| Check | Status | Evidence |
| --- | --- | --- |
| No production database connection | **PASS for provisioned staging resources** | Migrations and operator checks used only project `shy-hill-10104749` / branch `staging`; production project `flat-shadow-42631545` was not used. Deployed-host connection remains **BLOCKED**. |
| No exposed environment secrets | **PASS in this task's artifacts** | No secret values were printed or written to the new docs; `.env*` is ignored by `trading-journal/.gitignore`; the temporary staging env file was deleted. Host secret settings remain unverified (no host). |
| No development-secret fallback | **PASS by code inspection** | Neon Auth requires `NEON_AUTH_COOKIE_SECRET`; legacy `JWT_SECRET` is not used. Live staging behavior **BLOCKED**. |
| Authentication and authorization | **PARTIAL / NOT VERIFIED on staging** | Auth service dependency endpoints 200; unit tests pass; live login/session and user-scoped access checks NOT RUN. |
| Secure cookies | **CODE PRESENT / LIVE NOT VERIFIED** | Production-mode `__Secure-neon-auth.*` logic reviewed; no deployed HTTPS host to observe. |
| Sanitized logs | **PASS in tests / NOT VERIFIED live** | Observability tests pass for request IDs and secret-free sanitized logs; no staging log stream exists. |
| Request ID propagation | **PASS in tests / NOT VERIFIED live** | Unit/observability tests pass; live HTTP response/header-to-log correlation NOT RUN. |
| Backup and rollback instructions | **PASS — documented, not executed** | Instructions added to `staging-provisioning-guide.md` section 7. No destructive rollback tests were run; production data untouched. |

## 10. Known Limitations

- No hosting provider credential, account authorization, or deploy target exists
  in this workspace; this is the primary blocking condition.
- No staging URL, host-level environment variables, Neon Auth trusted domain,
  or staging storage exist.
- Application changes from Phase 4.1 are uncommitted in the working tree and
  have not been pushed to an approved staging branch, so a Git-connected host
  would not yet build them.
- The staging environment is not proven end-to-end; only Neon schema,
  migration, database driver, and auth service dependency checks were executed.
- A staging-config isolated production build was not completed; the copy
  attempt failed at the sandbox filesystem boundary. The earlier Phase 4.1
  isolated production build remains separate evidence.
- OANDA credentials are unavailable. No live OANDA verification was performed,
  and provider verification remains **NOT VERIFIED**. Existing mocked/fixture
  behavior was not altered.
- Groq key rotation was not performed. No replacement key was created or
  installed. The application reads provider keys from its runtime environment
  once configured, but this cannot be verified against a staging host yet.
- CSV export does not exist in the current application and cannot be tested.
- There is no dedicated `/api/health` route; availability must use application
  pages and API routes.
- Payment/plan storage and optional note-attachment storage remain dependent on
  separate infrastructure to be configured only in staging.
- The application label in staging metadata is `staging`; this is metadata only
  and is not a deployment guarantee.

## 11. Manual Actions Still Required

1. **Authorize hosting access.** Provide an approved Netlify account/token with
   permission to create a site, set environment variables, and deploy, or
   explicitly select another platform. Do not reuse the production site.
2. **Commit and push validated application changes** to a reviewed staging
   branch, excluding `.env*`, `.tmp-staging/`, `.tmp-e2e/`, and other local
   artifacts.
3. **Create the separate Netlify staging site** named `edgepro-staging` from the
   repository's `netlify.toml`; verify the build log (Node 22, Next.js plugin,
   patch scripts).
4. **Configure staging-only runtime secrets** in the staging site:
   `DATABASE_URL`, `NEON_AUTH_BASE_URL`, and a fresh
   `NEON_AUTH_COOKIE_SECRET`. Do not add `DATABASE_URL_UNPOOLED` to the web
   runtime. Keep optional provider/storage variables staging-only and unset if
   not provisioned. Ensure no production credential is attached.
5. **Record the actual HTTPS staging URL** and add it as a Neon Auth trusted
   domain for project `shy-hill-10104749`, branch `staging`
   (`neon neon-auth domain add <url> --project-id shy-hill-10104749 --branch
   staging`).
6. **Provision a dedicated staging storage bucket/prefix and credentials** only
   if attachments are in scope; never use production storage keys.
7. **Rotate the exposed Groq key** in the provider console (human action;
   requires authorized provider access). Install the replacement only in the
   staging host secret store, then verify a bounded AI call. Until then, leave
   the key unset/local fallback only; do not claim rotation.
8. **Run the smoke suite** from `staging-provisioning-guide.md` section 6
   against the real staging URL with synthetic data, verify rows in the staging
   database, verify secure cookies, request-ID header/log correlation, and
   sanitized logs. Record real PASS/FAIL results and update this report.
9. **OANDA:** leave live verification **NOT VERIFIED** unless authorized practice
   credentials become available through the approved process; do not fabricate
   rates.
10. Update the final report verdict only after real provisioning, deployment,
    and smoke evidence exists. Until then the verdict remains
    **STAGING BLOCKED BY ENVIRONMENT**.

STAGING BLOCKED BY ENVIRONMENT
