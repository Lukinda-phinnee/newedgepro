# EDGEPro Staging Hardening and Financial Integrity Verification

## Decision

**NOT READY FOR STAGING.** The local database migration and concurrency primitives passed targeted disposable-Postgres checks, and the calculation/rule unit suite passes. Controlled staging is still blocked by missing application-to-database/API end-to-end verification, absent trade-close/idempotency workflows, and the build's external Google Fonts dependency in this environment. No hosted database, `.env.local`, brokerage credential, or live trade was used.

## Findings and priority register

| Priority | Finding | Evidence / consequence | Recommended action |
|---|---|---|---|
| P0 | Cross-account Forex conversion has no trusted provider, timestamp, freshness, bid/ask side, or historical rate source. | The UI/API now reject unsupported pair/account conversions and do not accept a client-entered rate as authoritative. Supported pairs with account currency equal to base/quote use the pair price. | Keep cross conversions blocked until a free/approved source has provenance, timestamp, side, and freshness policy. Persist source/rate/time and calculation version together. |
| P1 | No authenticated app/database integration test or startup against the migrated Neon endpoint was run. | Neon serverless `neon()` expects a Neon-compatible endpoint; the disposable local Postgres test verifies SQL but cannot prove auth/API runtime behavior. `.env.local` was intentionally not read or used. | Provision an isolated Neon branch or approved staging endpoint, then run the route and startup suite there. |
| P1 | Trade requests have no idempotency key. | A retry that fetches the new account version can submit the same intent again and create a duplicate journal trade. Same-version races are rejected, but refreshed retries are not deduplicated. | Accept a client request key and enforce a unique `(user_id, account_id, request_key)` constraint with a stored response. |
| P1 | Review PATCH is intentionally restricted; there is no API operation to close an already-open trade. | `PATCH /api/trades/[id]` accepts review fields, not exit price/status. The log form can create an open or already-closed row, but cannot perform the full open-to-close lifecycle. | Add a guarded, idempotent close endpoint that calculates final P&L server-side and atomically updates balance/version. |
| P1 | Allowed `WARN` trades and their violation rows persist in separate statements; a post-insert audit failure is logged and swallowed. | A trade may exist without the warning audit record. A blocked attempt with multiple violations can also be partially audited if a later insert fails. | Persist trade plus allowed-warning violations transactionally; write all blocked-attempt violations in one transaction. |
| P1 | Migration execution has no migration registry or rollback script and runs schema statements individually. | `db:migrate` replays `schema.sql`; numbered SQL files are not tracked by a migration table. Forward statements are idempotent, but a partial failure requires rerun/restore. | Use a migration ledger, transactional DDL where supported, and restore from a staging snapshot for recovery. |
| P1 | Historical trade results cannot be certified or silently reconciled. | Legacy records have no proven contract-size, fee, rate source/time, or calculation-version provenance. Historical P&L remains unchanged. | Use the read-only reconciliation proposal below; require an explicit approved correction transaction and append-only audit record. |
| P2 | Production build depends on Google Fonts at build time. | `public/` contains no local WOFF/TTF assets. `next/font/google` requests Inter and JetBrains Mono; the observed build errors were exactly those external fetch failures. | Replace remote build-time fetches with approved local font assets or an explicit system-font stack, then run a network-isolated production build. This was not changed because it changes typography and no licensed font assets are present. |
| P2 | Repository lint still fails broadly. | Current result: 151 errors and 206 warnings across 217 files, 38 files with errors. Dominant findings are missing JSX keys (79), set-state-in-effect (34), `any` (9), hook immutability (9), and unescaped entities (8). No global rule was suppressed. | Triage remaining repo-wide errors by component and correctness impact before production review. |
| P2 | Non-Forex pip/point display retains heuristic logic; R multiples are price-distance ratios. | Supported Forex pairs now use the shared pip-size helper (0.01 for JPY quote, 0.0001 otherwise). `src/lib/pips.ts` remains for unsupported/non-Forex display values, and stored `rMultiple` does not incorporate account-currency conversion or fees. | Label unsupported point/pip and R output as estimates or replace it with instrument-specific, net account-currency metrics. |
| P2 | Daily-loss/drawdown policy is not a broker equity ledger. | Daily realized P&L is now aggregated by Postgres numeric arithmetic, but open positions lack verified mark-to-market and cause the daily-loss metric to fail closed. Drawdown still uses existing account-balance/start assumptions. | Add an explicit equity/deposit/withdrawal ledger and documented account timezone/high-water semantics before relying on these rules operationally. |
| P3 | No calculation-version or calculation provenance field is stored per trade. | Current contract size, fees and optional conversion-rate columns alone do not prove which algorithm or rate source produced a historical P&L. | Persist formula version, source/rate timestamp and input snapshot with future trades. |

