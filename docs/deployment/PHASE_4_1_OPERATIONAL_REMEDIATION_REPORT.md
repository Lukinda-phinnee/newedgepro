# Phase 4.1 — Operational Remediation Report

**Date:** 2026-12-15  
**Scope:** `trading-journal/` API, database query paths, AI/provider calls, request observability, and release-readiness verification.  
**Final verdict:** **OPERATIONAL REMEDIATION COMPLETE (code-level) — PRODUCTION READINESS: BLOCKED**

The Phase 4.1 code-level remediations are implemented and covered by local
verification. Production/staging readiness is **not** claimed: OANDA integration
verification remains BLOCKED because no OANDA credentials are configured, staging
deployment/acceptance was not run, and the previously exposed AI provider key
still requires confirmed revocation/rotation.

---

## 1. Findings and changes

### 1.1 Realized R discrepancy — RESOLVED

The reported example mixed two different closed-trade records:

| Record type | Gross P&L | Fees | Net P&L | Initial risk snapshot | Realized R |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lifecycle close example | $200.00 | $5.00 | **$195.00** | **$102.00** ($100 price risk + $2 opening fee) | `195 / 102 = 1.9118 → 1.91` |
| Close-at-creation example | $200.00 | $3.00 | **$197.00** | **$103.00** ($100 price risk + $3 fee) | `197 / 103 = 1.9126 → 1.91` |

The reported comparison of `$195 / $103 = ~1.89` combined the net P&L from one
record with the initial risk snapshot from a different record.

**Correct definition:** realized R = net P&L after all paid fees divided by the
stored initial-risk snapshot captured at entry. The denominator is never
recomputed from closing-time fees, closing-time FX, or current account balance.
`trading-journal/src/lib/trade-financials.mjs` (`calculateRealizedR`) documents
this contract and `trading-journal/test/financial-audit.test.mjs` now includes a
regression test for stored-risk-based realized R.

### 1.2 OANDA verification — BLOCKED

- Only environment variable **names** were checked (values were never printed):
  `OANDA_ENVIRONMENT`, `OANDA_API_TOKEN`, and `OANDA_ACCOUNT_ID` are absent from
  the local environment.
- Live direct, inverse, cross-currency, historical, stale-rate, provider-outage,
  and historical-timestamp accuracy tests were **not run** against OANDA.
- Deterministic provider-contract tests exist
  (`trading-journal/test/oanda-provider-contract.test.mjs`, 14 passing) and use
  mocks; they are not represented as live verification.
- The integration remains **BLOCKED** until credentials are configured and the
  same scenarios are run against the practice environment.

### 1.3 Multi-asset financial verification — PASS (local)

Monetary calculations are covered for forex, stocks, futures, and crypto,
including contract multipliers, tick values, point values, quantity validity,
and fees:

- `trading-journal/test/financial-audit.test.mjs` (14 tests)
- `trading-journal/test/multi-asset-financials.test.mjs` (5 tests)
- `trading-journal/test/futures-quantity-policy.test.mjs` (4 tests)
- `trading-journal/test/trade-financials.test.mjs` (23 tests)

Prior local HTTP multi-asset evidence is preserved in
`.tmp-e2e/multiasset-http-results.json` and `.tmp-e2e/multiasset-http.mjs`.
Symbol acceptance alone is not treated as proof of financial correctness.

### 1.4 E2E test-data cleanup — PASS

- Cleanup procedure: `trading-journal/scripts/cleanup-e2e-phase3.mjs`.
- It uses explicit ownership filters for the designated Phase 3 test auth user
  and test accounts, checks that genuine records are outside the cleanup scope,
  and deletes in a transaction.
- Evidence preserved: `.tmp-e2e/cleanup-dry-run.json`,
  `.tmp-e2e/cleanup-apply.json`, and the Phase 3 browser/test evidence already
  retained under `.tmp-e2e/` and `evidence/`.
- Verification after cleanup: designated test user remaining = `0`; genuine
  records preserved = **9 trades, 2 trading accounts, 3 auth users**.
- The historical FRXGBPUSD record
  `db4dc1a7-2465-4c7c-8f0c-23e02c102865` remains unchanged
  (`stop_loss=1.20000000`, `pnl=90.00000000`, `financial_status=NULL`).

### 1.5 Pagination, request correlation, AI reliability, and security review

**Trade listing pagination**

- Added `trading-journal/src/lib/trade-list-query.mjs` (+ `.d.mts`):
  validated query parsing, strict allow-listed keys, page/pageSize bounds
  (`pageSize` default 25, max 200), deterministic sorting with unique tie-breaker,
  escaped search, filters, and parameterized SQL builders.
