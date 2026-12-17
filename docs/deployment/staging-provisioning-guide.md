# EdgePro Staging Provisioning Guide

**Purpose:** exact, repeatable procedure for the isolated staging environment
described in `staging-topology.md`. It records what has already been executed and
what still requires human authorization. Never place real credential values in
this document, in Git, or in logs.

**Current state (2026-12-16):** the Neon project, branch, Neon Auth instance, and
complete schema are provisioned and verified. The Netlify site, staging URL,
hosting environment variables, and Neon Auth trusted domain are **not yet
provisioned**. No application smoke test has run against a deployed staging URL.

## 1. Prerequisites and Stop Conditions

Before any command that mutates infrastructure:

- [ ] The target is the staging Neon project `shy-hill-10104749`, branch
      `staging` (`br-shiny-resonance-besr44te`), not production project
      `flat-shadow-42631545`.
- [ ] The target database host is
      `ep-restless-base-begjophp.c-9.us-east-2.aws.neon.tech` (staging), never
      `ep-nameless-bar-b5o6emn4.c-7.us-east-2.aws.neon.tech`
      (local/development production).
- [ ] A Netlify account or token with permission to create a site, change
      environment variables, and deploy exists **and has been authorized** for
      this task. No such authorization was present during Phase 4.2.
- [ ] The validated application changes are reviewed, committed, and pushed to
      an approved staging branch. The current workspace has uncommitted Phase
      4.1 changes, so a git-connected Netlify build would not include them yet.
- [ ] No paid add-on, paid storage, or upgraded plan is enabled without explicit
      authorization.
- [ ] OANDA credentials are not requested, invented, or set to live. OANDA work
      remains fixture/mock-based and **NOT VERIFIED**.

Stop immediately if any preflight finds a production database, production auth
URL, production storage credential, or a missing required secret.

## 2. Environment Variable Classification and Checklist

Use the staging site's secret manager for all real values. `NEON_AUTH_COOKIE_SECRET`
must be a fresh staging secret of at least 32 characters; there is no
development fallback in the application.

| Variable | Classification | Staging requirement / status |
| --- | --- | --- |
| `DATABASE_URL` | **Required at runtime** | Staging pooled Neon URL. Not set in a host yet (**BLOCKED** — no site). Never point at the production host. |
| `DATABASE_URL_UNPOOLED` | **Required for migration/ops only (not application runtime)** | Staging direct URL for migration scripts. Not read by the Next.js runtime; do not add to the web runtime unless an approved migration job needs it. |
| `NEON_AUTH_BASE_URL` | **Required at runtime** | Staging value: `https://ep-restless-base-begjophp.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth`. Not set in a host yet (**BLOCKED**). |
| `NEON_AUTH_COOKIE_SECRET` | **Required at runtime** | Fresh staging secret generated during Phase 4.2; must be installed in the staging host. Not yet in a host (**BLOCKED**). Never reuse a development/production value. |
| `NEON_BRANCH`, `NEON_BRANCH_ID`, `NEON_AUTH_JWKS_URL` | **Optional** | Metadata emitted by the Neon CLI. The active application does not require the JWKS URL; `NEON_BRANCH` is already listed in Netlify's secret-scan omit keys. Do not treat these as runtime credentials. |
| `NEXT_PUBLIC_APP_URL` | **Optional (legacy; not read by current code)** | The staging URL must be configured in Netlify and as a Neon Auth trusted domain. Setting this variable does not change the application URL or auth trusted origin. |
| `OANDA_ENVIRONMENT` | **External provider configuration** | Omit for staging until practice credentials exist. If ever configured, must be `practice`. |
| `OANDA_API_TOKEN` | **External provider configuration** | Not available; do not invent. Live OANDA verification remains **NOT VERIFIED**. |
| `OANDA_ACCOUNT_ID` | **External provider configuration** | Practice account only; not available. Never use a live account. |
| `GROQ_API_KEY` | **External provider configuration** | Do not set the previously exposed value. Rotation is outstanding; omit for initial staging (local fallback). |
| `GEMINI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENAI_API_KEY` | **External provider configuration** | Optional; omit unless an authorized replacement key is supplied. Provider priority is Groq → Gemini → OpenAI → local fallback. |
| `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_ENDPOINT_URL`, `STORAGE_REGION`, `STORAGE_BUCKET` | **External provider configuration** | Canonical names for optional note-attachment storage. Use only a dedicated staging bucket and staging-only credentials; not provisioned. The client has no key-prefix setting. Aliases (`S3_*`, `APP_AWS_*`, `AWS_*`, endpoint fallback `AWS_ENDPOINT_URL_S3`) must not point at production. |
| `PORT` | **Development-only** | Local scripts default to 3001. The hosting platform supplies the runtime port; do not set it in Netlify. |
| `NODE_ENV` | **Platform-managed runtime configuration** | Do not set manually. Netlify supplies production mode for the deployed build/start; the localhost auth cookie compatibility path is disabled in production. |
| `JWT_SECRET` | **Development-only / legacy; forbidden** | Not used by active authentication; do not set in staging. |
| `NEXT_TELEMETRY_DISABLED` | **Optional — build time only** | Set to `1` in CI/build if desired; not an application runtime requirement. |
| `NPM_FLAGS`, `NODE_VERSION`, `SECRETS_SCAN_OMIT_KEYS` | **Build configuration (not secrets)** | Already set in `netlify.toml`: `--legacy-peer-deps`, `22`, and `NEON_BRANCH,PORT,NEXT_PUBLIC_APP_URL`. |

