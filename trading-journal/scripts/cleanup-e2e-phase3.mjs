#!/usr/bin/env node
/**
 * Safe, ownership-checked cleanup for the Phase 3 E2E test user and its data.
 *
 * Dry-run (default):
 *   node --env-file=.env.local scripts/cleanup-e2e-phase3.mjs
 * Apply (requires explicit confirmation env var):
 *   E2E_CLEANUP_CONFIRM=DELETE_PHASE3_E2E_ONLY node --env-file=.env.local scripts/cleanup-e2e-phase3.mjs --apply
 *
 * Ownership invariants:
 *  - The Neon Auth user id AND email must both match the exact Phase 3 test identity.
 *  - Every account removed is owned by that test user; operations are additionally
 *    scoped by user_id/account ownership at every delete.
 *  - Deletion runs in one Neon transaction; any failed statement rolls everything back.
 *  - The genuine historical FRXGBPUSD trade must exist before and after.
 */
import { neon } from "@neondatabase/serverless";

const TEST_USER_ID = "6845e34b-d3df-46a8-a530-229d9f396493";
const TEST_EMAIL = "e2e.phase3.mxn5ig58@example.com";
const HISTORICAL_TRADE_ID = "db4dc1a7-2465-4c7c-8f0c-23e02c102865";
const CONFIRM_VALUE = "DELETE_PHASE3_E2E_ONLY";

const apply = process.argv.includes("--apply");
const sql = neon(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL);
if (!process.env.DATABASE_URL_UNPOOLED && !process.env.DATABASE_URL) {
  console.error("Missing DATABASE_URL / DATABASE_URL_UNPOOLED");
  process.exit(1);
}

const refuse = (message) => {
  console.error(`REFUSED: ${message}`);
  process.exit(1);
};

const first = async (text, params = []) => (await sql.query(text, params))[0];
const count = async (text, params = []) => Number((await first(text, params))?.n ?? 0);

// ---- Pre-flight ownership checks ----
const authUser = await sql.query(
  `SELECT id, email FROM neon_auth."user" WHERE id = $1`,
  [TEST_USER_ID],
);
if (authUser.length !== 1 || authUser[0].email !== TEST_EMAIL) {
  refuse("Phase 3 E2E auth user ownership check failed (id/email mismatch or user absent).");
}

const accounts = await sql.query(
  `SELECT a.id, a.name, a.user_id, u.email
   FROM trading_accounts a
   JOIN neon_auth."user" u ON u.id = a.user_id::uuid
   WHERE a.user_id = $1
   ORDER BY a.created_at`,
  [TEST_USER_ID],
);
if (accounts.some((a) => a.user_id !== TEST_USER_ID || a.email !== TEST_EMAIL)) {
  refuse("An account owned by the test user id has mismatched ownership metadata.");
}
const accountIds = accounts.map((a) => a.id);

const historicalBefore = await count(
  `SELECT count(*)::int AS n FROM trades WHERE id = $1 AND user_id <> $2`,
  [HISTORICAL_TRADE_ID, TEST_USER_ID],
);
if (historicalBefore !== 1) {
  refuse("Genuine historical FRXGBPUSD trade is missing or unexpectedly owned by test user.");
}

const otherAccountsUsingTestRules = await count(
  `SELECT count(*)::int AS n
   FROM trading_accounts
   WHERE current_rule_set_id IN (SELECT id FROM rule_sets WHERE user_id = $1)
     AND user_id <> $1`,
  [TEST_USER_ID],
);
if (otherAccountsUsingTestRules > 0) {
  refuse("A non-test account references a test-user rule set; refusing to delete.");
}

const nonTestTradesBefore = await count(
  `SELECT count(*)::int AS n FROM trades WHERE user_id <> $1`,
  [TEST_USER_ID],
);
const nonTestAccountsBefore = await count(
  `SELECT count(*)::int AS n FROM trading_accounts WHERE user_id <> $1`,
  [TEST_USER_ID],
);

