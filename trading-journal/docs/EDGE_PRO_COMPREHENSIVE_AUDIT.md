# EdgePro Comprehensive Audit

**Audit date:** 2026-12-02  
**Scope:** Repository implementation under `trading-journal/`; static tracing of UI → API → persistence/calculation, plus repository validation commands. No production code, schemas, or migrations were changed. No live account or database was accessed.  
**Evidence convention:** “Verified” means the behavior is directly visible in the checked-in implementation. Data-dependent runtime behavior that requires an actual authenticated database/account is called out as unverified. File references below are repository relative.

### Repository and architecture established

The repository root contains the Amplify deployment configuration, a standalone `sanctuary2.md` mental-conditioning product brief, and the `trading-journal/` Next.js application. The app README is `trading-journal/README.md`; no root README was present. The app is Next.js 16 / React 19 / TypeScript, with authenticated Next route handlers, Neon Auth, Neon Postgres via `@neondatabase/serverless` tagged SQL (Drizzle is a dependency but the inspected trade/account persistence uses `src/lib/db/index.ts` SQL helpers), and a SQL schema plus migration scripts. Trader Notes uses S3-compatible storage; optional AI routes reference Groq, Gemini, and OpenAI environment keys. No broker/order execution or market/chart data integration was found. `amplify.yml` builds the app and writes selected environment variables to `.env.production`; deployed secret configuration and access policies were not inspected. The README describes Trader Notes and the main setup flow; it does not document the trading calculations or their assumptions.

## A. Executive summary

EdgePro is a substantial journal and trading workspace, not a complete trading operating system. It persists user-scoped trades and reviews, has account summaries, routines, editable playbooks, a configurable rule evaluator, and a prop-firm tracker. Trade entry and review are connected to authenticated APIs and Neon/Postgres. However, critical calculations treat a displayed Forex lot quantity like a raw price multiplier, and rule evaluation is not an execution gate: a `BLOCK` result is saved with the trade. Daily loss, drawdown, P&L, and portfolio figures are estimates with missing instrument/account-currency/cost/equity inputs. The challenge tracker is a manually entered projection tool, not a live link to actual journal trades or broker equity.

The core data is not yet sufficient for defensible strategy attribution or behavioral intelligence. ICT concepts are free-form strategy labels/confluences, rather than validated structured observations; there is no automated chart recognition. Reviews capture some execution quality and emotions, but there is no robust, evidence-backed recommendation loop. The discipline score in the rule engine is driven by a capped count of violations, while the review page has a distinct manually self-reported adherence rate. Neither constitutes a complete, outcome-independent plan-adherence measurement system.

**Assessment:** useful early-stage journaling/productivity workspace; not a financially reliable risk engine and not suitable as a sole control for live or prop-firm risk. Treat all risk and P&L readouts as unverified estimates until the correctness issues in P0 are addressed.

## B. Existing functionality inventory