## Financial engine and conversion policy

Files examined include `src/lib/forex-financials.mjs`, `src/lib/pips.ts`, the trade log/table components, the trade API, the trade/account mappers, and rule evaluation.

The shared calculation uses 12-decimal fixed-point `BigInt` arithmetic. For lots `L`, contract size `C`, entry `E`, stop `S`, exit `X`, and direction sign `d` (`+1` long, `−1` short):

- Units = `L × C`.
- Risk = `(|E − S| × L × C × quoteToAccountAtStop) + account-currency fees`, rounded upward to cents.
- Gross realized P&L = `d × (X − E) × L × C × quoteToAccountAtExit`.
- Net P&L = converted gross P&L − account-currency fees, rounded to cents.
- Forex pip size is 0.01 when quote currency is JPY, otherwise 0.0001; displayed pipettes are tenths of a pip.

The API currently uses a 100,000-unit standard lot and has no trusted contract catalog. The pure calculator accepts other contract sizes and explicit quote conversion for isolated calculations, but the application endpoints do not accept a client-supplied rate. The UI/API stop cross-currency Forex P&L calculation when account currency is neither pair currency, and the rule evaluator blocks unknown risk conversion. No market rates are invented. Rates are not externally sourced or timestamped; the DB `quote_to_account_rate` field has no source/time metadata and new API submissions leave it null. Spread is only reflected through submitted execution prices; it is not modeled separately. Fees are account-currency inputs, with no broker statement verification. Partial exits are unsupported.

No independent financial calculation remains active for supported Forex P&L/risk/pip displays: the UI preview, trade API and rule evaluator use the shared calculation service. `src/lib/pips.ts` remains active only for unsupported/non-Forex display fallback; this is not an account-currency P&L calculation. `pnlPercentage` is net P&L divided by converted entry notional, not a margin return or account-equity return.

## Migration verification

A temporary PostgreSQL 18 cluster was created under the workspace and bound only to `127.0.0.1`. The committed pre-remediation schema was loaded; one legacy account and closed trade (`pnl = 10`) were inserted; migration 0013 was applied twice; and the row remained present with `pnl = 10`, `fees = 0`, and the conventional default contract size. The migration's new fee and positive-contract-size constraints were verified, and negative fee/zero contract-size inserts were rejected. Rule-set/rule insert, update, and delete triggers ran and advanced the account submission version.

The app's `db:migrate` runner splits `schema.sql` by semicolon, which originally broke PL/pgSQL bodies. A quote/comment/dollar-block-aware splitter was added. The current 118 parsed schema statements replayed successfully on the migrated disposable database. The temporary server was stopped; no hosted DB was touched. There is no migration ledger or down migration. Recovery is a staging snapshot restore followed by idempotent forward replay; production rollback was not attempted.

The app itself was not started against this local cluster: `src/lib/db/index.ts` uses the Neon serverless HTTP client and the local PostgreSQL protocol endpoint is not a Neon endpoint. This prevents claiming that application startup/API behavior against migrated data was verified.

## Concurrency and blocked-attempt checks

Using two separate local PostgreSQL client sessions against one disposable account:

- Two writes with the same expected account version resulted in exactly one inserted trade and one account-version increment.
- A subsequent stale expected version returned zero inserted rows.
- A deliberately invalid trade insert after the account reservation failed its database constraint; the account version, balance, and trade count remained unchanged, confirming single-statement rollback.
- Rule-set and rule insert/update/delete trigger invalidations advanced the account version.
- A blocked audit row with `trade_id = NULL` and `attemptStatus = BLOCKED` did not change trade count, closed-win count, or account balance.

These are real SQL checks of the compare-and-swap and table separation, not HTTP/rule-service end-to-end tests. The daily-limit race is protected against two concurrent writes using the same version, but no integration test drove two actual `RuleService` evaluations through authenticated routes. Request retry/idempotency and transaction behavior of warning audit inserts remain unverified and are listed above.