const idsParam = accountIds;
const testUserParam = TEST_USER_ID;
const emailParam = TEST_EMAIL;

const summary = {
  testUserId: TEST_USER_ID,
  testEmail: TEST_EMAIL,
  accounts: accounts.map((a) => ({ id: a.id, name: a.name })),
  counts: {
    trading_accounts: accountIds.length,
    trades: await count(`SELECT count(*)::int AS n FROM trades WHERE user_id = $1`, [testUserParam]),
    rule_sets: await count(`SELECT count(*)::int AS n FROM rule_sets WHERE user_id = $1`, [testUserParam]),
    rules: await count(
      `SELECT count(*)::int AS n FROM rules WHERE rule_set_id IN (SELECT id FROM rule_sets WHERE user_id = $1)`,
      [testUserParam],
    ),
    rule_violations: await count(`SELECT count(*)::int AS n FROM rule_violations WHERE user_id = $1`, [testUserParam]),
    blocked_trade_attempts: await count(`SELECT count(*)::int AS n FROM blocked_trade_attempts WHERE user_id = $1`, [testUserParam]),
    trade_idempotency: await count(`SELECT count(*)::int AS n FROM trade_idempotency WHERE user_id = $1`, [testUserParam]),
    trade_lifecycle_events: await count(`SELECT count(*)::int AS n FROM trade_lifecycle_events WHERE user_id = $1`, [testUserParam]),
    rule_simulations: await count(`SELECT count(*)::int AS n FROM rule_simulations WHERE user_id = $1`, [testUserParam]),
    trading_plans: await count(`SELECT count(*)::int AS n FROM trading_plans WHERE user_id = $1`, [testUserParam]),
    strategies: await count(`SELECT count(*)::int AS n FROM strategies WHERE user_id = $1`, [testUserParam]),
    neon_auth_sessions: await count(`SELECT count(*)::int AS n FROM neon_auth.session WHERE "userId" = $1`, [testUserParam]),
    neon_auth_accounts: await count(`SELECT count(*)::int AS n FROM neon_auth.account WHERE "userId" = $1`, [testUserParam]),
    neon_auth_members: await count(`SELECT count(*)::int AS n FROM neon_auth.member WHERE "userId" = $1`, [testUserParam]),
  },
};

if (!apply) {
  console.log(JSON.stringify({ mode: "dry-run", action: "no changes", ...summary }, null, 2));
  process.exit(0);
}

if (process.env.E2E_CLEANUP_CONFIRM !== CONFIRM_VALUE) {
  refuse(`Set E2E_CLEANUP_CONFIRM=${CONFIRM_VALUE} to apply deletion.`);
}

