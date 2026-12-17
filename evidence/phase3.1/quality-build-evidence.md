# Phase 3.1 quality and deployment evidence (2026-12-15)

## Realized R
- Definition: realized R = net realized P&L (gross exit P&L minus all fees paid on the position) divided by the stored entry-time initial risk snapshot (stop-distance monetary risk in account currency plus entry fees). Legs/FX/balance at close are never used to recompute the denominator.
- Regression: `trading-journal/test/financial-audit.test.mjs` includes the lifecycle close regression: initial risk 102 (100 stop distance + 2 opening fee), net P&L 195 (200 gross - 5 total fees), realized R 1.91. Closed-at-creation record: risk 103, net P&L 197, realized R 1.91. The claimed 195/103=1.89 pairs P&L from one trade with risk from another.

## Multi-asset financial verification (unit + HTTP persistence)
- Unit: `trading-journal/test/multi-asset-financials.test.mjs` 5 tests pass (EURUSD, AAPL, NQ, ES, BTCUSD) covering multiplier, tick value, quantity, fees, risk/RR/notional/return/R.
- HTTP DB persistence (`multiasset-http-results.json`): all scenarios allPassed=true.
  - EURUSD: risk 102, risk% 1.02, RR 2, pnl 198, fees 2, R 1.94, account return 1.98%, notional exposure 110%.
  - AAPL: risk 55, risk% 0.55, RR 2, pnl 75, fees 5, R 1.36, return 0.75%, exposure 15%.
  - NQ: qty 2, risk 407 (5pt*20*2 + 7 fee), risk% 0.814, RR 3, pnl 993, R 2.44, return 1.986%, exposure 1600%.
  - BTCUSD: risk 110, risk% 1.1, RR 2, pnl 90, fees 10, R 0.82, return 0.9%, exposure 50%.

## Cleanup
- Script: `trading-journal/scripts/cleanup-e2e-phase3.mjs`; dry-run and apply evidence in `cleanup-dry-run.json`, `cleanup-apply.json`.
- Applied: 17 accounts, 26 trades, 1 rule set, 7 rules, 7 violations, 5 blocked attempts, 28 idempotency rows, 42 lifecycle events, 12 auth sessions removed. Post-flight remaining counts all 0.
- Preserved: 9 non-test trades and 2 non-test accounts before/after; historical FRXGBPUSD trade present; test user removed.

## Migrations / Neon
- Neon connectivity: `SELECT 1` -> 1.
- Migration 0015 and 0016 columns, constraints and index verified in `verify-migrations.json`.
- Historical FRXGBPUSD row unchanged: entry 1.123, stop 1.2, status closed, pnl 90, financial_status null.

## Unit tests / TypeScript / lint
- `node <each test file>`: 9 files, 88 tests, 0 failures (14 financial-audit, 14 forex-financials, 11 fx-conversion, 12 governance-policy, 5 multi-asset-financials, 3 split-sql-statements, 23 trade-financials, 2 trade-idempotency, 4 trade-submission-policy).
- `npx tsc --noEmit --incremental false`: exit 0.
- ESLint `src/components/trade-log/day-detail-panel.tsx`: exit 0 after fixing 2 errors (effect setState and anchor -> next/link). Changed backend/dialog files: 0 errors, 2 pre-existing `<img>` warnings in log-trade-dialog.tsx.

## Production build (isolated)
- Ran in `.tmp-build/trading-journal` copy with node_modules junction; running dev server left untouched (checked `/api/auth/ok` = 200 afterwards).
- Command: Next 16.4.2 `next build --webpack` with env loaded from `.env.local` (without --env-file in NODE_OPTIONS).
- Result: exit 0; compiled successfully; TypeScript finished; 50/50 static pages generated; 60+ routes listed. Build runner spawned workers under escalated permission.
- Non-fatal build logs: during prerender, `[neon-auth] Cookie validation error before getSession upstream call` on /api/market-data/oanda, /api/app-information, /api/fx/rate with `cookies()` prerender rejection. Build still completed.

## OANDA deployment status
- `.env.local` has no OANDA_* keys; live and historical OANDA verification remains BLOCKED (no fabricated results).

## Dev server
- `http://localhost:3001/api/auth/ok` returned 200 after isolated build.
