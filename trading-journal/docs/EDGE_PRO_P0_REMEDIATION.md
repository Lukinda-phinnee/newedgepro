# EDGEPro P0 Remediation: Forex Financials and Rule Enforcement

## Scope and status

This change addresses the audited P0 defects in Forex risk/P&L calculations and trade submission after a `BLOCK` verdict. It keeps the current Next.js, rule service, Postgres, and trade API structure. It does not place trades or use brokerage credentials.

## Original defects and root causes

- Forex P&L/risk was calculated in multiple places with incompatible assumptions about quantity, price movement, pip value, and account currency. The trade API also accepted client-supplied P&L and had a fallback calculation that could persist inconsistent results.
- Trade rule evaluation occurred before persistence, but a `BLOCK` was not authoritatively rejected by the create path. A direct API request could therefore persist a blocked intent, and independent evaluation/persistence allowed stale concurrent decisions.
- No verified instrument-specification or live FX-conversion service exists in the inspected application. Treating a missing conversion as USD or as a pip conversion would invent financial data.

## Files changed

- `src/lib/forex-financials.mjs` and `.d.mts`: shared fixed-point Forex financial calculations and types.
- `src/lib/trade-submission-policy.mjs` and `.d.mts`: persistence disposition for `ACCEPT`, `WARN`, `BLOCK`, and unknown verdicts.
- `src/lib/services/rule-service.ts`, `src/types/rules.ts`: risk-rule calculation and fail-closed guardrail evaluation.
- `src/app/api/trades/route.ts`, `src/app/api/trades/[id]/route.ts`: strict input validation, server-side financial calculation, rule enforcement, and constrained edits.
- `src/lib/db/trades.ts`, `src/lib/db/accounts.ts`, `src/lib/db/schema.sql`, `src/types/account.ts`, `src/types/trade.ts`: atomic account-version reservation, persisted financial inputs, and schema changes.
- `migrations/0013_trade_financial_specs.sql`: deployment migration for financial fields and account submission versions/rule invalidation triggers.
- `src/components/trade-log/log-trade-dialog.tsx`, `trade-table-view.tsx`, `src/components/rule-engine/simulation-tab.tsx`: shared calculations/preflight and no client P&L authority.
- `test/forex-financials.test.mjs`, `test/trade-submission-policy.test.mjs`, `package.json`: automated tests and `npm test` script.

Existing user edits in the three EDGE strategy component files were preserved.

## Calculation formulas and assumptions

All prices, quantities, rates, and monetary inputs are parsed into a fixed-point `BigInt` decimal representation (12 decimal places for intermediate operations), avoiding binary floating-point arithmetic in the core calculations.

- Units = lots × contract size.
- Risk in quote currency = |entry price − stop price| × units.
- Risk in account currency = risk in quote currency × quote-to-account conversion at the stop reference price + account-currency fees; the returned risk is rounded upward to cents so risk is not understated.
- Gross P&L in quote currency = signed price movement × units (`exit − entry` for long, `entry − exit` for short).
- Net P&L in account currency = converted gross P&L at the exit reference price − fees; net P&L is rounded to cents.
- Notional = entry price × units, converted to account currency. Risk percentage is calculated against positive account balance.

The API currently treats a Forex lot as 100,000 base-currency units. The pure calculation service accepts other contract sizes, which are persisted, but the API does not accept an untrusted client-supplied contract specification. JPY pairs use their actual quote price movement and conversion, not a fixed USD pip value. Supported currencies are USD, EUR, GBP, JPY, CHF, CAD, AUD, and NZD. If account currency is the pair's quote currency, conversion is 1; if it is the pair's base currency, conversion is derived inversely from the reference price. Other crosses require a quote-to-account rate. Because EdgePro has no trusted server-side rate source, the application UI and API now refuse to calculate or persist Forex P&L for those account/pair combinations. The low-level shared calculation function can accept an explicit rate for controlled tests or future trusted callers, but the application does not accept a user-entered rate as authoritative.

Spread is only reflected to the extent it is embedded in the submitted entry/exit prices; the application does not calculate it separately; fees/commission are supplied as a nonnegative account-currency amount and deducted once. Partial exits are not represented by the current trade model and are not implemented. For unsupported/non-Forex instruments, the API requires a broker-statement gross P&L and deducts fees; it does not infer contract size or point value.

## Rule enforcement workflow

1. Authenticate and scope the account to the session user.
2. Validate a strict request shape; clients cannot submit P&L, P&L percentage, status, or rule verdict as authority.
3. Evaluate active rule set and account guardrails server-side. A missing active per-trade risk rule, unknown required risk conversion, missing rules, or unknown verdict fails closed.
4. `BLOCK` writes an audit entry to `rule_violations` with `tradeId = null`, `attemptStatus = BLOCKED`, and attempted trade metadata, then returns HTTP 409. It creates no `trades` row and does not mutate account balance. Failure to write that audit log returns HTTP 503 and still does not create a trade.
5. `ACCEPT`/`WARN` proceeds through a compare-and-swap account version update and trade insert in one SQL statement. Rule/account changes increment that version via update operations/triggers; only one concurrent submission based on the same account version can reserve it. A stale submission receives HTTP 409 and must be evaluated again.
6. Warnings that are accepted are linked to the created trade in the violation log. Ownership constraints remain on read/update paths. Financial trade fields cannot be changed through the review PATCH route.