| Feature | Status | Main evidence | Limitations | Recommended action |
|---|---|---|---|---|
| Authentication and dashboard routing | Implemented | `src/lib/auth/server.ts`, `src/proxy.ts`, authenticated route handlers | API auth is implemented per route; default cookie secret fallback is a placeholder and must never be used in production. Runtime deployment configuration was not inspected. | Fail closed at startup when production secrets/configuration are absent; audit all routes consistently. |
| Trade creation, listing, editing, deletion | Partially implemented | `src/components/trade-log/log-trade-dialog.tsx`; `src/app/api/trades/route.ts`; `src/app/api/trades/[id]/route.ts`; `src/lib/db/trades.ts` | Auth and user-scoped reads/updates exist, but POST inputs are not schema-validated; PATCH bypasses rule evaluation; POST saves BLOCK verdicts; entry and P&L math assumes generic price × quantity. No partial fills/exits. | Validate all trade inputs and model instrument-specific units, costs, and execution lifecycle. Enforce hard blocks atomically. |
| Trade journal and review | Partially implemented | `src/types/trade.ts`; `src/lib/db/schema.sql`; `src/components/trade-review/*`; `src/components/trade-log/*` | Captures entry/exit, SL/TP, quantity, strategy, market session/condition, confidence, notes, screenshots, confluences, emotions, mistake tags, review grade/rating and rule adherence. No planned stop/target, planned size/risk, actual fees breakdown, exit reason, partial exits, entry/exit timeframe, HTF bias, or normalized ICT checklist. Open/closed only. | Separate planned intent from fills/exits and normalize analytical classifications. |
| Dashboard/calendar/performance | Partially implemented | `src/components/dashboard/dashboard-view.tsx`; `src/lib/trade-calendar.ts`; `src/lib/db/accounts.ts` | P&L/win summaries and calendar are present. Monetary P&L depends on flawed trade inputs; calendar indexes by `openedAt`; account aggregation mixes currencies and current balance. No expectancy, profit factor by setup, confidence bounds, equity curve drawdown, or robust sample qualification. | Build analytics from validated closed-trade records and an explicit equity ledger; show counts and exclusions. |
| Pip and R display | Partially implemented; R is price-distance based | `src/lib/pips.ts`; `src/lib/db/trades.ts` mapper | Hardcoded/heuristic pip sizes; unsupported symbols default to “pts”; R divides raw price move by stop distance, ignoring costs, position size and partial exits. | Keep price R as an explicitly labeled estimate or calculate monetary realized R from initial risk and net realized P&L. |
| Rule engine / simulation | Partially implemented, materially unsafe as guardrail | `src/lib/services/rule-service.ts`; `src/app/api/rules/simulate/route.ts`; `src/app/api/trades/route.ts`; `src/components/rule-engine/*` | Evaluates configurable rules and records violations, but risk estimation is not instrument-aware, time/session metrics use UTC and approximations, several declared rule metrics are not extractable, and BLOCK is not enforced by POST. PATCH bypasses reevaluation. | Correct metrics, support explicit unknown state, and make hard blocks transactional with persistence. |
| Account risk summary | Informational estimate only | `src/lib/db/accounts.ts`; `src/lib/db/schema.sql` | Daily realized loss references account starting balance; drawdown uses static start-to-current decline, not equity/high-water mark; no open exposure, floating loss, deposit/withdrawal ledger, or currency conversion. | Add an account equity/event ledger and configurable rule semantics/time zone. |
| Prop-firm challenge tracker | Partially implemented manual model | `src/types/propfirm-tracker.ts`; `src/lib/propfirm-tracker.ts`; `src/components/propfirm-tracker/propfirm-challenge-dashboard.tsx`; `src/app/api/propfirms/*` | Custom phase fields persist, but scenario trades are separately entered as win/loss and risk %. No link to actual journal or broker; no firm timezone/reference semantics; no automatic phase/status transition; currency formatting is USD. Several rule fields (min days, max days, consistency, news, holding) are stored but not evaluated. | Treat as an explicit user-configured estimate until rule semantics and actual ledger integration are implemented. |
| Strategies/playbooks | Partially implemented, mostly user-authored | `src/lib/db/strategies.ts`; `src/components/edge/*`; `src/lib/db/schema.sql` | Strategy version, thesis, sessions, checklist, invalidation, refinements and target statistics are stored. `expectancyR`, `winRateTarget`, `profitFactor`, `sampleSize`, and `edgeScore` are editable profile fields, not computed from linked trades. | Link trades to immutable strategy versions and calculate actual results from recorded trades. |
| Plans and routine completion | Partially implemented | `src/lib/db/plans.ts`; `src/lib/routines.ts`; `src/app/api/routines/completions/route.ts`; `src/components/plan/*` | Supports written plans and checklists/routines. Daily preparation/market bias is not systematically captured alongside each trade or used to produce a discipline score. | Capture plan snapshot and checklist outcomes at execution; compare afterward. |
| Psychology / Sanctuary | Partially implemented, not trade-linked | `src/components/sanctuary/*`; `src/app/api/sanctuary/serenity/route.ts`; trade emotion fields in schema | Emotions can be attached to a trade and a wellness AI exists, but Serenity is generic conversational support and does not analyze persisted trade history. No diagnostic claim should be inferred. | Generate observable, sample-counted behavior summaries from trade/review records; keep generic AI clearly separate. |
| Trader Notes | Implemented as a connected productivity module | README; `src/components/trader-notes/*`; `src/app/api/notes/*`; `src/lib/db/notes.ts` | Documentation describes workspaces, docs, Markdown, comments, templates, attachments and read-only sharing. This supports documentation, not quantitative trading intelligence. | Maintain separately from journal analytics; verify sharing/attachment authorization in deployment QA. |
| Tests and automated QA | Not evident | `package.json`; repository file inventory | No test script or substantive unit/integration test suite was found. No migration or production database was exercised. | Introduce isolated calculation/unit tests and route/DB integration tests after P0 fixes. |

## C. Objective alignment matrix