### Build-time vs runtime summary

- **Required at build time:** no application secret is required by the Next.js
  build. The host must use Node 22 and the `--legacy-peer-deps` install flag.
  `NEXT_TELEMETRY_DISABLED=1` is optional build-time configuration. Do not expose
  runtime database/auth/storage/AI credentials to build-time code unless a
  future verified build step actually needs them.
- **Required at runtime:** `DATABASE_URL` (pooled staging),
  `NEON_AUTH_BASE_URL`, and `NEON_AUTH_COOKIE_SECRET`. The platform supplies
  `NODE_ENV=production` and the listening port.
- **Migration/ops only:** `DATABASE_URL_UNPOOLED` (staging direct URL), used only
  by the explicit migration commands; not installed in the web runtime.
- **External provider configuration:** OANDA, AI, and optional storage
  variables listed above. These remain unset or blocked; no production key is
  copied.
- **Logging configuration:** there is no `LOG_LEVEL`, `LOG_FORMAT`, or
  `LOGGING_*` environment variable in the current application. Structured,
  sanitized request logs and `x-request-id` propagation are always-on code
  behavior. Host log retention/drain configuration belongs to the platform and
  is not yet verified.

**Logging:** no logging environment variable is required. The application emits
structured JSON to stdout/stderr with `x-request-id` correlation, sanitized
messages, and no request bodies/cookies/credentials. Configure log retention or a
drain at the hosting platform only if required by operations; that host setting
is not yet verified.

**Application URL:** no verified staging URL exists. The URL is assigned by
Netlify when the site is created (or by an approved custom subdomain), then
recorded here and added to Neon Auth as a trusted domain. Do not invent or
document an unverified URL as live.

**Checklist before enabling staging traffic:**

- [ ] Required runtime variables (`DATABASE_URL`, `NEON_AUTH_BASE_URL`,
      `NEON_AUTH_COOKIE_SECRET`) are present and non-empty in the staging site's
      secret manager.
- [ ] Variable **names** were reviewed without printing values; no production
      database/auth/storage credential is present.
- [ ] `NODE_ENV`, `PORT`, and `JWT_SECRET` are not manually set.
- [ ] OANDA variables are either absent or practice-only; live verification is
      still marked NOT VERIFIED.
- [ ] No un-rotated AI key is configured.
- [ ] Storage variables are absent or point to a staging-only bucket/prefix.
- [ ] The Neon Auth trusted domain includes the actual HTTPS staging URL.
- [ ] Logging capture and request-ID propagation are verified in the hosting
      dashboard.
- [ ] No development `.env*` file is present in the deployed repository tree.

## 3. Neon Staging Resources (Provisioned)

Verify the existing resources before migration or deployment:

```sh
neon projects list
neon branches list --project-id shy-hill-10104749
neon neon-auth status --project-id shy-hill-10104749 --branch staging
```

Expected:

- Project: `shy-hill-10104749` (`edgepro-staging`), region `aws-us-east-2`,
  PostgreSQL 18.
- Branch: `staging` (`br-shiny-resonance-besr44te`), ready and default.
- Neon Auth: provider `better_auth`, database `neondb`, base URL
  `https://ep-restless-base-begjophp.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth`.

Create an **untracked** operator environment file outside `trading-journal/`,
for example `.tmp-staging/staging.env`, and make sure it is ignored by Git:

```sh
mkdir -p .tmp-staging
neon env pull --project-id shy-hill-10104749 --branch staging \
  --file .tmp-staging/staging.env
```