- Added `trading-journal/src/lib/trade-list-client.ts`:
  `fetchTradeListPage()` for paginated requests and bounded
  `fetchAllTradePages()` for analytics views that intentionally need complete
  history.
- Updated `trading-journal/src/lib/db/trades.ts`:
  `getUserTradesPage()` uses bounded parameterized SQL and returns
  `{ trades, pagination, summary }`;
  `getUserTradesForView()` walks bounded pages instead of one unbounded query.
- Updated `trading-journal/src/app/api/trades/route.ts` GET:
  server-side pagination/filter validation, summary metadata, user ownership
  scoping, deterministic ordering, and invalid-query handling (`400`).
- Updated consumers:
  `dashboard/page.tsx`, `journal/page.tsx`, `trade-log/page.tsx`,
  `trade-review/page.tsx`, `dashboard-shell.tsx`, `journal-view.tsx`,
  `account-performance-row.tsx`, and `strategy-right-panel.tsx`.
- **CSV export:** no CSV/export implementation exists in the `trading-journal/src`
  codebase (search confirmed no export/download route or component), so there was
  no export behavior to modify or break.
- Added index migration
  `trading-journal/migrations/0017_trade_list_pagination_indexes.sql` and matching
  index in `trading-journal/src/lib/db/schema.sql`:
  `idx_trades_user_opened_at_id ON trades (user_id, opened_at DESC, id DESC)`.

**Request correlation and structured logging**

- `trading-journal/src/proxy.ts` accepts valid incoming `x-request-id` values
  (safe log-token pattern `^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$`), otherwise
  generates a UUID, sets it on the forwarded request, and echoes it on responses.
- `trading-journal/src/lib/observability.mjs` (+ `.d.mts`) provides request-ID
  normalization/generation, error-category classification, structured log-record
  building, and sanitization/redaction of secrets, bearer tokens, provider keys,
  control characters, and sensitive field names.
- `trading-journal/src/lib/observability-server.ts` provides
  `withApiRequestContext`, `getRequestContext`, and `logApiEvent` with
  `AsyncLocalStorage` correlation, duration, route/method, structured error
  logging, and a last-resort sanitized `500` response boundary.
- Wrapped API routes include trades create/list, trade PATCH/DELETE, trade close,
  accounts list/create/update/delete/reset, FX rate, Copilot plan AI, and
  Sanctuary Serenity AI.
- Structured logs include request ID, route, method, operation, outcome, status,
  error category, and relevant trade/account IDs while avoiding request bodies,
  cookies, auth tokens, and provider secrets. Request IDs are never used as
  idempotency keys.

**API error observability**

- Trade creation, closure, account mutations, FX conversion, rule evaluation,
  and AI provider failures now use consistent server-side structured logs.
- Client responses expose sanitized error codes/messages without database
  internals or raw exception text.
- Unexpected handler failures return a safe generic `500` while logging the
  sanitized error server-side.

**AI provider reliability**

- Added `trading-journal/src/lib/ai-provider.mjs` (+ `.d.mts`):
  `callAiJson()` enforces a per-attempt timeout (default 15s, capped at 30s),
  retries only transient failures (429/5xx/network, max two total attempts),
  never retries auth/validation/abort failures, links the caller's `AbortSignal`
  for client-disconnect cancellation, and returns sanitized error details.
- Updated `trading-journal/src/app/api/plans/copilot/route.ts` and
  `trading-journal/src/app/api/sanctuary/serenity/route.ts` to use the shared
  provider helper, preserve provider priority (Groq, Gemini, OpenAI), return
  honest provider errors instead of pretending success on failed configured
  providers, and use the local fallback only when no AI provider is configured.
- Database persistence for AI plan flows happens only after provider resolution;
  failures do not create partial chat/session side effects.
- Updated `plan-ai-sidebar.tsx` and `serenity-ai-drawer.tsx` with request timeout
  cancellation, clear error-state messages, and user-visible failures.

**Security and repository hygiene**

- `/api/debug-env` remains removed (Phase 4 remediation).
- AI routes do not read `.env.local` at runtime; keys come only from server
  environment variables.
- Local auth/session fallbacks remain removed; production does not use the
  localhost HTTP cookie-mirroring compatibility path.
- `.env.example` contains placeholders only (`GROQ_API_KEY=your-groq-api-key`,
  no secret-like values).
- Working-tree tracked files were scanned for `gsk_` / `sk-` secret patterns:
  no matches in tracked files.