| Product objective | Classification | Evidence and reason |
|---|---|---|
| Improve trading discipline | Partially supported | Rules, violations, routine completions, and self-reported followed-rules fields exist; BLOCK is not enforced on create and the numeric score is violation-count based. |
| Improve execution quality | Partially supported | Review grade/rating, mistake tags, and notes exist; no comparison against immutable planned execution parameters. |
| Enforce risk management | Not supported as a dependable control | Rules can return BLOCK but trade POST still persists it; Forex sizing/risk math lacks contract and conversion data. Account screens are informational. |
| Identify recurring mistakes | Partially supported | Review stats count user-entered mistake tags; no cost-in-R attribution, uncertainty/sample caveat, or validated recommendation loop. |
| Measure strategy performance | Not supported reliably | Strategy target metrics are manually stored; trade strategy is a text label and no defensible linked performance attribution is implemented. |
| Understand market behavior / ICT/SMC | Partially supported | Free-text category, market condition, session, and entry-confluence array allow manual labels; no structured validity, multi-timeframe observations, or chart-data detection. |
| Analyze psychological state | Partially supported | Entry/exit emotion strings and generic wellness AI exist; no longitudinal trade-outcome-linked behavioral analysis. |
| Find patterns in winning/losing trades | Partially supported | Basic summaries and self-tag counts exist; no statistically qualified multidimensional attribution, net-cost data, or uncertainty measures. |
| Track prop-firm challenges | Partially supported | Configurable phase settings and simulated trade ledger exist; challenge rules are incomplete and actual trade/equity data are not connected. |
| Provide objective evidence-based feedback | Not supported | No persisted-trade intelligence/recommendation service was found; generic AI is not a source of trade facts. |
| Distinguish profitable from well-executed trades | Partially supported | `followedRules` and review fields are separate from P&L, but system-generated discipline is weak and trade review does not define an objective scoring rubric. |
| Measure improvement over time | Not supported | No fixed-period strategy version comparison, out-of-sample evaluation, or baseline-to-follow-up actions are present. |

## D. Critical findings

### P0 — Block verdict does not block saving

`src/app/api/trades/route.ts` calls `RuleService.evaluateAndRecordTrade`, stores its verdict, then unconditionally calls `createTrade`. A `BLOCK` is transformed into `followedRules: "no"`, but the trade is persisted. The `/api/trades/[id]` PATCH handler calls `updateTrade` without rule evaluation. Therefore the engine is a warning/audit annotation, not a control that prevents trade entry or edits. The create path also records violations after creation in separate operations, so a record may exist without complete violation history.

### P0 — Forex lot risk and P&L calculations are dimensionally wrong

`src/components/trade-log/log-trade-dialog.tsx` labels quantity “lots” and defaults it to `0.1`, but estimates P&L as `(exit-entry) × quantity`. For EURUSD 0.10 standard lot, 1.1000 → 1.1010 should be about **+$10 USD before costs** (0.10 × 100,000 EUR × $0.001/EUR); the UI formula gives **+$0.0001**. `src/lib/services/rule-service.ts` estimates risk as `abs(entry-stop) × quantity`, without a contract size or conversion, so 1.1000 entry / 1.0900 stop / 0.10 lots gives $0.001 instead of about $100. This can understate a 1% risk breach by orders of magnitude. `src/components/rule-engine/simulation-tab.tsx` has inconsistent formulae: `estimatedRiskAmount` and `estimatedRiskPct` use different multipliers, and the percentage formula uses `priceDistance × quantity × 100 / balance`.

### P0 — account balances and daily loss do not represent equity/drawdown

`src/lib/db/accounts.ts` uses current balance minus starting balance for P&L, static starting-balance decline for drawdown, and closed P&L since database `date_trunc('day', NOW())` for daily loss. It does not include floating P&L, transaction costs separately, high-water equity, challenge timezone, deposits/withdrawals, or a balance-adjustment ledger. `computePortfolioSummary` sums balances across all accounts and selects the first currency as `primaryCurrency`, even when `currencies` contains multiple values. Such totals are not comparable money amounts.

### P0 — rule evaluation has unsafe/incorrect inputs and time windows

`estimateRiskPercent` defaults unknown risk to 1%, uses `quantity` as the lot multiplier, and does not validate directionality of stop/target. `trades_per_session` uses total daily trade count; `max_trades_per_day` counts all statuses; daily P&L query sums `pnl` rows by `opened_at` and UTC midnight, including any nonzero open-trade P&L. `require_plan_review` is hardcoded false, and configured consequences such as risk reduction are generally reported rather than applied. Multiple control metrics are approximations and can return misleading “ACCEPT”.