// ---- Single transactional cleanup ----
// Each delete is scoped to the test user id; account-scoped tables also match
// the pre-flight test-user account ids. Neon HTTP transaction executes all
// statements atomically; any guard failure rolls every delete back.
const tx = [
  // In-transaction ownership guards. The divisor is derived from live table
  // state so PostgreSQL cannot constant-fold a division error; a failed guard
  // raises and rolls back the whole transaction.
  sql.query(
    `SELECT 1 / (SELECT count(*)::int FROM neon_auth."user" WHERE id = $1 AND email = $2) AS guard`,
    [TEST_USER_ID, TEST_EMAIL],
  ),
  sql.query(
    `SELECT 1 / (CASE
       WHEN (SELECT count(*) FROM trading_accounts
             WHERE current_rule_set_id IN (SELECT id FROM rule_sets WHERE user_id = $1)
               AND user_id <> $1) = 0 THEN 1
       ELSE 0 END) AS guard`,
    [TEST_USER_ID],
  ),
  sql.query(
    `DELETE FROM rule_violations
     WHERE user_id = $1 OR account_id = ANY($2::uuid[])
        OR trade_id IN (SELECT id FROM trades WHERE user_id = $1)
     RETURNING id`,
    [TEST_USER_ID, idsParam],
  ),
  sql.query(
    `DELETE FROM trade_lifecycle_events
     WHERE user_id = $1 OR account_id = ANY($2::uuid[])
     RETURNING id`,
    [TEST_USER_ID, idsParam],
  ),
  sql.query(
    `DELETE FROM trade_idempotency
     WHERE user_id = $1 OR account_id = ANY($2::uuid[])
     RETURNING 1 AS deleted`,
    [TEST_USER_ID, idsParam],
  ),
  sql.query(
    `DELETE FROM blocked_trade_attempts
     WHERE user_id = $1 OR account_id = ANY($2::uuid[])
     RETURNING id`,
    [TEST_USER_ID, idsParam],
  ),
  sql.query(
    `DELETE FROM trades
     WHERE user_id = $1 OR account_id = ANY($2::uuid[])
     RETURNING id`,
    [TEST_USER_ID, idsParam],
  ),
  sql.query(
    `DELETE FROM rule_simulations WHERE user_id = $1 OR account_id = ANY($2::uuid[]) RETURNING id`,
    [TEST_USER_ID, idsParam],
  ),
  sql.query(
    `DELETE FROM trading_plans WHERE user_id = $1 OR account_id = ANY($2::uuid[]) RETURNING id`,
    [TEST_USER_ID, idsParam],
  ),
  sql.query(
    `DELETE FROM strategies WHERE user_id = $1 OR account_id = ANY($2::uuid[]) RETURNING id`,
    [TEST_USER_ID, idsParam],
  ),
  sql.query(
    `DELETE FROM rules
     WHERE rule_set_id IN (SELECT id FROM rule_sets WHERE user_id = $1)
     RETURNING id`,
    [TEST_USER_ID],
  ),
  sql.query(`DELETE FROM rule_sets WHERE user_id = $1 RETURNING id`, [TEST_USER_ID]),
  sql.query(`DELETE FROM trading_accounts WHERE user_id = $1 RETURNING id`, [TEST_USER_ID]),
  sql.query(
    `DELETE FROM plan_chat_messages
     WHERE session_id IN (SELECT id FROM plan_chat_sessions WHERE user_id = $1)
     RETURNING id`,
    [TEST_USER_ID],
  ),
  sql.query(`DELETE FROM plan_chat_sessions WHERE user_id = $1 RETURNING id`, [TEST_USER_ID]),
  sql.query(
    `DELETE FROM note_attachments
     WHERE document_id IN (
       SELECT d.id FROM note_documents d
       JOIN note_workspaces w ON w.id = d.workspace_id
       WHERE w.user_id = $1
     ) RETURNING 1 AS deleted`,
    [TEST_USER_ID],
  ),
  sql.query(
    `DELETE FROM note_comments
     WHERE user_id = $1
        OR document_id IN (
          SELECT d.id FROM note_documents d
          JOIN note_workspaces w ON w.id = d.workspace_id
          WHERE w.user_id = $1
        ) RETURNING id`,
    [TEST_USER_ID],
  ),
  sql.query(
    `DELETE FROM note_documents
     WHERE workspace_id IN (SELECT id FROM note_workspaces WHERE user_id = $1)
     RETURNING id`,
    [TEST_USER_ID],
  ),
  sql.query(`DELETE FROM note_media WHERE user_id = $1 RETURNING 1 AS deleted`, [TEST_USER_ID]),
  sql.query(`DELETE FROM note_workspaces WHERE user_id = $1 RETURNING id`, [TEST_USER_ID]),
  sql.query(`DELETE FROM propfirms WHERE user_id = $1 RETURNING id`, [TEST_USER_ID]),
  sql.query(`DELETE FROM routine_completions WHERE user_id = $1 RETURNING id`, [TEST_USER_ID]),
  sql.query(`DELETE FROM legal_acceptances WHERE user_id = $1 RETURNING id`, [TEST_USER_ID]),
  sql.query(
    `DELETE FROM feedback_submissions WHERE user_id = $1 OR email = $2 RETURNING id`,
    [TEST_USER_ID, TEST_EMAIL],
  ),
  sql.query(`DELETE FROM user_profile_settings WHERE user_id = $1 RETURNING user_id AS id`, [TEST_USER_ID]),
  sql.query(`DELETE FROM users WHERE id = $1 OR email = $2 RETURNING id`, [TEST_USER_ID, TEST_EMAIL]),
  sql.query(`DELETE FROM neon_auth.member WHERE "userId" = $1 RETURNING id`, [TEST_USER_ID]),
  sql.query(`DELETE FROM neon_auth.session WHERE "userId" = $1 RETURNING id`, [TEST_USER_ID]),
  sql.query(`DELETE FROM neon_auth.account WHERE "userId" = $1 RETURNING id`, [TEST_USER_ID]),
  sql.query(`DELETE FROM neon_auth.invitation WHERE email = $1 RETURNING id`, [TEST_EMAIL]),
  sql.query(
    `DELETE FROM neon_auth."user" WHERE id = $1 AND email = $2 RETURNING id`,
    [TEST_USER_ID, TEST_EMAIL],
  ),
];