- `git log --all --oneline -S 'gsk_' -- trading-journal` produced no matching
  commit in this checkout. This is reported as a current-checkout history scan
  only, not proof that the key was never copied or stored elsewhere.
- **Outstanding operational action:** the key that was previously present in a
  `.env.example` file must be treated as compromised and revoked/rotated; rotation
  has not been performed or confirmed here. Git history was not rewritten.

### 1.6 Flake/verification fixes

- Next webpack resolved `@/lib/observability` to the pure `.mjs` module and missed
  the server wrapper exports; fixed by moving the wrapper to
  `src/lib/observability-server.ts` and updating all route/test imports.
- Fixed TypeScript issues in Copilot plan sanitization, dashboard `Trade` type
  import, and proxy async middleware handling.
- Removed unused server import from `observability-server.ts`; new/changed
  API/lib/proxy files lint clean.

---

## 2. Modified / added files (Phase 4.1)

### Added

- `trading-journal/migrations/0017_trade_list_pagination_indexes.sql`
- `trading-journal/src/lib/trade-list-query.mjs`
- `trading-journal/src/lib/trade-list-query.d.mts`
- `trading-journal/src/lib/trade-list-client.ts`
- `trading-journal/src/lib/observability.mjs`
- `trading-journal/src/lib/observability.d.mts`
- `trading-journal/src/lib/observability-server.ts`
- `trading-journal/src/lib/ai-provider.mjs`
- `trading-journal/src/lib/ai-provider.d.mts`
- `trading-journal/test/trade-list-query.test.mjs`
- `trading-journal/test/observability.test.mjs`
- `trading-journal/test/ai-provider.test.mjs`
- `docs/deployment/PHASE_4_1_OPERATIONAL_REMEDIATION_REPORT.md` (this report)

### Modified

- `trading-journal/src/lib/db/trades.ts`
- `trading-journal/src/lib/db/schema.sql`
- `trading-journal/src/proxy.ts`
- `trading-journal/src/app/api/trades/route.ts`
- `trading-journal/src/app/api/trades/[id]/route.ts`
- `trading-journal/src/app/api/trades/[id]/close/route.ts`
- `trading-journal/src/app/api/accounts/route.ts`
- `trading-journal/src/app/api/accounts/[id]/route.ts`
- `trading-journal/src/app/api/accounts/[id]/reset/route.ts`
- `trading-journal/src/app/api/fx/rate/route.ts`
- `trading-journal/src/app/api/plans/copilot/route.ts`
- `trading-journal/src/app/api/sanctuary/serenity/route.ts`
- `trading-journal/src/app/(dashboard)/dashboard/page.tsx`
- `trading-journal/src/app/(dashboard)/journal/page.tsx`
- `trading-journal/src/app/(dashboard)/trade-log/page.tsx`
- `trading-journal/src/app/(dashboard)/trade-review/page.tsx`
- `trading-journal/src/components/dashboard/dashboard-shell.tsx`
- `trading-journal/src/components/journal/journal-view.tsx`
- `trading-journal/src/components/portfolio/account-performance-row.tsx`
- `trading-journal/src/components/edge/strategy-right-panel.tsx`
- `trading-journal/src/components/plan/plan-ai-sidebar.tsx`
- `trading-journal/src/components/sanctuary/serenity-ai-drawer.tsx`
- `trading-journal/test/financial-audit.test.mjs` (realized R regression coverage)

Other files shown as modified/untracked in git status belong to earlier phases
(financial engine, governance, auth/deployment hardening, docs, evidence, and
test utilities) and were preserved.

---

## 3. Verification results

### Unit tests — PASS

All 15 test files were run directly with Node (avoiding the local Windows
sandbox restriction on `node --test` child-process spawning):

| Test file | Tests | Result |
| --- | ---: | --- |
| `ai-provider.test.mjs` | 10 | PASS |
| `deployment-config.test.mjs` | 5 | PASS |
| `financial-audit.test.mjs` | 14 | PASS |
| `forex-financials.test.mjs` | 14 | PASS |
| `futures-quantity-policy.test.mjs` | 4 | PASS |
| `fx-conversion.test.mjs` | 11 | PASS |
| `governance-policy.test.mjs` | 12 | PASS |
| `multi-asset-financials.test.mjs` | 5 | PASS |
| `oanda-provider-contract.test.mjs` | 14 | PASS |
| `observability.test.mjs` | 8 | PASS |
| `split-sql-statements.test.mjs` | 3 | PASS |
| `trade-financials.test.mjs` | 23 | PASS |
| `trade-idempotency.test.mjs` | 2 | PASS |
| `trade-list-query.test.mjs` | 8 | PASS |
| `trade-submission-policy.test.mjs` | 4 | PASS |
| **Total** | **137** | **0 failed** |