Add a fresh staging cookie secret without printing it. For example, with Node:

```sh
node -e "const fs=require('fs');const c=require('crypto').randomBytes(48).toString('hex');fs.appendFileSync('.tmp-staging/staging.env','NEON_AUTH_COOKIE_SECRET='+c+'\\n')"
```

Use a password manager or another approved secret generator if preferred. Do not
commit this file. Do not copy `.env.local`; it belongs to the local/development
environment and contains different (production-environment) resources.

Load the file into the operator shell for migration commands:

```sh
set -a
. ./.tmp-staging/staging.env
set +a
```

Verify the target host without printing the connection URL:

```sh
node -e "console.log(new URL(process.env.DATABASE_URL_UNPOOLED).hostname)"
```

The output must be `ep-restless-base-begjophp.c-9.us-east-2.aws.neon.tech`.
For PowerShell, load the `KEY=VALUE` lines into `$env:` variables and stop on any
error; never echo the values.

## 4. Database Migration Procedure (Executed and Verified)

Run from `trading-journal/` with only the staging environment loaded. **Do not**
run `npm run db:migrate*`: those scripts force `--env-file=.env.local`. Invoke the
Node runners directly so they read `DATABASE_URL_UNPOOLED` from the current
process.

```sh
cd trading-journal
for s in migrate.mjs migrate-profile.mjs migrate-dashboard.mjs \
         migrate-propfirms.mjs migrate-notes.mjs migrate-plans.mjs migrate-chat.mjs; do
  node "src/lib/db/$s" || exit 1
done

for f in \
  migrations/0012_routine_completions.sql \
  migrations/0013_trade_financial_specs.sql \
  migrations/0014_trade_lifecycle_integrity.sql \
  migrations/0015_trade_financial_snapshots.sql \
  migrations/0016_financial_integrity_constraints.sql \
  migrations/0017_trade_list_pagination_indexes.sql; do
  psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -q -f "$f" || exit 1
done
```

The order is intentional: base schema → feature schemas → numbered migrations
0012 through 0017. `migrate-propfirms.mjs` requires `DATABASE_URL_UNPOOLED`.
`schema.sql` is the base definition; the numbered migrations are not automatic.

After a fresh migration, set the staging-only application label. The seed data
initially labels the row `production`; this update changes only the staging
deployment's About metadata:

```sql
update public.app_information
set environment = 'staging', updated_at = now()
where id = 1;
```

### Verification SQL

Run read-only checks against the staging URL and confirm the current baseline:

```sql
-- 27 public tables; 8 key tables; 18 required trade columns
select count(*) from information_schema.tables where table_schema = 'public';
select count(*) from information_schema.tables
where table_schema = 'public' and table_name in
  ('routine_completions','blocked_trade_attempts','trade_idempotency',
   'trade_lifecycle_events','trades','trading_accounts','rule_violations',
   'legal_documents');
select count(*) from information_schema.columns
where table_schema = 'public' and table_name = 'trades' and column_name in
  ('risk_amount','risk_percent','risk_reward','realized_r','financial_status',
   'financial_reason','account_balance_at_entry','is_planned','fees',
   'contract_size','quote_to_account_rate','calculation_version',
   'account_currency','calculation_inputs','conversion_source',
   'conversion_timestamp','return_on_account_percent',
   'notional_exposure_percent');

-- indexes, function, and triggers must exist
select indexname from pg_indexes
where schemaname = 'public'
  and indexname in ('idx_trades_user_opened_at_id','idx_trades_financial_status');
select count(*) from pg_proc
where proname = 'invalidate_trade_submissions_for_rule_set';
select tgname from pg_trigger
where tgrelid in ('rules'::regclass, 'rule_sets'::regclass) and not tgisinternal;

-- no genuine user data
select count(*) from public.users;
select count(*) from public.trading_accounts;
select count(*) from public.trades;
select count(*) from neon_auth."user";

-- expected metadata rows
select count(*) from public.legal_documents;       -- 4
select environment from public.app_information where id = 1; -- staging
```

Baseline observed on 2026-12-16: 27 public tables; 8 key tables; 18 trade
columns; 12 trade check constraints including `trades_financial_status_check`,
`trades_account_balance_snapshot_check`, `trades_fees_nonnegative_check`, and
`trades_contract_size_positive_check`; both pagination/financial-status indexes;
the invalidation function; triggers
`rule_sets_invalidate_trade_submissions` and
`rules_invalidate_trade_submissions`; `rule_violations_blocked_attempt_fk`;
`users=0`, `trading_accounts=0`, `trades=0`, `rule_sets=0`, auth user `=0`,
`legal_documents=4`, and `app_information.environment=staging`.

