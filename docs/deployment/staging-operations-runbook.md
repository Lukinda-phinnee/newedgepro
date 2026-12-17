# EdgePro Staging Operations Runbook

**Purpose:** controlled staging deployment, verification, incident handling, and
rollback for `trading-journal/`. Commands below are written for a staging host and
must be reviewed against the actual hosting platform before execution. This
runbook has not been executed against a live staging environment in this phase.

## 1. Preconditions

- Staging Neon database/branch exists and is distinct from production.
- Staging Neon Auth endpoint and cookie secret exist.
- Staging OANDA **practice** credentials are available (currently unavailable; leave
  OANDA unconfigured and conversion-dependent live checks BLOCKED/unverified).
- Staging S3-compatible bucket/credentials exist if attachments are in scope.
- Hosting platform project is connected to the intended branch and the required
  environment variables from `staging-environment.md` are set in the platform's
  secret manager.
- No production credentials or production database URLs are present in the staging
  environment. Confirm before deploying property by property (names only, never
  print values).

## 2. Local Pre-Deployment Checks

Run from `trading-journal/`:

```sh
# Unit and financial regression tests (Node test runner)
npm test

# TypeScript (without touching a running dev server's .next directory)
npx tsc --noEmit --incremental false

# Targeted lint for changed files
npx eslint src/app/api/... src/lib/... test/deployment-config.test.mjs

# Isolated production build (do not run inside the live dev server's .next)
npm run build
```

If a development server is already running on port 3001, do not stop it for
verification. Create a separate temporary copy of the project (with a directory
junction for `node_modules` if disk space is constrained on Windows), load the
required env values into the shell process for that build only, and run
`next build --webpack` there if Turbopack worker spawning is unavailable in the
sandbox. Remove the temporary copy by deleting the junction first, then the copy
directory. Never print env values.

## 3. Database Migration Deployment

1. Verify the target database is staging (host/database name check, no production
   URL in the shell).
2. Run the base schema runner directly with the staging environment loaded in the
   shell (do not use `npm run db:migrate*`, which forces `.env.local`):
   ```sh
   cd trading-journal
   node src/lib/db/migrate.mjs
   ```
3. Run optional feature migration scripts needed by the deployment directly
   (`node src/lib/db/migrate-profile.mjs`, etc.). `migrate-propfirms.mjs` requires
   `DATABASE_URL_UNPOOLED`.
4. Apply numbered migrations `migrations/0012` through `0017` in order against
   the staging unpooled URL. Confirm each completes before continuing.
5. Validate schema and constraints (column/table/index/trigger checks from
   `staging-environment.md`). Missing migration or failed constraint means STOP:
   do not route traffic or create trades.

## 4. Deploy

- Trigger the platform pipeline on the approved branch only.
- Confirm build logs show the expected Node version, `postinstall` patches ran,
  and `next build` completed.
- Set the production-mode server (`NODE_ENV=production` is set by the platform;
  do not override). Local HTTP cookie compatibility must be inactive on HTTPS.
- Do not enable preview deployments that share staging/production secrets with
  untrusted branches.

## 5. Post-Deployment Smoke Checks

Run after the staging deployment is healthy, using a staging test account only:

1. `GET /` and `/sign-in` render over HTTPS.
2. Sign up/sign in in staging; session persists; redirect from protected page to
   `/sign-in` works when signed out.
3. `GET /api/auth/ok` responds; check the response shape against the auth
   provider's health expectations.
4. Create a staging trading account (demo) and verify it is visible only to that
   staging user.
5. Seed rules (or verify default rules) and create a valid planned trade:
   - HTTP 201 and verdict `ACCEPT` (or `WARN` for warning-only rules);
   - `trades` row has `financial_status=VALID`, risk snapshot fields populated,
     conversion provenance stored, and `account_balance_at_entry` captured;
   - account balance unchanged while the trade is open.