Blocked attempts are recorded as `rule_violations` audit metadata, not as a new blocked-trade entity. Performance and position queries built from `trades` therefore do not count blocked attempts as executions/open positions/realized P&L. Existing discipline rules may count the associated violation, intentionally.

## Automated test cases and results

`npm test` passed **16/16** tests. Expected answers are calculated independently in test cases from units × price movement × explicit conversion, then compared with the service.

Coverage includes EUR/USD; GBP/USD; USD/JPY; EUR/JPY with conversion; EUR/GBP with inverse conversion; non-USD accounts; different lots/contracts and stop distances; long/short; winning/losing P&L; fee deduction; precision; upward risk rounding; missing/invalid currencies, symbols, conversion and contract inputs; and `ACCEPT`/`WARN`/`BLOCK`/unknown persistence dispositions.

The rule test exercises the persistence policy helper, not a live HTTP/database integration. Authenticated API bypass, concurrent SQL submissions, multiple rule interactions, daily loss/drawdown/trade-count/streak behavior, and actual audit-query exclusion do not have isolated integration tests in this repository change. Their implementation was reviewed, but they are not claimed as independently proven by automated tests.

## Validation and regression results

- `npx tsc --noEmit`: passed.
- `npm test`: passed, 16 tests.
- `npm run lint`: failed with 155 errors and 210 warnings across the repository. Errors are reported in multiple unrelated files; the changed trade dialog also has four lint errors (effect state update, declaration ordering, and render-local component) that were not changed as part of this financial remediation. No lint rules were disabled. Because no clean pre-change lint run was available, those findings cannot be conclusively labeled pre-existing.
- `npm run build`: failed because Next.js could not fetch Inter and JetBrains Mono from `fonts.googleapis.com` in this network-restricted environment. The build is not reported as passing.
- Database migration: not applied; no database connection or migration execution was available. SQL changes were reviewed but not validated against a running Postgres instance.
- Existing trade creation/edit/review paths were inspected and typechecked, but dashboard, challenge, strategy analytics, and report regressions were not verified end-to-end. Historical stored P&L is not recalculated by this migration.

## Remaining limitations and outstanding risks

- A trusted instrument catalog and server-side FX conversion feed are needed before risk can safely support quote currencies unrelated to the account currency. Such attempts block today.
- API Forex positions use the standard 100,000-unit lot. A trusted contract-size configuration is needed for brokers/instruments with nonstandard contracts.
- Manual non-Forex gross P&L relies on the user transcribing a broker statement accurately; cross-currency Forex is blocked until a trusted rate source exists.
- Existing trades keep their stored P&L. The migration's default contract size records a conventional standard-lot assumption for legacy rows; it does not prove those historical values/specifications were correct. Historical reports may retain old calculation errors until a separately reviewed reconciliation is performed.
- Daily-loss guardrails conservatively block when open positions make the daily metric unavailable; account drawdown still relies on the existing balance/high-water assumptions and is not a broker-equity feed.
- Blocked submissions use violation metadata rather than a first-class attempt table/status column. This keeps them out of `trades` analytics but limits querying attempted-trade history as a dedicated entity.
- Full release confidence still requires applying migration 0013 in staging, DB/API concurrency integration tests, and a build in an environment with the configured fonts available.

## Release answers

- **Forex risk mathematically correct?** The shared formula is dimensionally correct for supported standard Forex pairs and the stated contract/conversion assumptions. Unknown required risk conversions block. Market-data and broker-spec accuracy are not independently verified.
- **P&L mathematically correct?** Yes for supported pairs with accurate execution prices, standard contract size, account-currency fees, and required conversion. Other instruments require manual broker gross P&L.
- **Unsupported configurations safe?** They return an explicit validation error or cause a fail-closed rule block; no invented pip/conversion value is used.
- **Can API bypass BLOCK?** The trade POST route rejects BLOCK before the trade insert; versioned compare-and-swap rejects stale decisions. This is code-reviewed and policy-unit-tested, but awaits database-backed integration verification.
- **Can blocked attempts be audited without contaminating actual statistics?** Yes: stored with null trade ID in `rule_violations`, never in `trades`. Dedicated attempt-history UI/table is not present.
- **Are critical workflows tested?** Calculation and verdict-policy unit coverage passes. End-to-end API/database, concurrency, broader rule metrics, and analytics regressions remain unverified.
- **Ready for next development phase?** Ready for staging/integration hardening, not a production release sign-off. Apply/verify migration and add trusted conversion/spec sources and route/database integration tests first.