The migration sequence was executed twice. The second pass completed with exit
code 0 for every script; `already exists` notices are expected on an idempotent
re-run. A non-zero exit or missing verification object is a failure: stop and do
not deploy.

### Runtime dependency checks

From a shell with staging environment loaded, verify the application's pooled
database driver and the auth endpoint:

```sh
node --input-type=module -e "import { neon } from '@neondatabase/serverless'; const sql=neon(process.env.DATABASE_URL); const [r]=await sql\`select current_database() db\`; console.log(r.db);"
curl -fsS "$NEON_AUTH_BASE_URL/ok" >/dev/null
curl -fsS "$NEON_AUTH_BASE_URL/get-session" >/dev/null
```

Observed on 2026-12-16: pooled runtime query returned `neondb` with zero users
and trades; both auth endpoints returned HTTP 200. This proves dependency
connectivity only, not that a deployed staging application passed browser tests.

## 5. Netlify Site Provisioning (Manual, Requires Authorization)

No Netlify CLI or token is present in this workspace. Once authorized:

1. **Create the staging branch in Git.** Review the working tree, commit the
   validated application changes and deployment documentation, and push an
   approved staging branch to `origin`. Exclude `.env*`, `.tmp-staging/`,
   `.tmp-e2e/`, and other local artifacts. Confirm the branch contains Phase 4.1
   changes before connecting it.
2. **Create a new Netlify site** (suggested name `edgepro-staging`, separate from
   any production site) connected to `Lukinda-phinnee/newedgepro` on that
   approved branch. Do not reuse a production site or its deploy key/secrets.
   `netlify.toml` supplies base `trading-journal`, command `npm run build`,
   publish `.next`, Node 22, and `@netlify/plugin-nextjs`.
3. **Configure site environment variables** in the staging site's secret
   settings. Add the three required runtime variables as runtime secrets
   (`DATABASE_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`). Do not add
   `DATABASE_URL_UNPOOLED` to the web runtime. Add optional variables only under
   the rules in section 2. Keep the staging site's preview/branch contexts on the
   same staging-only values; never attach production credentials to an untrusted
   branch.
4. **Deploy and check the build log.** Confirm Node 22, `postinstall` patch
   scripts, `@netlify/plugin-nextjs`, and `next build` all complete. Do not
   proceed if the build fails.
5. **Record the assigned staging URL.** Use the actual Netlify HTTPS hostname or
   the approved custom staging subdomain; do not document a guessed URL.
6. **Register the Neon Auth trusted domain** after the URL is known:

   ```sh
   neon neon-auth domain add "$STAGING_URL" \
     --project-id shy-hill-10104749 --branch staging
   neon neon-auth domain list --project-id shy-hill-10104749 --branch staging
   ```

   OAuth callback URLs, if an external identity provider is later enabled, are
   `{NEON_AUTH_BASE_URL}/callback/{provider}`; no external OAuth provider is
   configured in this scope. The built-in auth flow still requires the trusted
   domain and a secure HTTPS origin.
7. **Storage (optional, only if attachments are in scope).** Provision a
   dedicated private staging bucket with staging-only credentials, then set the
   canonical `STORAGE_*` variables in the staging site. Do not reuse production
   keys or a production bucket. If not provisioned, leave storage unset and mark
   attachment checks NOT RUN.

No paid infrastructure may be created as part of these steps without explicit
authorization.

### Missing-authorization stop point

If Netlify access is not granted, stop after confirming the Neon resources. Do
not simulate a deployment, create a fake URL, or claim environment variables were
installed. Record the precise missing action: **authorize a Netlify account/site,
commit and push the validated application to the approved staging branch, create
the separate staging site, configure the staging environment variables, deploy,
and add the resulting URL as a Neon Auth trusted domain.**

## 6. Post-Deployment Smoke Checklist

Run only against the real staging URL with synthetic staging data. Every item is
**NOT RUN** as of 2026-12-16 because no staging host exists.