Trade-performance summaries and win counts queried during review use closed `trades`; blocked attempts are rows in `rule_violations`, so they do not enter those financial counts. Discipline metrics intentionally count violations. No authenticated account-summary, profit-factor, challenge-progress, or dashboard endpoint was exercised against the test DB. Challenge tracking is separately user-entered and is not linked to journal trades in the inspected flow.

## Historical P&L reconciliation design

No historical row is classified as already consistent without provenance. Proposed read-only categories:

- **Safe to recalculate:** none can be certified from stored fields alone.
- **Recalculatable with assumptions:** supported Forex pair, known side/entry/exit/quantity/account currency; requires explicit standard 100,000 contract and zero/known-fees assumption plus pair-derived conversion. Compare only; do not update the source row.
- **Insufficient data:** open trades, unsupported symbols, missing prices/quantity/account mapping, unknown instrument contract, or cross-currency conversion without historical rate data.
- **Already consistent:** none proven; a numerical match alone is not proof of source or fee correctness.

A future dry-run should produce a run ID, source-row ID and hash, original P&L, candidate P&L, formula version, inputs/assumptions, conversion source/time, delta/materiality, and reviewer status in append-only reconciliation tables or an immutable artifact. Applying a correction should require explicit approval, preserve the original value, record approver/time/reason, and update the trade in a separate audited transaction. No historical calculation was run or applied here.

## Lint, build, and test results

- `npx tsc --noEmit`: passed.
- `npm test`: passed **21/21** after adding Forex pip and SQL-splitter regression coverage.
- Full lint: **151 errors, 206 warnings**; 38 of 217 files contain errors. The earlier P0 scan reported 155 errors/210 warnings; this work fixed the four trade-dialog errors (effect state reset, handler declaration order, and locally created section component at two call sites). The focused ESLint run reports zero errors in the changed trade dialog, trade table, rule service, DB trade code, and SQL splitter; the dialog retains two `<img>` optimization warnings. Current lint errors were present at the start of this hardening task and span other files; the top groups are maintainability/React correctness findings rather than Forex/database findings.
- `npm run build`: failed on requests for Inter and JetBrains Mono from `fonts.googleapis.com`. Both errors identify `next/font/google` downloads; no other build error was reported. The result is not a successful production build.
- Disposable PostgreSQL: baseline + migration replay, migration idempotency, data preservation, financial constraints, SQL splitter replay, atomic reservation/rollback, stale version, rule invalidation, and blocked-audit exclusion passed as described above.
- End-to-end trade/account/API/challenge/analytics workflow: not run because there is no approved isolated Neon staging endpoint or test auth session. No production database or real credentials were used.

## Files examined and modified in this hardening pass

Examined: the comprehensive audit, P0 remediation report, schema, migrations, trade/account/rule services, route handlers, analytics queries, `src/lib/pips.ts`, root layout/font setup, package scripts, and current lint output.

Modified: `src/lib/db/split-sql-statements.mjs`, `src/lib/db/migrate.mjs`, `src/lib/db/schema.sql`, `migrations/0013_trade_financial_specs.sql`, `src/lib/db/trades.ts`, `src/lib/forex-financials.mjs`, `src/lib/forex-financials.d.mts`, `src/lib/services/rule-service.ts`, `src/app/api/trades/route.ts`, `src/components/trade-log/log-trade-dialog.tsx`, `src/components/trade-log/trade-table-view.tsx`, `src/types/rules.ts`, `test/forex-financials.test.mjs`, and `test/split-sql-statements.test.mjs`.

Uncommitted strategy-component changes from before this task were preserved.

## Next actions

1. Set up a disposable Neon branch and test credentials/session, then run authenticated route and full lifecycle integration tests.
2. Add close-trade and idempotency workflows with transactional trade/audit/balance persistence.
3. Add calculation-version and conversion provenance fields, and block cross-currency calculations until a trusted source is configured.
4. Implement a read-only historical reconciliation report with approval/audit flow; never auto-overwrite legacy results.
5. Remove build-time external font dependency using approved local/system fonts and confirm an offline production build.
6. Triage remaining lint errors and run controlled staging analytics/challenge regression tests before reconsidering the decision.