Baseline was 111 tests; Phase 4.1 added 26 tests (8 pagination/query, 8
observability/request-ID, 10 AI provider) and preserved all existing tests.
The realized R regression coverage is included in `financial-audit.test.mjs`.

### TypeScript — PASS (isolated clean copy)

- Isolated clean-copy check:
  `node node_modules/typescript/bin/tsc --noEmit --incremental false -p tsconfig.json`
  exited 0 with no diagnostics.
- Local workspace `tsc` with incremental mode is affected by stale generated
  `.next/types` entries for the previously deleted `/api/debug-env` route; those
  generated files could not be removed under the Windows sandbox ACL. This is an
  environment/cache artifact, not a source TypeScript error.

### Isolated production build — PASS

- Ran in an isolated temporary copy (`.tmp-build-phase41/trading-journal`) with
  a `node_modules` junction, leaving the running development server on port 3001
  undisturbed.
- `next build --webpack` exited 0:
  - Compiled successfully.
  - TypeScript step passed.
  - Generated 49/49 static pages.
  - API routes are dynamic (`ƒ`), including trades, FX, OANDA, Copilot,
    Serenity, and app-information routes.
- Turbopack default build was not verified locally because Turbopack worker
  spawning is restricted by the local Windows sandbox; webpack production build
  passed.
- Temporary build copy was safely removed after verification (junction removed
  via `cmd /c rmdir`, then temporary root removed); real project `node_modules`
  verified intact.

### ESLint — PASS for Phase 4.1 changed API/lib/proxy files; pre-existing UI debt noted

- New/changed API, library, proxy, and route files:
  **0 errors, 0 warnings**.
- Full changed-component lint had **8 errors + 16 warnings**, all in pre-existing
  React effect/purity/unused-import debt outside the Phase 4.1 API/observability
  work, including `dashboard-shell.tsx` effect `setState`, `journal-view.tsx`
  initialTrades effect, `trade-log-view.tsx` effect, `trade-review-view.tsx`
  effect, `plan-ai-sidebar.tsx` fetch effect, and `serenity-ai-drawer.tsx`
  render-time `Date.now()`. These were not auto-fixed to avoid unrelated
  refactoring; they should be addressed in a dedicated UI cleanup.

### Migration verification — PASS

- Read-only verification against the development database with variable values
  never printed:
  - Neon connectivity `SELECT 1` = `1`.
  - Columns from migrations 0015/0016 present with expected types/precision:
    `risk_amount`, `risk_percent`, `risk_reward`, `realized_r`,
    `financial_status`, `financial_reason`, `account_balance_at_entry`,
    `is_planned`, `return_on_account_percent`, `notional_exposure_percent`.
  - Constraints present: financial status allow-list, non-negative risk fields,
    positive account-balance snapshot, positive conversion rate.
  - `idx_trades_financial_status` present.
  - Historical FRXGBPUSD record unchanged.
  - Counts: 9 trades, 2 trading accounts, 3 auth users; test user remaining 0.
- Migration 0017 (`idx_trades_user_opened_at_id`) was applied to the development
  database with `IF NOT EXISTS` and verified in `pg_indexes`; matching index is
  in `schema.sql`. A fresh/staging database apply remains NOT RUN (no staging
  database available).

### Security scan — PASS (with outstanding rotation action)

- Tracked working-tree files: no `gsk_` / `sk-` secret-like values found.
- `.env.example`: placeholder values only.
- Git history scan in this checkout for `gsk_` commits: no matches.
- Outstanding action: revoke/rotate the previously exposed AI provider key and
  confirm the replacement in the secret store. Do not claim rotation until
  confirmed.

### E2E cleanup verification — PASS

- Designated test auth user remaining: 0.
- Genuine data preserved: 9 trades, 2 trading accounts, 3 auth users.
- Historical FRXGBPUSD row remains intact and unaltered.
- Evidence artifacts preserved.

---

## 4. Requirement status summary