let results;
try {
  results = await sql.transaction(tx);
} catch (error) {
  console.error("Cleanup transaction failed and was rolled back:");
  console.error(error);
  process.exit(1);
}
const deleted = {};
for (const [i, result] of results.entries()) {
  if (i < 2) continue; // guard selects
  deleted[`statement_${i}`] = Array.isArray(result) ? result.length : 0;
}

// ---- Post-flight verification ----
const remaining = {
  auth_user: await count(`SELECT count(*)::int AS n FROM neon_auth."user" WHERE id = $1`, [TEST_USER_ID]),
  trading_accounts: await count(`SELECT count(*)::int AS n FROM trading_accounts WHERE user_id = $1`, [TEST_USER_ID]),
  trades: await count(`SELECT count(*)::int AS n FROM trades WHERE user_id = $1`, [TEST_USER_ID]),
  rule_sets: await count(`SELECT count(*)::int AS n FROM rule_sets WHERE user_id = $1`, [TEST_USER_ID]),
  rule_violations: await count(`SELECT count(*)::int AS n FROM rule_violations WHERE user_id = $1`, [TEST_USER_ID]),
  blocked_trade_attempts: await count(`SELECT count(*)::int AS n FROM blocked_trade_attempts WHERE user_id = $1`, [TEST_USER_ID]),
  trade_idempotency: await count(`SELECT count(*)::int AS n FROM trade_idempotency WHERE user_id = $1`, [TEST_USER_ID]),
  trade_lifecycle_events: await count(`SELECT count(*)::int AS n FROM trade_lifecycle_events WHERE user_id = $1`, [TEST_USER_ID]),
  neon_auth_sessions: await count(`SELECT count(*)::int AS n FROM neon_auth.session WHERE "userId" = $1`, [TEST_USER_ID]),
};
const historicalAfter = await count(
  `SELECT count(*)::int AS n FROM trades WHERE id = $1 AND user_id <> $2`,
  [HISTORICAL_TRADE_ID, TEST_USER_ID],
);
const nonTestTradesAfter = await count(`SELECT count(*)::int AS n FROM trades WHERE user_id <> $1`, [TEST_USER_ID]);
const nonTestAccountsAfter = await count(`SELECT count(*)::int AS n FROM trading_accounts WHERE user_id <> $1`, [TEST_USER_ID]);
const preserved =
  historicalAfter === 1
  && nonTestTradesAfter === nonTestTradesBefore
  && nonTestAccountsAfter === nonTestAccountsBefore;

console.log(JSON.stringify({
  mode: "apply",
  ...summary,
  deletedRowsByStatement: deleted,
  remaining,
  genuineDataPreserved: preserved,
  nonTestTradesBefore,
  nonTestTradesAfter,
  nonTestAccountsBefore,
  nonTestAccountsAfter,
  historicalTradePresentAfter: historicalAfter === 1,
}, null, 2));

if (Object.values(remaining).some((n) => n !== 0) || !preserved) {
  console.error("POST-FLIGHT VERIFICATION FAILED");
  process.exit(1);
}
