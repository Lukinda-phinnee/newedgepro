# EDGE PRO — Milestone A: Trade Lifecycle & Transaction Integrity

## A. Executive summary

**Status: NOT COMPLETE.** This work adds a dedicated, authenticated open-trade close route, close request idempotency storage, a server-calculated Forex result, and a compact close form in the trade detail dialog. The close persistence path uses one SQL statement so the idempotency record, locked trade, account balance/version, lifecycle event, and replay response succeed or fail together.

Milestone A is not ready because trade creation is not yet idempotent; WARN and BLOCK audit writes remain outside the trade creation transaction; BLOCK attempts are not yet written to the new separate attempt table; and authenticated Neon-compatible integration/concurrency tests were not run. No claim of full transaction integrity or release readiness is made.

## B. Architecture changes

- Added `POST /api/trades/[id]/close`, which authenticates the caller, scopes trade lookup by user, validates the request and idempotency key, verifies supported Forex/account currency, and calculates P&L using `src/lib/forex-financials.mjs`.
- Added a close form in the existing trade details dialog. It reuses a key when retrying the same payload, disables repeat submission while a request is running, displays server errors, and updates the journal and account context after success.
- Added a shared canonical payload hash/key validator. The creation route has not yet been connected to this mechanism.
- Added provenance fields to the schema/migration and row mapper. New close requests record formula version, input snapshot, account currency, conversion method, and timestamp. The conversion is only the shared engine’s pair-implied identity/inverse conversion when account currency equals pair quote/base; other conversions fail closed.
- The `@neondatabase/serverless` HTTP driver supports fixed-array transaction batches rather than interactive conditional transactions. The close operation therefore uses a single data-modifying SQL statement with CTEs and row locking. Creation and rule-audit paths have not yet been migrated to an equivalent atomic statement.

## C. Database changes

Migration `0014_trade_lifecycle_integrity.sql` and matching schema changes add:

- `trades.calculation_version`, `account_currency`, `calculation_inputs`, `conversion_source`, and `conversion_timestamp`.
- `trade_idempotency`, keyed by user, account, operation, and idempotency key, with request hash and stored response fields.
- `blocked_trade_attempts` and optional `rule_violations.blocked_attempt_id` linkage.
- `trade_lifecycle_events` for CREATED, OPENED, and CLOSED lifecycle records.

The migration was not executed against a disposable database in this run. Idempotency records currently have no time-based expiry; the intended policy is retention while the owning account exists, with account deletion cascading records. That policy still needs product/database review and integration verification.

## D. Idempotency

- Close requests require `Idempotency-Key` (8–128 safe ASCII characters) and hash normalized `{ tradeId, exitPrice, fees }` input.
- Identical stored close requests replay the original response; a different payload with the same key returns 409.
- The unique database scope prevents two close operations with the same key from both claiming it. The trade row is locked and status must still be open before account balance changes.
- Independent attempts to close an already-closed trade are rejected. The account version is checked as part of the atomic close update.
- Trade creation still has no enforced idempotency key or replay handling. Creation duplicate/concurrent retry requirements remain unmet.

## E. Trade lifecycle

The UI presents existing `open` versus `closed` status and now supports closing an open record through the dedicated endpoint. The close transition persists exit price, realized P&L, accumulated fees, close timestamp, provenance, account balance/version, lifecycle event, and idempotent response in one SQL statement.

Blocked attempts are still handled by the existing rule service and are not yet persisted to `blocked_trade_attempts`. They remain separate from real trades in the existing route behavior, but atomic blocked evidence is not implemented. Trade creation lifecycle events are also not yet wired.

## F. Financial integrity

Close P&L is calculated on the server with the shared fixed-point Forex engine, using the trade’s stored entry, direction, quantity, contract size, stored opening fees, and submitted additional closing fees. The client cannot supply P&L or a conversion rate. Unsupported instruments or account-currency conversions return a 422 response. Historical trade P&L is not modified.

The current create route still accepts the existing broker-statement manual gross-P&L path for unsupported instruments. That behavior requires separate policy review because the milestone prohibits client-authoritative P&L. Newly created records are not yet consistently saving calculation provenance.

## G. Audit integrity

The close lifecycle event is part of the same SQL statement as the financial mutation. For create requests, WARN violations are still written after `createTrade` in separate statements and failures are logged rather than rolling back the trade. BLOCK violations and lock/cooldown effects are also written through separate calls, and the new blocked-attempt table is not used. These are release-blocking gaps.

## H. Testing evidence

| Check | Result | Layer |
|---|---|---|
| `npx tsc --noEmit` | Passed | TypeScript |
| `npm test` | Passed, 23 tests | Unit tests, including canonical key/hash helpers and Forex fixed-point tests |
| `git diff --check` | Passed; Git printed line-ending normalization warnings for existing changed files | Diff hygiene |
| Focused ESLint | Failed on the existing `setTrades(initialTrades)` effect in `trade-log-view.tsx` (`react-hooks/set-state-in-effect`). The close route, trade database code, and close dialog/table files had no reported focused lint issues. | ESLint |
| Full `npm run lint` | Failed with 152 errors and 206 warnings across the repository, including existing effect-state, navigation, and unsafe-function diagnostics | ESLint |
| `npm run build` | Failed because build could not fetch Inter and JetBrains Mono from Google Fonts | Production build |
| Migration against disposable DB | Not run | Database |
| Authenticated HTTP integration against Neon-compatible DB | Not run; no approved disposable DB environment was available | Integration |
| Create/close concurrent final-state checks | Not run | Concurrency |

No SQL-only check is represented as authenticated integration evidence. The complete required integration scenarios remain outstanding.

## I. Remaining risks

1. Implement create idempotency, replay/conflict semantics, and stale-version-safe retry.
2. Move accepted-trade warning audit writes into atomic creation and persist BLOCK attempt plus violations atomically, including any lock/cooldown state changes.
3. Verify the close statement and migration against a disposable Neon-compatible database, including real concurrent HTTP requests and final balance/row counts.
4. Add authenticated route tests for ownership, create/WARN/BLOCK, close, replay/conflict, and account/journal summaries.
5. Reconcile unsupported-instrument manual P&L with product policy and ensure create provenance is complete.
6. Complete full lint, focused lint, migration tests, and production build when Google Fonts access is available; no typography changes were made.
7. Historical P&L has not been reconciled or certified.

## J. Git status

This milestone did not reset or revert existing work. The pre-existing edits in `src/components/edge/playbook-word-editor.tsx`, `strategy-detail.tsx`, and `strategy-view.tsx` remain in the working tree. Other P0/staging changes were already present when this milestone began and are preserved. The current working tree includes those existing changes plus this milestone’s migration/schema, shared key/hash helper and tests, close route, close database operation, and close UI work. Review `git status --short` for the complete current list; this report does not claim every listed file originated in Milestone A.
