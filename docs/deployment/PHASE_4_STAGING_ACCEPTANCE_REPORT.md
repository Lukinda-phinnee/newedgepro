# Phase 4 — Staging Deployment Preparation and Acceptance Report

**Date:** 2026-12-15  
**Scope:** `trading-journal/` plus root deployment configuration and documentation.  
**Final verdict:** **STAGING BLOCKED BY ENVIRONMENT**

No staging target was provisioned in this environment, and OANDA credentials are
not configured. Production readiness is not claimed. Local code hardening,
regression verification, an isolated production build, and deployment
documentation were completed; environment-dependent staging acceptance checks are
recorded as BLOCKED or NOT RUN.

## Deliverables

- `docs/deployment/staging-architecture.md`
- `docs/deployment/staging-environment.md`
- `docs/deployment/staging-operations-runbook.md`
- `docs/deployment/PHASE_4_STAGING_ACCEPTANCE_REPORT.md` (this file)
- Local verification evidence: `evidence/phase4/phase4-verification.md`

## Environment Constraints

- No staging hosting project, staging hostname, or staging secret store was
  available; no deployment was performed.
- `.env.local` contains the four required app/auth variables
  (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_BASE_URL`,
  `NEON_AUTH_COOKIE_SECRET`) and no OANDA variables (verified by variable names
  only; values were never printed).
- No disposable/fresh database was created; the existing development database was
  not modified or treated as staging.
- `next build` ran in an isolated temporary copy with environment values loaded
  only into that shell process, so the running localhost dev server on port 3001
  was not disturbed.

## Phase Results

| # | Requirement | Status | Evidence / notes |
| --- | --- | --- | --- |
| 1 | Check deployment configuration; env var documentation; fail-closed validation | **PASS** (local) / **BLOCKED** (staging platform) | `staging-environment.md` documents required/optional vars and provider aliases. `src/lib/auth/server.ts` throws when Neon Auth env is missing. Staging build/start requirements are documented; actual Amplify/Netlify staging deployment was not verified. |
| 2 | Database staging preparation; migrations; no production data change | **PASS** (artifact/docs) / **NOT RUN** (fresh DB) | `schema.sql` plus `migrations/0012`-`0016` inspected; numbered migrations are not auto-run by `migrate.mjs`, and deployment procedure documents applying them in order. Fresh/disposable database apply was not executed (no disposable DB). No DB writes were issued in Phase 4. |
| 3 | Safe deployment config and secrets; fail-closed behavior; destructive-ops guardrails | **FAIL** (one remediation required) | Secret/runtime leaks fixed: `/api/debug-env` deleted; AI routes no longer read `.env.local` at runtime; `.env.example` cleaned and CI dummy `JWT_SECRET` removed; Amplify env pass-through broadened. **However**, a real-looking Groq API key was present in the previously tracked `.env.example`; it is removed from the working tree but remains in Git history and **must be rotated** before any staging/production exposure. |
| 4 | Migrations 0015 and 0016 clean apply verification | **NOT RUN** | No fresh/disposable database was available. Schema static inspection confirms columns, constraints, index, and `schema.sql` parity. Existing dev database was verified in the prior phase; not re-executed here to avoid modifying it. |
| 5 | Staging financial verification | **BLOCKED / NOT RUN** (staging) / **PASS** (local) | No staging app+DB could be exercised. Local financial regression suite covers forex/stocks/futures/crypto, fees, risk/RR/R, realized R, governance. OANDA live/historical verification remains BLOCKED (no credentials). |
| 6 | Idempotency and concurrency staging verification | **NOT RUN** (staging) / **PASS** (prior local evidence) | No staging environment to run HTTP duplicate/concurrent/deposit/withdrawal races. Prior Phase 3 local E2E evidence in `evidence/phase3.1/phase3-core-results.json` remains preserved. |
| 7 | Observability | **FAIL** | DB lifecycle/idempotency/blocked-attempt/violation records give trade-level traceability documented in the runbook. No request/correlation ID propagation exists in server logs; route labels appear in console errors only. |
| 8 | Performance | **FAIL** / **NOT RUN** | Critical tables/indexes documented and present in schema. No staging load test was run. Known gap: `GET /api/trades` returns the full account trade list with no pagination; dashboard fetches all trades per account. |
| 9 | Verification and regression | **PASS** (with noted pre-existing lint debt) | Baseline 106 tests preserved; 5 new deployment-config tests added (111 total pass). TypeScript clean (exit 0). Isolated production build exit 0, 49 pages, no debug-env route in manifest. Phase 4 edited files lint clean; `day-detail-panel.tsx` lint clean. Pre-existing lint errors remain in unrelated components (see evidence). Working tree scope limited to deployment/security/docs/verification changes plus prior phase work. |
| 10 | Final release-readiness report | **PASS** | This report. |

## Local Verification Summary

- **Tests:** 106 baseline + 5 new `deployment-config.test.mjs` = 111 passing, 0 failing.
- **TypeScript:** clean source check exit 0; isolated build TypeScript step passed.
- **Production build:** isolated copy, `next build --webpack` exit 0 (Turbopack
  worker spawning restricted by local Windows sandbox; default mode not verified
  locally).
- **Lint:** Phase 4 changed files and `day-detail-panel.tsx` have 0 errors; changed
  set of 42 JS/TS files has 3 pre-existing errors in
  `src/components/trade-review/trade-review-modal.tsx` untouched by this phase and
  37 warnings.
- **Security cleanup verified by static regression test:** debug route absent,
  AI routes no `.env.local` reads, `.env.example` no JWT_SECRET/debug-env/`gsk_`
  value, CI workflow no JWT_SECRET.
- **Build manifest:** no `/api/debug-env` route; required trade/fx/oanda routes
  present.
- **Env keys:** required Neon/DB/auth variables present locally; all OANDA
  variables absent.

## Blocking Items to Unblock Staging

1. Provision staging host(s), staging Neon database/branch, staging Neon Auth
   endpoint + cookie secret, and staging hostname/TLS.
2. Configure required vars in the staging secret store; verify no production
   resources are referenced; keep `OANDA_ENVIRONMENT=practice` if OANDA is used.
3. Run `schema.sql` and migrations `0012`-`0016` against the fresh staging
   database and verify columns, constraints, indexes, triggers, and counts.
4. Rotate the AI provider key formerly present in tracked `.env.example`.
5. Configure OANDA practice credentials (token + account for live pricing, token
   only for historical candles) and run direct/inverse/cross/historical/stale/
   outage/timeout verification; otherwise keep integration BLOCKED.
6. Execute the staging smoke and financial acceptance scenarios in
   `staging-operations-runbook.md` (including duplicate/concurrent/idempotent
   create/close and provider-outage fail-closed behavior).
7. Run staging load test/pagination remediation and add request/correlation IDs
   before production review.

## Explicit Non-Claims

- No staging deployment, staging DB migration execution, OANDA live/historical
  test, staging load/rollback test, or production readiness verification is
  claimed.
- The committed-looking Groq key in prior Git history was not printed, but it must
  be treated as compromised and rotated.
- Existing historical trade records and production data were not altered.