### P1 — challenge tracker is a projection, with incomplete rule semantics

The challenge model at `src/lib/propfirm-tracker.ts` applies user-entered percent risk to a synthetic balance and entered outcome R. Its daily limit uses a fixed starting-balance amount; the `end-of-day` peak updates only when a later trade date is encountered, so the final date’s peak can be omitted from current drawdown. Trailing and static interpretations may differ from a firm’s intraday equity rules. Challenge rows are independent of journal trades; tradesToPass and target win rate create an estimate, not observed probability. Min/max trading days, consistency, news, and holding rules are persisted but not incorporated in breach/status logic. Output currency is hardcoded to USD in the UI.

### P1 — journal schema cannot support full trade attribution

The `trades` table stores one `quantity`, one entry/exit, one stop/target, a single `pnl`, text strategy/session/condition, emotions and free-form arrays. It does not store account-currency net P&L provenance, initial risk amount snapshot, planned quantity/stop, costs by type, partial exits, higher-timeframe bias, entry timeframe, or normalized market-structure observations. Historical analytics cannot reconstruct these facts later.

### P1 — no server-side validation in trade create/update

`POST /api/trades` checks only several required fields and casts arbitrary JSON values with `Number()`. It accepts client-supplied `pnl`, `pnlPercentage`, `status`, timestamps, review values, and invalid combinations. `PATCH` passes the parsed body directly to `updateTrade`; ownership is scoped by user ID, but there is no Zod schema/domain validation. SQL constraints cover only a subset of fields. This permits inconsistent records and can corrupt balance aggregates.

### P1 — current-balance mutations are not a ledger

`createTrade`, `updateTrade`, and `deleteTrade` adjust `current_balance` by P&L deltas in CTEs, but account reset/edit endpoints can also set the current balance directly. There is no transaction/event model for deposits, withdrawals, fees, or corrections and no reconciliation path. Open-to-closed transitions and edited P&L rely on mutable trade rows. Balance and historical drawdown cannot be independently reconstructed.

### P2 — discipline and psychology scores are incomplete

`getComplianceStats` in `src/lib/db/rules.ts` computes `disciplineScore = clamp(100 - violationsThisWeek × 4, 35, 100)`. It is not normalized by trades or checklist opportunities, includes violations that may come from simulations, and bottoms at 35 even with many violations. Trade review separately counts only explicitly reviewed trades and “yes” self-reports, while the trade API defaults `followedRules` from the rule verdict. These measures are not a coherent independent discipline score. Emotion strings/tags are not linked to a safe, sample-aware analysis service.

### P2 — ICT/SMC capture is labels, not validated setup data

There is no implementation of market-structure or liquidity detection. `entry_confluences` is a free-form string array; strategy category is a string; market condition/session are one string each. The app cannot represent timeframe-specific BOS/CHOCH/MSS, liquidity target/sweep, FVG boundaries/mitigation, premium/discount range, or confirm whether a setup met an explicit playbook. UI labels must not be interpreted as automatic recognition.

### P2 — AI is not trade intelligence

Plan Copilot and Serenity routes use LLM providers/fallbacks (`src/app/api/plans/copilot/route.ts`, `src/app/api/sanctuary/serenity/route.ts`). No checked path showed persisted trade statistics being supplied to an intelligence service with auditable evidence/sample sizes. Serenity’s local fallback is generic. These features must not be presented as evidence-based trade recommendations.

### Technical validation results

- `npx tsc --noEmit`: **passed** (exit 0).
- `npm run lint`: **failed**, 156 errors and 210 warnings. Observed errors include explicit `any` in `src/app/api/trades/route.ts`, `react-hooks/set-state-in-effect` in account/dashboard/trade review views, `no-html-link-for-pages`, `no-explicit-any`, and numerous unused values. The complete command output is not embedded because it is very large; rerun for current exact locations.
- `npm run build`: **failed due to environment/network**, because Next could not fetch Inter and JetBrains Mono from Google Fonts. This does not establish a code compilation failure beyond the font fetch; a network-enabled or self-hosted-font build is needed to verify.
- Tests: `package.json` defines no test script, and repository scan found no substantive unit/integration test suite. No tests were run.
- Database/migrations: not run; no live database inspection or migration mutation was authorized/needed for this static audit.
- Workspace was already dirty at audit start: `src/components/edge/playbook-word-editor.tsx`, `strategy-detail.tsx`, and `strategy-view.tsx` were modified. Those edits were preserved and were not authored by this audit.