6. Submit the same trade again with the same idempotency key: same HTTP result
   and same trade id; no duplicate row.
7. Submit an invalid setup (wrong-side stop or missing conversion): response is
   non-persisting and blocked/unverified; `blocked_trade_attempts` increments; no
   trade row is created.
8. Close the open trade with fees: HTTP 200; `pnl` is net of total fees; realized
   R uses the stored initial risk snapshot; balance increases/decreases once;
   replaying the close returns the same result; lifecycle events record
   CREATED/OPENED/CLOSED.
9. If OANDA practice credentials are configured, verify direct, inverse, cross,
   and historical conversion responses; if not configured, mark those checks
   BLOCKED, do not substitute identity conversions, and keep UNVERIFIED behavior.
10. If storage is configured, upload a note attachment; verify object + row.
    If unconfigured, verify the route fails cleanly without leaving rows behind.
11. Check server logs for unhandled errors and confirm no credentials appear.

## 6. Monitoring and Observability

- **Logs:** server stdout/stderr carry structured JSON logs with a request
  correlation ID (`x-request-id`) and sanitized fields. Record the time window,
  request ID, endpoint, account id, and trade id when investigating. Host-side
  retention/alerts remain NOT VERIFIED until a deployment exists.
- **Database audit trail:** use `trade_lifecycle_events` (trade id, event type,
  details), `trade_idempotency` (operation, key, request hash, response status,
  drift/conflict), `blocked_trade_attempts` (reason, rule evaluation), and
  `rule_violations`. These allow reconstruction of a trade's lifecycle.
- **Provider health:** external calls are request-scoped with an 8s timeout
  (Groq AI calls 15s / 1 retry). Provider outages surface as explicit failures;
  do not bypass them by switching to identity conversion or disabling rules.
- **Alerts/error reporting:** no dedicated error-reporting integration exists in
  this codebase; configure platform-level crash/error alerts on the hosting
  platform.

## 7. Rollback Procedures

### Application rollback

- Prefer redeploying the previous known-good build artifact/commit from the
  hosting platform. Keep the staging environment variable set unchanged unless a
  configuration change caused the incident.
- Verify `/sign-in` and a read-only trade list after rollback.
- Do not run `git reset` against the live working tree as a substitute for a
  controlled deployment rollback.

### Database rollback policy

- Migrations `0012`-`0017` are additive schema changes (columns, constraints,
  tables, indexes, triggers). Do not drop columns or delete audit tables to roll
  back; doing so destroys financial evidence.
- If a migration fails partway, stop traffic, fix forward with a reviewed
  migration, or restore the staging database from a Neon branch/point-in-time
  backup after confirming the target is staging.
- Never run destructive SQL or restore procedures against production during
  staging rollback.

### Configuration rollback

- Revert the offending environment variable/secret in the platform secret store
  and redeploy/restart. Rotate any credential that may have been exposed during
  the incident. Verify staging still points only to staging resources.

## 8. Incident Playbook

1. Stop new trade submissions if financial integrity or auth is in doubt
   (disable the staging route at the platform/edge or take the deployment out of
   rotation). Do not leave a financial bug accepting trades.
2. Record time, endpoint, trade id, account id, idempotency key, and error text.
3. Query the DB audit tables read-only for affected records.
4. For provider failures, verify OANDA/practice status and whether env credentials
   are present; keep fail-closed behavior while investigating.
5. After remediation, replay a minimal smoke sequence and confirm no duplicate
   trades/balances.
6. Document root cause and follow-up in the staging issue log; promote nothing to
   production while any critical financial/integration verification remains
   BLOCKED.

## 9. Guardrails

- No automatic production promotion from this runbook.
- No fabricated provider/verification results. Missing staging infrastructure or
  OANDA credentials must be reported as BLOCKED or NOT RUN.
- No production data, production credentials, or historical trade changes.
- Preserve test reports and audit evidence in `evidence/` when adding new runs.