| # | Check | Expected / evidence |
| --- | --- | --- |
| 1 | Application availability | `/` and `/sign-in` load over HTTPS; no 5xx. |
| 2 | Login and logout | Staging account can sign up/sign in and sign out; no production account. |
| 3 | Session persistence | Session survives navigation/refresh; signed-out request redirects from a protected page to `/sign-in`. |
| 4 | Protected page access | Unauthenticated page requests redirect; APIs return 401; user-scoped access cannot read another user's data. |
| 5 | Database connectivity | Authenticated API read/write reaches only staging DB; host verified as staging. |
| 6 | Account retrieval | Staging trading account is listed for the staging user only. |
| 7 | Trade journal retrieval | `GET /api/trades` returns pagination metadata and rows for the staging user. |
| 8 | Trade creation | Valid trade persists with snapshot fields and a 201/expected verdict; replaying the same `Idempotency-Key` returns the same trade. |
| 9 | Trade closure | Close succeeds once, realized R uses the stored initial risk snapshot, and account balance moves once; close idempotency replay is safe. |
| 10 | Governance BLOCK enforcement | A hard-block setup returns a block/conflict, records `blocked_trade_attempts` and `rule_violations`, and creates no trade. |
| 11 | Deposit and withdrawal | Balance changes persist once and no duplicate ledger/balance effect occurs. |
| 12 | Pagination | Page/limit parameters, ordering, cursor/next behavior, and total metadata are correct against real rows. |
| 13 | CSV export | **NOT APPLICABLE / NOT RUN:** no CSV export route or implementation exists in the current app; do not simulate one. |
| 14 | AI provider timeout behavior | With no key, local fallback is used; with a test key/bad provider, the bounded timeout and one-retry behavior are verified without exposing keys. |
| 15 | FX provider failure handling | With OANDA absent, conversion returns explicit `PROVIDER_UNAVAILABLE`/`MISSING_RATE` style failure (or the trade remains `UNVERIFIED`), never an invented identity rate. |

Additional live checks after deployment: confirm the response carries the
`x-request-id` header and the server log line matches; confirm logs contain no
cookies/credentials; inspect Neon staging row counts and audit tables after the
synthetic operations. Do not run destructive recovery tests against genuine data.

## 7. Security and Recovery Verification

Verify on the deployed staging host:

- [ ] Staging environment variables contain only staging resources; the DB host
      is not production and no production storage/auth credential is present.
- [ ] No `.env.local` or committed secret file exists in the deployed tree.
- [ ] `NEON_AUTH_COOKIE_SECRET` is set, staging-unique, and not the development
      value; no fallback secret exists.
- [ ] HTTPS cookies use the secure `__Secure-neon-auth.*` form; localhost cookie
      normalization is inactive in production mode.
- [ ] Unauthenticated APIs fail closed and resource queries scope by session
      user.
- [ ] Logs are structured, sanitized, carry request IDs, and do not print
      credentials or secret values.
- [ ] OANDA remains **NOT VERIFIED** unless an authorized practice account is
      later provided. Do not claim live provider verification.

**Rollback/backup instructions (documented; not executed):**

- Application: redeploy the previous known-good staging deploy from Netlify's
  deploy history; verify `/sign-in` and a read-only trade list. Do not use
  `git reset` as a rollback mechanism.
- Database: before risky work, confirm a Neon staging backup/point-in-time
  recovery point exists. If recovery is required, restore only project
  `shy-hill-10104749` / branch `staging` after re-checking the project ID and
  database host. Never restore, drop, or truncate production resources.
- Migrations: additive migrations should be fixed forward or restored from the
  staging recovery point; never delete audit tables to force a rollback.
- Secrets: revert the staging environment value and redeploy/restart; rotate any
  credential that may have been exposed. Do not restore the previously exposed
  Groq key.
- Do not run destructive rollback tests against genuine user data.

## 8. Outstanding Human Actions

1. Authorize Netlify access (account/token with site-create, env-var, and deploy
   permission) or explicitly select another platform.
2. Review, commit, and push the validated application changes to an approved
   staging branch.
3. Create the separate Netlify staging site from `netlify.toml` and deploy it.
4. Configure the staging runtime variables in the site secret manager and record
   the assigned HTTPS URL.
5. Add that URL as a Neon Auth trusted domain for project
   `shy-hill-10104749`, branch `staging`.
6. If attachments are in scope, provision a staging-only bucket and credentials.
7. If AI is desired, rotate the previously exposed Groq key in the provider
   console, install the replacement only in the staging secret store, then
   verify a bounded call. Rotation is not done.
8. After authorization/deployment, execute the section 6 smoke checklist and
   update the Phase 4.2 report with real results. Keep OANDA marked **NOT
   VERIFIED** unless practice credentials become available through the approved
   process.