## E. Calculation validation report

### 1. Forex P&L and risk

For a standard-lot Forex position, approximate gross quote-currency P&L is:

`direction × (exit − entry) × lots × contract_size`

Then convert quote currency to account currency and subtract commission, spread/slippage and swap as applicable. For a standard FX lot, contract size is conventionally 100,000 base units, but instrument/broker specifications must be explicit. The implementation has only price × quantity and no instrument specification/conversion/cost model.

| Scenario | Independently expected (before costs) | Implemented/implication |
|---|---:|---|
| EURUSD, long 0.10 lot, 1.1000 → 1.1010 | +$10 | Trade dialog formula: +$0.0001. The submitted value becomes persisted P&L and updates account balance. |
| EURUSD, 0.10 lot, entry 1.1000, SL 1.0900, $10,000 balance | $100 risk, 1% | Rule service returns `0.0100 × 0.1 = 0.001` monetary units, or 0.00001% of balance; no FX contract or quote conversion. Guard can understate risk catastrophically. |
| EURJPY, account USD | Requires JPY/USD conversion + contract size | No conversion/account denomination logic exists. |
| USDJPY, 0.10 lot, 10-pip move | Approx. ¥1,000 converted to account currency (quote-side convention) | Pip helper uses 0.01 for any symbol containing “JPY”; no pip value or account currency conversion. |
| XAUUSD / CFDs / futures | Instrument-specific tick/contract value and account currency | Heuristic pip unit only; P&L and risk remain price × quantity. |

`calculatePipInfo` provides a price-distance display and planned distance-based ratio. `rMultiple` is signed price movement divided by entry-to-stop distance; it is not net monetary R when position size, partial exits, fees, slippage, or changing stops are considered. A breakeven/no-stop trade can yield missing R. API-supplied P&L can disagree with the displayed R.

### 2. Rule service estimate

Intended risk percent should be `planned monetary loss at stop / chosen reference equity × 100`, with contract value, conversion, costs, and defined reference balance/equity. Current estimate is `abs(entry-stop) × quantity / balance × 100`, rounded to 2 decimals, or a hardcoded 1% when fields are absent. This is neither a correct lot-based FX calculation nor a safe “unknown” result. It also uses absolute distance, so a stop placed on the wrong side still yields a positive risk estimate.

The simulation UI calculates the displayed estimated amount with a 100,000 multiplier when a symbol contains USD, but its displayed estimated risk percent uses `slDist × qty × 100 / balance`. For the example above, amount is $100 while percent is 0.0001%, not 1%. It therefore has an internal contradiction.

### 3. Challenge tracker independently checked logic

The tracker applies `riskAmount = balance × riskPercent / 100`; then outcome R derived from configurable TP1/TP2 portions; then P&L = risk amount × outcome R. This is internally coherent as a simplified simulation if the input R and outcome are trusted and risk is based on the current balance. It does not model actual fills, costs, floating equity, or daily per-firm reset/reference semantics.

Static drawdown is computed from starting balance; trailing uses highest simulated balance; EOD uses a separately updated peak on date changes. Since EOD peak is advanced only before processing a trade on a new date, the final day’s ending peak is not finalized. Daily breach is based on the sum of modeled P&L by the user-entered date, against a fixed starting-balance loss amount. It cannot determine a real intraday equity breach.

### 4. Account and portfolio summaries

`getUserTradingAccounts` counts only closed trades for win/loss metrics, which is appropriate for realized outcomes, and computes daily P&L from closed trades whose `closed_at` falls after database-local `date_trunc('day', NOW())`. The risk engine instead queries trade `opened_at` from UTC midnight. These are inconsistent day definitions. Static drawdown is `max(0, starting − current)` and misses peak-to-trough drawdown after profits. Portfolio summation across currencies is dimensionally invalid without an FX conversion policy.

### 5. Performance statistics

Available summaries mainly count wins/losses and sum input `pnl`. The review UI shows sample counts in some review cards, but no robust general analytics suite validates complete/closed status before all metrics. `buildMonthCalendar` classifies `pnl === 0` as breakeven; that is consistent for zero recorded P&L, but missing P&L is mapped to 0 by `mapTradeRow`, conflating missing with genuine breakeven. No profit factor/expectancy/equity drawdown implementation tied to validated net realized R was found. Small samples are not qualified with uncertainty intervals.

## F. Trading intelligence assessment