| # | Requirement | Status | Evidence / notes |
| --- | --- | --- | --- |
| 1 | Investigate realized R discrepancy | **PASS** | Record mismatch explained (net $195 / risk $102 = 1.91 vs net $197 / risk $103 = 1.91); correct definition documented; regression test added. |
| 2 | Complete OANDA verification | **BLOCKED** | No OANDA environment variables present; live/historical direct/inverse/cross/stale/outage/timestamp tests not run. Mock contract tests pass only. |
| 3 | Multi-asset financial verification | **PASS** (local) | Forex, stock, futures, crypto monetary tests and futures quantity/tick/multiplier policies covered; prior local HTTP multi-asset evidence preserved. |
| 4 | E2E test-data cleanup | **PASS** | Transactional ownership-scoped cleanup script; test data removed; genuine records and historical trade preserved; evidence retained. |
| 5 | Production build and quality checks | **PASS** (with noted environment caveats) | 137 unit tests pass; isolated tsc clean; isolated webpack production build exit 0; API/lib/proxy lint clean; migrations verified (0015/0016 present, 0017 applied in dev DB); pre-existing UI lint debt documented. |
| 6 | Deployment readiness | **BLOCKED** (overall) | Env docs, Neon connectivity, migrations, logging, error handling, and rollback documentation verified. OANDA configuration/verification is BLOCKED; staging deployment/fresh-DB apply/rollback execution NOT RUN; key rotation outstanding. |

### Deployment readiness details

| Check | Status | Notes |
| --- | --- | --- |
| Required environment variables | **PASS** | Required Neon/DB/auth variable names present locally (values not printed); `.env.example` and `staging-environment.md` document required/optional variables and provider aliases; OANDA absent locally. |
| Neon connectivity | **PASS** | Read-only `SELECT 1` succeeded. |
| Migrations 0015 and 0016 | **PASS** (dev DB verified) | Columns, constraints, and `idx_trades_financial_status` verified; historical row unchanged. Fresh/staging apply NOT RUN. |
| Migration 0017 | **PASS** (dev DB applied/verified) / **NOT RUN** (staging) | Index created and confirmed; schema parity present. |
| OANDA configuration | **BLOCKED** | No `OANDA_ENVIRONMENT`, `OANDA_API_TOKEN`, or `OANDA_ACCOUNT_ID` values in local environment; live/historical verification not run. |
| Production logging | **PASS** | Structured JSON logs with request IDs, route/method/operation/outcome/status, sanitized errors, trade/account IDs where applicable; no request bodies or credential values logged. |
| Error handling | **PASS** | Client-safe error codes/messages; structured server logs; last-resort sanitized 500; AI provider failures explicit and bounded. |
| Rollback procedure | **PASS** (documented) / **NOT RUN** (execution) | Application, database, and configuration rollback procedures documented in `docs/deployment/staging-operations-runbook.md`; not executed in this environment. |

---

## 5. Remaining security actions

1. Revoke/rotate the AI provider key that was previously present in an
   `.env.example` file and confirm the replacement in the deployment secret store.
   Do not treat the current Git-history scan as a substitute for rotation.
2. Configure OANDA practice credentials in the staging/production secret store
   (token + account for live pricing, token for historical candles) and run the
   full OANDA verification matrix; until then keep the integration explicitly
   BLOCKED.
3. Run staging deployment acceptance and fresh-database migration application,
   then execute rollback dry-run verification.
4. Address the pre-existing UI lint debt separately (effects calling setState,
   render-time `Date.now()` in AI drawers, unused imports) if desired for
   repository-wide clean lint.

## 6. Remaining infrastructure dependencies

- Provisioned staging/production hosting target, staging Neon database/branch,
  Neon Auth endpoint/cookie secret, and staging hostname/TLS have not been
  provided in this environment; no deployment was performed.
- No fresh/disposable database was available for migration 0015/0016/0017 fresh
  apply verification.
- OANDA practice API credentials are absent.
- AI provider keys are optional for local fallback operation, but production AI
  reliability/rotation confirmation depends on the deployment secret store.

## 7. Known limitations and explicit non-claims

- **Not production-ready / staging acceptance not run.** No staging smoke,
  staging financial acceptance, staging load, or rollback execution is claimed.
- **OANDA live/historical verification is BLOCKED**, not passed. Mock contract
  tests are not reported as live evidence.
- Server pages for dashboard/journal/trade-log/trade-review still load full
  matching history for chart/analytics views using bounded page walking
  (`getUserTradesForView`, 200 rows per page, 10,000-page safety cap); the public
  API itself is bounded and paginated. Very large histories will still require
  multiple bounded queries for those full-history views.
- `next build` was verified in webpack mode in an isolated copy; Turbopack mode
  was not verified due to local sandbox worker restrictions.
- Local incremental TypeScript cache still contains stale generated type entries
  for the deleted debug-env route; isolated clean-source typecheck passed.
- Realized R intentionally uses the stored initial risk snapshot; historical
  records with missing/invalid snapshots continue to report unavailable rather
  than fabricating a value.
- No Git history rewrite was performed, and no genuine user records or
  historical trades were deleted or modified.