The application can store labels that could support future analysis, but currently does not close the loop from persisted trade evidence to validated recommendations. Review stats can show top mistake labels and compare average P&L for reviewed trades labeled “yes” versus “no/partial”; that is a descriptive slice, with no confounder control, P&L correctness guarantee, sample threshold, or uncertainty indicator. The app does not establish that a label caused an outcome.

The playbook refinement UI records hypotheses/refinements and sample count supplied by the user, but it does not automatically collect a fixed sample of linked trades, compare versions, or run out-of-sample validation. Recommendations should be withheld or labeled “insufficient data” until trade data, linkage, and sample quality are reliable.

## G. UX assessment

- The trade form supports instrument search, long/short, quantity, planned entry, entry/exit, stop/target, strategy, session, condition, confidence, notes, and screenshots. It is reasonably complete for basic logging, but calls the volume “lots” while the calculation treats it as raw units. The risk/P&L preview can therefore create false confidence.
- Planned and actual entry can be stored (`plannedEntry` and `entryPrice`), but planned stop, target, quantity, and risk are not distinct from actual values. “Planned trade” is encoded into notes using `[Unplanned]`, not a structured plan status.
- Risk warnings are shown through rule verdicts, but a BLOCK does not prevent save. No verified account-wide risk lock guarantees a user “may not take another trade.”
- The challenge screen exposes configurable inputs and status summaries, but simulated/projected rows and editable assumptions can look more authoritative than the data supports; currency display says USD.
- Visual hierarchy and responsive behavior were not exhaustively browser-tested. Existing `design-check/` screenshots cover authentication, not full trading workflows. Build could not complete because font network requests failed.

## H. Missing capabilities

1. Instrument catalog with quote/base currencies, contract/tick size, lot definition, pip value, margin rules and conversion source/timestamp.
2. Planned trade snapshots and separate fill/partial exit/cost events; immutable initial risk and net account-currency realized R.
3. Broker-independent balance/equity event ledger for deposits, withdrawals, corrections, realized and floating P&L.
4. Explicit firm-rule configuration for timezone, balance/equity references, intraday/EOD trailing semantics, reset, consistency, minimum/maximum days and phase transitions.
5. Normalized strategy version and setup/confluence taxonomy; timeframe-specific ICT/SMC manual observation fields with evidence links and no implied automation.
6. Evidence-based behavioral analytics with denominators, time windows, sample sizes, missing-data policy and actionable but non-causal phrasing.
7. Objective plan adherence scoring separate from profitability and based on explicit checklist criteria, with “not recorded” distinguished from “pass.”
8. Strategy expectancy/profit factor/MAE/MFE/drawdown analytics over validated net closed trades, sample-size warnings and out-of-sample period comparison.
9. Persisted follow-up actions and measurement of later adherence/performance.
10. Automated tests for domain math, input validation, user isolation, rule enforcement, and challenge edge cases.

## I. Prioritized improvement roadmap

### P0 — critical correctness, security, or financial-risk issues

| Recommendation | Problem / why | Evidence | Proposed solution and affected modules | Dependencies | Acceptance criteria / testing | Complexity |
|---|---|---|---|---|---|---|
| P0.1 Correct Forex/CFD P&L and risk units | Current “lots” math understates Forex P&L/risk by contract-size factors and can falsely pass risk rules. | Trade dialog, `pips.ts`, `rule-service.ts`, simulation tab formulas. | Define instrument specs and quantity unit; calculate gross/net P&L and stop risk with currency conversion; show estimate/missing-input status explicitly. Modules: trade types, instrument derivation, entry UI, rule service, persistence. | Instrument specs and account currency; conversion policy. | EURUSD 0.10 lot, 10 pip = $10 gross; JPY and non-USD account tests; unsupported instrument returns “cannot calculate,” never guessed; UI and API agree. | L |
| P0.2 Enforce hard rule verdicts atomically | BLOCK is only metadata and PATCH bypasses all rules. | Trade POST and `[id]` PATCH routes. | Re-evaluate and persist within one transaction/authoritative service; return 409/403 without creating trade on hard block; prevent edits from changing risk fields around guardrails. | Correct risk inputs and transaction support. | Tests prove blocked POST leaves no trade, balance, or partial violation mutation; allowed WARN behavior is explicit; PATCH checks ownership and rules. | M/L |
| P0.3 Replace estimated risk inputs and UTC assumptions in guardrails | Missing data defaults to 1%, wrong stop side is accepted, session count approximates daily count, UTC is hardcoded. | `rule-service.ts`. | Make unavailable metrics explicit and block/require review for configured critical unknowns; define each rule window/reference/timezone; implement actual per-session counts and consequence behavior. | Account/firm timezone and daily-loss semantics. | Boundary tests at exact thresholds, UTC date rollover, open/closed positions, wrong-side stop, missing specs, lock/cooldown expiry. | L |
| P0.4 Establish balance/equity ledger and currency-safe totals | Mutable balance field cannot explain adjustments; drawdown misses high-water equity; cross-currency sum is invalid. | `db/accounts.ts`, `db/trades.ts`, account schema. | Add append-only balance events/equity snapshots and currency-aware aggregation; define peak and floating-loss rules. Modules: accounts, trades, portfolio, schema/migrations. | Data migration/reconciliation plan; FX valuation convention. | Rebuild balance from events; deposits/withdrawals do not count as trading return; drawdown matches specified balance/equity model; mixed currencies never sum without conversion. | L |

### P1 — reliable trading journal and challenge tracking

| Recommendation | Problem / why | Evidence | Proposed solution and affected modules | Dependencies | Acceptance criteria / testing | Complexity |
|---|---|---|---|---|---|---|
| P1.1 Validate POST/PATCH with strict schemas | Client can submit contradictory/invalid financial and review values; partial updates bypass validation. | `/api/trades` routes and `db/trades.ts`. | Add strict schemas and domain validation; distinguish omitted, null and zero; use server-computed financial fields or clearly audited manual P&L mode. | Agreed manual/import workflows. | Invalid enums, NaN, negative quantity, impossible dates, wrong-side SL/TP, bad account ownership return 400/404 and never mutate balance. | M |
| P1.2 Model planned intent separately from fills/review | Current fields overwrite intent and cannot represent partials/costs or planned risk. | Trade type, schema, form. | Add plan snapshot and execution events; store commission, spread, swap, slippage and net result; retain setup evidence. | P0.1 instrument math. | Full/partial exit examples reconcile to net P&L and realized R; post-trade edits preserve plan snapshot. | L |
| P1.3 Make prop-firm tracker rules complete and auditable | Tracker stores but ignores several rule fields and is disconnected from trades; EOD peak edge case. | tracker types, calculator and UI/API. | Define firm-configurable reference balance/equity, timezone/reset, intraday/EOD/static/trailing models, consistency/day rules, phase transitions; label projections distinctly. | P0 ledger and time zone. | Table-driven rule tests match documented firm examples; selected phase/status and breach distances reconcile; EOD final day checked. | L |
| P1.4 Build test coverage around money and identity boundaries | No test script/suite found; major financial paths are unverified. | `package.json` and file inventory. | Add pure unit tests and isolated DB/API tests for auth ownership, calculations, transitions and migrations. | P0 domain functions. | CI runs deterministic tests; no live credentials/network required; scenarios from Part 13 are covered. | M/L |
| P1.5 Clear lint/build blockers and secure runtime configuration | Lint fails; production build cannot fetch remote fonts; auth uses placeholder fallback. | Validation results; `auth/server.ts`; layout font imports. | Resolve lint errors, self-host/bundle fonts or ensure reproducible build dependency, fail production startup on missing secret/config. | Build environment. | Lint clean under pinned versions; build succeeds offline; production startup fails safely without required auth secrets. | M |

### P2 — evidence-backed intelligence and performance improvement

| Recommendation | Problem / why | Evidence | Proposed solution and affected modules | Dependencies | Acceptance criteria / testing | Complexity |
|---|---|---|---|---|---|---|
| P2.1 Implement independent discipline measurement | Existing score is violation-count heuristic and review adherence is self-report. | `db/rules.ts`, trade-review stats, trade POST. | Define explicit criteria/opportunities, score only recorded behavior, exclude P&L, separate system-verified vs self-reported, expose denominator and missing data. | Structured plan/checklist snapshot. | Same adherence score for same checklist regardless of P&L; examples show profitable undisciplined and losing disciplined trades. | M |
| P2.2 Normalize setup and ICT/SMC annotations | Free-text tags cannot provide reliable comparisons or distinguish confluence presence from validity. | `entry_confluences`, strategy category/playbook. | Use versioned selectable manual observations by timeframe with optional chart evidence and a “verified by trader” provenance; no automated-detection claim. | Taxonomy design and migration. | Multiple concepts per trade, consistent definitions, performance filtered by sample count; UI clearly says manually recorded. | M/L |
| P2.3 Add statistically responsible performance attribution | No reliable expectancy, net R, confidence bounds or out-of-sample comparison. | Dashboard/calendar/review stats and strategy profile fields. | Compute from validated completed trades with sample size, breakeven/missing policy, period filters, bootstrap/appropriate uncertainty intervals, and descriptive/noncausal wording. | P0/P1 net R data. | Metrics match independent fixture; incomplete records excluded/count-disclosed; small samples flagged; no “edge proven” claim. | L |
| P2.4 Add behavioral pattern summaries and follow-up measurement | Mistake tags are counted but not linked to costs or later actions. | Trade review stats; emotion fields. | Report observable counts/time-window/outcome distributions in R with N, comparison baseline and uncertainty; let user set an action and measure next period. | P1 taxonomy and reliable R. | Recommendation references persisted records and evidence; insufficient-data state; no diagnosis or risk-increase advice. | L |

### P3 — advanced analytics and optional integrations

| Recommendation | Problem / why | Evidence | Proposed solution and affected modules | Dependencies | Acceptance criteria / testing | Complexity |
|---|---|---|---|---|---|---|
| P3.1 Strategy versioning and controlled validation | Current version/refinement metadata is not tied to measured trades. | `strategies` schema/refinement UI. | Immutable version snapshots, preregistered hypothesis, in-sample/out-of-sample windows, comparison and change log. | P1 strategy linking and P2 analytics. | A strategy edit cannot rewrite past attribution; validation report discloses sample and period. | L |
| P3.2 Optional broker/import integrations | Manual logging is friction-heavy and allows input errors. | No trading-broker integration found. | Add opt-in CSV/import adapters first, then broker integrations only with explicit scopes and reconciliation. | Stable trade/equity model and security review. | Idempotent imports; duplicate detection; source/provenance; user can reconcile or undo. | L |
| P3.3 Advanced risk exposure and research analytics | Correlation, simultaneous exposure, MAE/MFE and market regime analysis are absent. | Current schema has no positions/fills or market-data service. | Add only with appropriate data provenance, cost/time-zone model and clear estimates. | P0/P1 and optional market data. | Independent fixtures and explicit data-source/coverage metadata. | L |

## J. Final product assessment

1. **Is EdgePro currently a reliable trading journal?** Partially for manually recorded basic trades and reviews; not reliable for monetary P&L/risk where Forex lots are used because quantity units do not match calculation.
2. **Does it enforce meaningful risk management?** No. It evaluates rules and records violations, but a BLOCK does not prevent trade persistence, and the key risk math is not instrument-aware.
3. **Does it support ICT/SMC-based trade analysis?** Only manual free-form labels/confluences and playbook notes. It does not validate setups or detect chart concepts.
4. **Does it measure discipline independently of profitability?** Partly in concept, not dependably. Review rule adherence is separate from P&L, but it is self-reported and the engine score is a heuristic, not checklist-based.
5. **Does it analyse trading psychology using actual evidence?** It stores emotions and provides generic wellness chat; it does not produce trade-linked longitudinal psychology analytics.
6. **Does it identify recurring performance problems?** It can count reviewed mistake labels; it cannot reliably quantify their cost or distinguish signal from small-sample noise.
7. **Does it provide actionable and statistically responsible recommendations?** No evidence-backed persisted-trade recommendation system was found. Generic AI content is not trade-performance evidence.
8. **Is it suitable for serious daily trading use?** It may be used as a supplementary manual journal with independent broker/platform risk controls. It is not suitable as the source of truth for account risk, rule enforcement, or prop-firm breach avoidance.
9. **Five most important improvements:** (1) correct instrument-specific P&L/risk units; (2) make hard rule blocks authoritative and atomic; (3) create an equity/balance ledger with currency/time semantics; (4) strictly validate trade writes and separate plan from fills/costs; (5) complete challenge-rule semantics and link challenge state to actual trade/equity records.
10. **What should be implemented next?** Start with a documented instrument and account-currency calculation model, then write pure calculation fixtures for Forex majors, JPY, non-USD accounts, CFD/futures, costs, and unknown inputs. Use that verified domain layer to fix the rule evaluator and make blocked trade writes atomic. Keep all risk output explicitly unavailable when required specifications are missing.

**Conclusion:** EdgePro has useful journal foundations and connected modules, but the current financial calculations and non-enforced BLOCK verdict are release-blocking for any claim of dependable trading risk management. Build correctness, explicit provenance, and independently tested calculations before adding more analytics or AI recommendations.
