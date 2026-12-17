import "server-only";
import { sql } from "@/lib/db";
import type { ExecutionGrade, FollowedRules, ReviewStatus, Trade, TradeSide, TradeStatus } from "@/types/trade";
import {
  buildTradeListPagination,
  buildTradeListSql,
  parseTradeListQuery,
  type TradeListPagination,
  type TradeListQuery,
} from "@/lib/trade-list-query.mjs";

export function mapTradeRow(row: Record<string, unknown>): Trade {
  const pnl = Number(row.pnl) || 0;
  const pnlPercentage = Number(row.pnl_percentage) || 0;
  const entryPrice = Number(row.entry_price) || 0;
  const exitPrice = row.exit_price !== null && row.exit_price !== undefined ? Number(row.exit_price) : null;
  const quantity = Number(row.quantity) || 1;
  const side = (row.side as TradeSide) || "long";
  const stopLoss = row.stop_loss !== null && row.stop_loss !== undefined ? Number(row.stop_loss) : null;
  const takeProfit = row.take_profit !== null && row.take_profit !== undefined ? Number(row.take_profit) : null;

  const plannedEntry = row.planned_entry !== null && row.planned_entry !== undefined ? Number(row.planned_entry) : null;

  let mistakeTags: string[] = [];
  if (Array.isArray(row.mistake_tags)) {
    mistakeTags = row.mistake_tags.map(String);
  } else if (typeof row.mistake_tags === "string" && row.mistake_tags.trim()) {
    try {
      const parsed = JSON.parse(row.mistake_tags);
      mistakeTags = Array.isArray(parsed) ? parsed : row.mistake_tags.split(",").map((s: string) => s.trim());
    } catch {
      mistakeTags = row.mistake_tags.split(",").map((s: string) => s.trim()).filter(Boolean);
    }
  }

  let screenshots: string[] = [];
  if (Array.isArray(row.screenshots)) {
    screenshots = row.screenshots.map(String);
  } else if (typeof row.screenshots === "string" && row.screenshots.trim()) {
    try {
      const parsed = JSON.parse(row.screenshots);
      screenshots = Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      screenshots = row.screenshots.split(",").map((s: string) => s.trim()).filter(Boolean);
    }
  }

  const parseStoredArray = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.map(String);
    if (typeof value !== "string" || !value.trim()) return [];
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return value.split(",").map((item) => item.trim()).filter(Boolean);
    }
  };

  const reviewStatus = (row.review_status as ReviewStatus) || "unreviewed";
  const executionGrade = row.execution_grade ? (String(row.execution_grade) as ExecutionGrade) : null;
  const reviewRating = row.review_rating !== null && row.review_rating !== undefined ? Number(row.review_rating) : null;
  const followedRules = row.followed_rules ? (String(row.followed_rules) as FollowedRules) : null;
  const whatWentWell = row.what_went_well ? String(row.what_went_well) : null;
  const whatToImprove = row.what_to_improve ? String(row.what_to_improve) : null;
  const lessonsLearned = row.lessons_learned ? String(row.lessons_learned) : null;
  const reviewNotes = row.review_notes ? String(row.review_notes) : null;
  const tradeManagement = row.trade_management ? String(row.trade_management) : null;
  const reviewedAt = row.reviewed_at instanceof Date ? row.reviewed_at.toISOString() : row.reviewed_at ? String(row.reviewed_at) : null;

  let ruleEvaluation: Trade["ruleEvaluation"] = null;
  if (row.rule_evaluation) {
    if (typeof row.rule_evaluation === "string") {
      try {
        ruleEvaluation = JSON.parse(row.rule_evaluation);
      } catch {
        ruleEvaluation = null;
      }
    } else if (typeof row.rule_evaluation === "object") {
      ruleEvaluation = row.rule_evaluation as Trade["ruleEvaluation"];
    }
  }

  const ruleVerdict = (row.rule_verdict as "ACCEPT" | "WARN" | "BLOCK" | "UNVERIFIED") || null;
  const ruleViolationsCount =
    row.rule_violations_count !== null && row.rule_violations_count !== undefined
      ? Number(row.rule_violations_count)
      : 0;

  return {
    id: String(row.id),
    isDemo: Boolean(row.is_demo),
    userId: String(row.user_id),
    accountId: String(row.account_id || ""),
    symbol: String(row.symbol || "").toUpperCase(),
    side,
    entryPrice,
    exitPrice,
    quantity,
    stopLoss,
    takeProfit,
    fees: row.fees !== null && row.fees !== undefined ? Number(row.fees) : 0,
    contractSize: row.contract_size !== null && row.contract_size !== undefined ? Number(row.contract_size) : 100_000,
    quoteToAccountRate: row.quote_to_account_rate !== null && row.quote_to_account_rate !== undefined ? Number(row.quote_to_account_rate) : null,
    riskAmount: row.risk_amount !== null && row.risk_amount !== undefined ? Number(row.risk_amount) : null,
    riskPercent: row.risk_percent !== null && row.risk_percent !== undefined ? Number(row.risk_percent) : null,
    riskReward: row.risk_reward !== null && row.risk_reward !== undefined ? Number(row.risk_reward) : null,
    realizedR: row.realized_r !== null && row.realized_r !== undefined ? Number(row.realized_r) : null,
    financialStatus: row.financial_status ? String(row.financial_status) : null,
    financialReason: row.financial_reason ? String(row.financial_reason) : null,
    accountBalanceAtEntry: row.account_balance_at_entry !== null && row.account_balance_at_entry !== undefined ? Number(row.account_balance_at_entry) : null,
    returnOnAccountPercent: row.return_on_account_percent !== null && row.return_on_account_percent !== undefined ? Number(row.return_on_account_percent) : null,
    notionalExposurePercent: row.notional_exposure_percent !== null && row.notional_exposure_percent !== undefined ? Number(row.notional_exposure_percent) : null,
    isPlanned: Boolean(row.is_planned),
    calculationVersion: row.calculation_version ? String(row.calculation_version) : null,
    accountCurrency: row.account_currency ? String(row.account_currency).trim().toUpperCase() : null,
    calculationInputs: row.calculation_inputs && typeof row.calculation_inputs === "object"
      ? row.calculation_inputs as Record<string, unknown>
      : typeof row.calculation_inputs === "string" ? JSON.parse(row.calculation_inputs) as Record<string, unknown> : null,
    conversionSource: row.conversion_source ? String(row.conversion_source) : null,
    conversionTimestamp: row.conversion_timestamp instanceof Date ? row.conversion_timestamp.toISOString() : row.conversion_timestamp ? String(row.conversion_timestamp) : null,
    pnl,
    pnlPercentage,
    status: (row.status as TradeStatus) || "closed",
    strategy: row.strategy ? String(row.strategy) : null,
    marketSession: row.market_session ? String(row.market_session) : null,
    marketCondition: row.market_condition ? String(row.market_condition) : null,
    confidence: row.confidence !== null && row.confidence !== undefined ? Number(row.confidence) : null,
    plannedEntry,
    notes: row.notes ? String(row.notes) : null,
    openedAt: row.opened_at instanceof Date ? row.opened_at.toISOString() : String(row.opened_at),
    closedAt: row.closed_at instanceof Date ? row.closed_at.toISOString() : row.closed_at ? String(row.closed_at) : null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
    // Never derive R from Math.abs price differences: only the verified,
    // persisted realized R is authoritative for this trade.
    rMultiple: row.realized_r !== null && row.realized_r !== undefined ? Number(row.realized_r) : undefined,
    // Professional review properties
    reviewStatus,
    reviewedAt,
    executionGrade,
    reviewRating,
    followedRules,
    mistakeTags,
    whatWentWell,
    whatToImprove,
    lessonsLearned,
    reviewNotes,
    tradeManagement,
    screenshots,
    screenshotTitles: parseStoredArray(row.screenshot_titles),
    entryConfluences: parseStoredArray(row.entry_confluences),
    entryEmotion: row.entry_emotion ? String(row.entry_emotion) : null,
    exitEmotion: row.exit_emotion ? String(row.exit_emotion) : null,
    // Automated Rule Engine evaluation properties
    ruleVerdict,
    ruleViolationsCount,
    ruleEvaluation,
  };
}

export interface TradeListSummary {
  count: number;
  totalPnl: number;
  wins: number;
  losses: number;
  winRate: number;
}

export interface TradePageResult {
  trades: Trade[];
  pagination: TradeListPagination;
  summary: TradeListSummary;
}

/**
 * Bounded, parameterized trade listing. The caller must provide a validated
 * query plan (page size is capped at TRADE_LIST_MAX_PAGE_SIZE) so no unbounded
 * query can be issued through this path.
 */
export async function getUserTradesPage(
  userId: string,
  params: TradeListQuery,
): Promise<TradePageResult> {
  const statements = buildTradeListSql(userId, params);
  const [rows, summaryRows] = await Promise.all([
    sql.query(statements.rows.text, statements.rows.values),
    sql.query(statements.summary.text, statements.summary.values),
  ]);
  const summaryRow = (summaryRows as Record<string, unknown>[])[0] ?? {};
  const total = Number(summaryRow.count ?? 0);
  const wins = Number(summaryRow.wins ?? 0);
  const losses = Number(summaryRow.losses ?? 0);
  const totalPnl = Number(summaryRow.total_pnl ?? 0);
  return {
    trades: (rows as Record<string, unknown>[]).map(mapTradeRow),
    pagination: buildTradeListPagination({
      page: params.page,
      pageSize: params.pageSize,
      total,
    }),
    summary: {
      count: total,
      totalPnl: Math.round(totalPnl * 100) / 100,
      wins,
      losses,
      winRate: total > 0 ? Math.round((wins / total) * 100) : 0,
    },
  };
}

/**
 * Server-rendered analytics/journal views currently need the whole history.
 * They intentionally walk bounded pages (max TRADE_LIST_MAX_PAGE_SIZE rows per
 * query) rather than issuing a single unbounded SELECT. Pages are always
 * deterministically ordered and scoped to the user.
 */
export async function getUserTradesForView(
  userId: string,
  accountId?: string,
): Promise<Trade[]> {
  const pageSize = 200;
  const allTrades: Trade[] = [];
  for (let page = 1; ; page += 1) {
    if (page > 10_000) {
      throw new Error("Trade history exceeds the supported page safety limit.");
    }
    const parsed = parseTradeListQuery({
      accountId,
      page: String(page),
      pageSize: String(pageSize),
      sort: "date-desc",
    });
    if (!parsed.ok) throw new Error(parsed.error.message);
    const result = await getUserTradesPage(userId, parsed.params);
    allTrades.push(...result.trades);
    if (!result.pagination.hasNextPage) break;
  }
  return allTrades;
}

export async function getTradeById(userId: string, tradeId: string): Promise<Record<string, unknown> | null> {
  const rows = await sql`SELECT * FROM trades WHERE id = ${tradeId} AND user_id = ${userId} LIMIT 1`;
  return rows[0] ? rows[0] as Record<string, unknown> : null;
}

/** Close an open trade and persist its account movement, lifecycle event, and replay response atomically. */
export async function closeTradeAtomically(input: {
  userId: string; accountId: string; tradeId: string; key: string; requestHash: string;
  claimToken: string; exitPrice: number; fees: number; pnl: number; pnlPercentage: number;
  calculationInputs: Record<string, unknown>; conversionSource: string; conversionTimestamp: string; quoteToAccountRate?: number | null;
  closedAt?: string; calculationVersion?: string; returnOnAccountPercent?: number | null; notionalExposurePercent?: number | null;
  /** Validated realized R-multiple from the shared engine; null when initial risk was unverifiable. */
  realizedR?: number | null;
  accountVersion: number;
}): Promise<{ kind: "closed" | "replay" | "conflict" | "not_open" | "in_progress"; trade?: Trade; responseStatus?: number; responseBody?: unknown }> {
  // Claim in its own statement so the main statement's snapshot can see and
  // update this row when it saves the response (CTE sub-statements share one
  // snapshot and cannot see each other's writes to the same table).
  const claimRows = (await sql`
    INSERT INTO trade_idempotency (user_id, account_id, operation, idempotency_key, request_hash, claim_token)
    VALUES (${input.userId}, ${input.accountId}, 'CLOSE', ${input.key}, ${input.requestHash}, ${input.claimToken}::uuid)
    ON CONFLICT (user_id, account_id, operation, idempotency_key) DO NOTHING
    RETURNING claim_token
  `) as Record<string, unknown>[];
  const ownsClaim = claimRows.length > 0;
  const rows = await sql`
    WITH claim AS (
      SELECT 1 AS ok WHERE ${ownsClaim}::boolean
    ), prior AS MATERIALIZED (
      SELECT request_hash, response_status, response_body, trade_id
      FROM trade_idempotency
      WHERE user_id = ${input.userId} AND account_id = ${input.accountId} AND operation = 'CLOSE' AND idempotency_key = ${input.key}
        AND NOT EXISTS (SELECT 1 FROM claim)
    ), locked AS MATERIALIZED (
      SELECT t.* FROM trades t JOIN claim ON TRUE
      WHERE t.id = ${input.tradeId} AND t.user_id = ${input.userId} AND t.account_id = ${input.accountId} AND t.status = 'open'
      FOR UPDATE OF t
    ), balance AS (
      UPDATE trading_accounts a
      SET current_balance = COALESCE(a.current_balance, a.starting_balance) + ${input.pnl},
          trade_submission_version = a.trade_submission_version + 1,
          updated_at = clock_timestamp()
      FROM locked l
      WHERE a.id = l.account_id AND a.user_id = ${input.userId}
        AND a.trade_submission_version = ${input.accountVersion}
      RETURNING a.id
    ), closed AS (
      UPDATE trades t SET status = 'closed', exit_price = ${input.exitPrice}, pnl = ${input.pnl},
        pnl_percentage = ${input.pnlPercentage}, fees = COALESCE(t.fees, 0) + ${input.fees},
        closed_at = ${input.closedAt ?? input.conversionTimestamp}::timestamptz,
        calculation_version = ${input.calculationVersion ?? "edgepro-trade-financials-1"}, account_currency = upper(${String(input.calculationInputs.accountCurrency)}),
        calculation_inputs = ${JSON.stringify(input.calculationInputs)}::jsonb,
        conversion_source = ${input.conversionSource}, conversion_timestamp = ${input.conversionTimestamp}::timestamptz,
        quote_to_account_rate = ${input.quoteToAccountRate ?? null},
        realized_r = ${input.realizedR ?? null},
        return_on_account_percent = ${input.returnOnAccountPercent ?? null},
        notional_exposure_percent = ${input.notionalExposurePercent ?? null},
        updated_at = clock_timestamp()
      FROM locked l, balance b
      WHERE t.id = l.id
      RETURNING t.*
    ), event AS (
      INSERT INTO trade_lifecycle_events (user_id, account_id, trade_id, event_type, idempotency_key, details)
      SELECT ${input.userId}, ${input.accountId}, c.id, 'CLOSED', ${input.key},
        jsonb_build_object(
          'exitPrice', ${input.exitPrice}::double precision,
          'pnl', ${input.pnl}::double precision,
          'calculationVersion', ${input.calculationVersion ?? "edgepro-trade-financials-1"}::text
        )
      FROM closed c RETURNING id
    ), saved AS (
      UPDATE trade_idempotency i SET response_status = 200,
        response_body = jsonb_build_object('trade', to_jsonb(c)), trade_id = c.id, last_seen_at = clock_timestamp()
      FROM closed c, event e
      WHERE i.user_id = ${input.userId} AND i.account_id = ${input.accountId} AND i.operation = 'CLOSE'
        AND i.idempotency_key = ${input.key} AND i.claim_token = ${input.claimToken}::uuid
      RETURNING i.response_status, i.response_body
    ), cleanup AS (
      DELETE FROM trade_idempotency i
      WHERE i.user_id = ${input.userId} AND i.account_id = ${input.accountId} AND i.operation = 'CLOSE'
        AND i.idempotency_key = ${input.key} AND i.claim_token = ${input.claimToken}::uuid
        AND NOT EXISTS (SELECT 1 FROM closed)
      RETURNING i.idempotency_key
    )
    SELECT 'closed' AS kind, to_jsonb(c) AS trade, 200 AS response_status, jsonb_build_object('trade', to_jsonb(c)) AS response_body
      FROM closed c
    UNION ALL
    SELECT CASE
        WHEN p.request_hash <> ${input.requestHash} THEN 'conflict'
        WHEN p.response_status IS NULL THEN 'in_progress'
        ELSE 'replay'
      END,
      NULL::jsonb, p.response_status, p.response_body FROM prior p
    UNION ALL
    SELECT 'not_open', NULL::jsonb, NULL::smallint, NULL::jsonb
      WHERE EXISTS (SELECT 1 FROM claim) AND NOT EXISTS (SELECT 1 FROM closed) AND (SELECT count(*) FROM cleanup) >= 0
  ` as Record<string, unknown>[];
  const row = rows[0];
  // A concurrent ON CONFLICT can wait for the winner while this statement keeps its original snapshot.
  // Read the committed result in a new statement before deciding that the close did not happen.
  if (!row) {
    const committed = await sql`SELECT request_hash, response_status, response_body FROM trade_idempotency WHERE user_id = ${input.userId} AND account_id = ${input.accountId} AND operation = 'CLOSE' AND idempotency_key = ${input.key}` as Record<string, unknown>[];
    if (committed[0]) {
      if (String(committed[0].request_hash) !== input.requestHash) return { kind: "conflict" };
      if (committed[0].response_body) {
        const body = committed[0].response_body as Record<string, unknown>;
        const rawTrade = body.trade as Record<string, unknown>;
        return { kind: "replay", responseStatus: Number(committed[0].response_status), responseBody: { trade: mapTradeRow(rawTrade) } };
      }
    }
    return { kind: "not_open" };
  }
  if (row.kind === "conflict") return { kind: "conflict" };
  if (row.kind === "in_progress") return { kind: "in_progress" };
  if (row.kind === "replay") {
    const body = row.response_body as Record<string, unknown> | null;
    const rawTrade = body?.trade as Record<string, unknown> | undefined;
    return { kind: "replay", responseStatus: Number(row.response_status), responseBody: rawTrade ? { trade: mapTradeRow(rawTrade) } : body };
  }
  if (row.kind !== "closed") return { kind: "not_open" };
  return { kind: "closed", trade: mapTradeRow(row.trade as Record<string, unknown>) };
}

export async function createTrade(
  userId: string,
  trade: {
    accountId: string;
    symbol: string;
    side: TradeSide;
    entryPrice: number;
    exitPrice?: number | null;
    quantity: number;
    stopLoss?: number | null;
    takeProfit?: number | null;
    fees?: number;
    contractSize?: number;
    quoteToAccountRate?: number | null;
    /** Verified financial snapshot computed by the shared engine. */
    riskAmount?: number | null;
    riskPercent?: number | null;
    riskReward?: number | null;
    realizedR?: number | null;
    financialStatus?: string | null;
    financialReason?: string | null;
    accountBalanceAtEntry?: number | null;
    isPlanned?: boolean;
    accountCurrency?: string | null;
    calculationVersion?: string | null;
    calculationInputs?: Record<string, unknown> | null;
    conversionSource?: string | null;
    conversionTimestamp?: string | null;
    returnOnAccountPercent?: number | null;
    notionalExposurePercent?: number | null;
    pnl?: number;
    pnlPercentage?: number;
    status?: TradeStatus;
    strategy?: string | null;
    marketSession?: string | null;
    marketCondition?: string | null;
    confidence?: number | null;
    plannedEntry?: number | null;
    notes?: string | null;
    openedAt: string;
    closedAt?: string | null;
    reviewStatus?: ReviewStatus;
    reviewedAt?: string | null;
    executionGrade?: ExecutionGrade | null;
    reviewRating?: number | null;
    followedRules?: FollowedRules | null;
    mistakeTags?: string[] | null;
    whatWentWell?: string | null;
    whatToImprove?: string | null;
    lessonsLearned?: string | null;
    reviewNotes?: string | null;
    tradeManagement?: string | null;
    screenshots?: string[] | null;
    screenshotTitles?: string[] | null;
    entryConfluences?: string[] | null;
    entryEmotion?: string | null;
    exitEmotion?: string | null;
    ruleVerdict?: "ACCEPT" | "WARN" | "BLOCK" | "UNVERIFIED" | null;
    ruleViolationsCount?: number | null;
    ruleEvaluation?: Record<string, unknown> | null;
    isDemo?: boolean;
    expectedAccountVersion: number;
    idempotency: {
      key: string;
      requestHash: string;
      claimToken: string;
    };
  },
): Promise<{
  kind: "created" | "replay" | "conflict" | "state_changed" | "in_progress";
  trade?: Trade;
  responseStatus?: number;
  responseBody?: Record<string, unknown>;
}> {
  const pnl = trade.pnl ?? 0;
  const pnlPct = trade.pnlPercentage ?? 0;
  const reviewStatus = trade.reviewStatus || "unreviewed";
  const mistakeTagsStr = trade.mistakeTags ? JSON.stringify(trade.mistakeTags) : null;
  const screenshotsStr = trade.screenshots ? JSON.stringify(trade.screenshots) : JSON.stringify([]);
  const screenshotTitlesStr = trade.screenshotTitles ? JSON.stringify(trade.screenshotTitles) : JSON.stringify([]);
  const entryConfluencesStr = trade.entryConfluences ? JSON.stringify(trade.entryConfluences) : JSON.stringify([]);
  const ruleEvaluationStr = trade.ruleEvaluation ? JSON.stringify(trade.ruleEvaluation) : null;
  const idem = trade.idempotency;
  const status = trade.status ?? "closed";
  const calculationVersion = trade.calculationVersion ?? null;

  // Claim in its own statement so the main statement's snapshot can see and
  // update this row when it saves the response (CTE sub-statements share one
  // snapshot and cannot see each other's writes to the same table).
  const claimRows = (await sql`
    INSERT INTO trade_idempotency (user_id, account_id, operation, idempotency_key, request_hash, claim_token)
    VALUES (${userId}, ${trade.accountId}, 'CREATE', ${idem.key}, ${idem.requestHash}, ${idem.claimToken}::uuid)
    ON CONFLICT (user_id, account_id, operation, idempotency_key) DO NOTHING
    RETURNING claim_token
  `) as Record<string, unknown>[];
  const ownsClaim = claimRows.length > 0;
  const rows = (await sql`
    WITH claim AS (
      SELECT 1 AS ok WHERE ${ownsClaim}::boolean
    ), prior AS MATERIALIZED (
      SELECT request_hash, response_status, response_body
      FROM trade_idempotency
      WHERE user_id = ${userId} AND account_id = ${trade.accountId} AND operation = 'CREATE'
        AND idempotency_key = ${idem.key}
        AND NOT EXISTS (SELECT 1 FROM claim)
    ), reserved AS (
      UPDATE trading_accounts
      SET trade_submission_version = trade_submission_version + 1,
          current_balance = COALESCE(current_balance, starting_balance)
            + CASE WHEN ${status} = 'closed' THEN ${pnl} ELSE 0 END,
          updated_at = clock_timestamp()
      WHERE id::text = ${trade.accountId}
        AND user_id = ${userId}
        AND status = 'active'
        AND trade_submission_version = ${trade.expectedAccountVersion}
        AND EXISTS (SELECT 1 FROM claim)
      RETURNING id
    ), created AS (
    INSERT INTO trades (
      user_id,
      account_id,
      symbol,
      side,
      entry_price,
      exit_price,
      quantity,
      stop_loss,
      take_profit,
      fees,
      contract_size,
      quote_to_account_rate,
      risk_amount,
      risk_percent,
      risk_reward,
      realized_r,
      financial_status,
      financial_reason,
      account_balance_at_entry,
      is_planned,
      account_currency,
      calculation_version,
      calculation_inputs,
      conversion_source,
      conversion_timestamp,
      return_on_account_percent,
      notional_exposure_percent,
      pnl,
      pnl_percentage,
      status,
      strategy,
      market_session,
      market_condition,
      confidence,
      planned_entry,
      notes,
      opened_at,
      closed_at,
      review_status,
      reviewed_at,
      execution_grade,
      review_rating,
      followed_rules,
      mistake_tags,
      what_went_well,
      what_to_improve,
      lessons_learned,
      review_notes,
      trade_management,
      screenshots,
      screenshot_titles,
      entry_confluences,
      entry_emotion,
      exit_emotion,
      rule_verdict,
      rule_violations_count,
      rule_evaluation,
      is_demo
    ) SELECT
      ${userId},
      ${trade.accountId},
      ${trade.symbol.toUpperCase()},
      ${trade.side},
      ${trade.entryPrice},
      ${trade.exitPrice ?? null},
      ${trade.quantity},
      ${trade.stopLoss ?? null},
      ${trade.takeProfit ?? null},
      ${trade.fees ?? 0},
      ${trade.contractSize ?? 100_000},
      ${trade.quoteToAccountRate ?? null},
      ${trade.riskAmount ?? null},
      ${trade.riskPercent ?? null},
      ${trade.riskReward ?? null},
      ${trade.realizedR ?? null},
      ${trade.financialStatus ?? null},
      ${trade.financialReason ?? null},
      ${trade.accountBalanceAtEntry ?? null},
      ${Boolean(trade.isPlanned)},
      ${trade.accountCurrency ?? null},
      ${trade.calculationVersion ?? null},
      ${trade.calculationInputs ? JSON.stringify(trade.calculationInputs) : null}::jsonb,
      ${trade.conversionSource ?? null},
      ${trade.conversionTimestamp ?? null},
      ${trade.returnOnAccountPercent ?? null},
      ${trade.notionalExposurePercent ?? null},
      ${pnl},
      ${pnlPct},
      ${status},
      ${trade.strategy ?? null},
      ${trade.marketSession ?? null},
      ${trade.marketCondition ?? null},
      ${trade.confidence ?? null},
      ${trade.plannedEntry ?? null},
      ${trade.notes ?? null},
      ${trade.openedAt},
      ${trade.closedAt ?? null},
      ${reviewStatus},
      ${trade.reviewedAt ?? null},
      ${trade.executionGrade ?? null},
      ${trade.reviewRating ?? null},
      ${trade.followedRules ?? null},
      ${mistakeTagsStr},
      ${trade.whatWentWell ?? null},
      ${trade.whatToImprove ?? null},
      ${trade.lessonsLearned ?? null},
      ${trade.reviewNotes ?? null},
      ${trade.tradeManagement ?? null},
      ${screenshotsStr},
      ${screenshotTitlesStr},
      ${entryConfluencesStr},
      ${trade.entryEmotion ?? null},
      ${trade.exitEmotion ?? null},
      ${trade.ruleVerdict ?? null},
      ${trade.ruleViolationsCount ?? 0},
      ${ruleEvaluationStr}::jsonb,
      ${Boolean(trade.isDemo)}
    FROM reserved
    RETURNING *
    ), event_created AS (
      INSERT INTO trade_lifecycle_events (user_id, account_id, trade_id, event_type, idempotency_key, details)
      SELECT ${userId}, ${trade.accountId}, c.id, 'CREATED', ${idem.key},
        jsonb_build_object(
          'entryPrice', ${trade.entryPrice}::double precision,
          'status', ${status}::text,
          'calculationVersion', ${calculationVersion}::text
        )
      FROM created c
      RETURNING id
    ), event_opened AS (
      INSERT INTO trade_lifecycle_events (user_id, account_id, trade_id, event_type, idempotency_key, details)
      SELECT ${userId}, ${trade.accountId}, c.id, 'OPENED', ${idem.key},
        jsonb_build_object(
          'entryPrice', ${trade.entryPrice}::double precision,
          'calculationVersion', ${calculationVersion}::text
        )
      FROM created c
      WHERE ${status}::text = 'open'
      RETURNING id
    ), event_closed AS (
      INSERT INTO trade_lifecycle_events (user_id, account_id, trade_id, event_type, idempotency_key, details)
      SELECT ${userId}, ${trade.accountId}, c.id, 'CLOSED', ${idem.key},
        jsonb_build_object(
          'exitPrice', ${trade.exitPrice ?? null}::double precision,
          'pnl', ${pnl}::double precision,
          'calculationVersion', ${calculationVersion}::text
        )
      FROM created c
      WHERE ${status}::text = 'closed'
      RETURNING id
    ), saved AS (
      UPDATE trade_idempotency i
      SET response_status = 201,
          response_body = jsonb_build_object('trade', to_jsonb(c)),
          trade_id = c.id,
          last_seen_at = clock_timestamp()
      FROM created c, event_created e
      WHERE i.user_id = ${userId} AND i.account_id = ${trade.accountId} AND i.operation = 'CREATE'
        AND i.idempotency_key = ${idem.key} AND i.claim_token = ${idem.claimToken}::uuid
      RETURNING i.idempotency_key
    ), cleanup AS (
      DELETE FROM trade_idempotency i
      WHERE i.user_id = ${userId} AND i.account_id = ${trade.accountId} AND i.operation = 'CREATE'
        AND i.idempotency_key = ${idem.key} AND i.claim_token = ${idem.claimToken}::uuid
        AND NOT EXISTS (SELECT 1 FROM created)
      RETURNING i.idempotency_key
    )
    SELECT 'created' AS kind, to_jsonb(c) AS trade, 201 AS response_status,
      jsonb_build_object('trade', to_jsonb(c)) AS response_body
      FROM created c
    UNION ALL
    SELECT CASE
        WHEN p.request_hash <> ${idem.requestHash} THEN 'conflict'
        WHEN p.response_status IS NULL THEN 'in_progress'
        ELSE 'replay'
      END,
      NULL::jsonb, p.response_status, p.response_body
      FROM prior p
    UNION ALL
    SELECT 'state_changed', NULL::jsonb, NULL::smallint, NULL::jsonb
      WHERE EXISTS (SELECT 1 FROM claim) AND NOT EXISTS (SELECT 1 FROM created)
        AND (SELECT count(*) FROM cleanup) >= 0
  `) as Record<string, unknown>[];

  const row = rows[0];
  if (!row) {
    const committed = (await sql`
      SELECT request_hash, response_status, response_body FROM trade_idempotency
      WHERE user_id = ${userId} AND account_id = ${trade.accountId} AND operation = 'CREATE'
        AND idempotency_key = ${idem.key}
    `) as Record<string, unknown>[];
    const prior = committed[0];
    if (!prior) return { kind: "state_changed" };
    if (String(prior.request_hash) !== idem.requestHash) return { kind: "conflict" };
    if (prior.response_body) {
      const body = prior.response_body as Record<string, unknown>;
      const rawTrade = body.trade as Record<string, unknown> | undefined;
      return {
        kind: "replay",
        responseStatus: Number(prior.response_status),
        responseBody: rawTrade ? { trade: mapTradeRow(rawTrade) } : body,
        trade: rawTrade ? mapTradeRow(rawTrade) : undefined,
      };
    }
    return { kind: "state_changed" };
  }
  if (row.kind === "conflict") return { kind: "conflict" };
  if (row.kind === "in_progress") {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      const committed = (await sql`
        SELECT request_hash, response_status, response_body FROM trade_idempotency
        WHERE user_id = ${userId} AND account_id = ${trade.accountId} AND operation = 'CREATE'
          AND idempotency_key = ${idem.key}
      `) as Record<string, unknown>[];
      const prior = committed[0];
      if (!prior) return { kind: "state_changed" };
      if (String(prior.request_hash) !== idem.requestHash) return { kind: "conflict" };
      if (prior.response_status !== null && prior.response_status !== undefined && prior.response_body) {
        const body = prior.response_body as Record<string, unknown>;
        const rawTrade = body.trade as Record<string, unknown> | undefined;
        return {
          kind: "replay",
          responseStatus: Number(prior.response_status),
          responseBody: rawTrade ? { trade: mapTradeRow(rawTrade) } : body,
          trade: rawTrade ? mapTradeRow(rawTrade) : undefined,
        };
      }
    }
    return { kind: "in_progress" };
  }
  if (row.kind === "replay") {
    const body = row.response_body as Record<string, unknown> | null;
    const rawTrade = body?.trade as Record<string, unknown> | undefined;
    return {
      kind: "replay",
      responseStatus: Number(row.response_status),
      responseBody: rawTrade ? { trade: mapTradeRow(rawTrade) } : body ?? undefined,
      trade: rawTrade ? mapTradeRow(rawTrade) : undefined,
    };
  }
  if (row.kind !== "created") return { kind: "state_changed" };
  return { kind: "created", trade: mapTradeRow(row.trade as Record<string, unknown>), responseStatus: 201 };
}

export async function updateTrade(
  id: string,
  userId: string,
  updates: Partial<Trade>,
): Promise<Trade | null> {
  const existing = (await sql`
    SELECT * FROM trades WHERE id = ${id} AND user_id = ${userId}
  `) as Record<string, unknown>[];

  if (!existing || existing.length === 0) return null;

  const current = existing[0];
  const symbol = updates.symbol ? updates.symbol.toUpperCase() : current.symbol;
  const side = updates.side ?? current.side;
  const entryPrice = updates.entryPrice ?? Number(current.entry_price);
  const exitPrice = updates.exitPrice !== undefined ? updates.exitPrice : current.exit_price;
  const quantity = updates.quantity ?? Number(current.quantity);
  const stopLoss = updates.stopLoss !== undefined ? updates.stopLoss : current.stop_loss;
  const takeProfit = updates.takeProfit !== undefined ? updates.takeProfit : current.take_profit;
  const status = updates.status ?? current.status;
  const pnl = updates.pnl !== undefined ? updates.pnl : Number(current.pnl);
  const pnlPercentage = updates.pnlPercentage !== undefined
    ? updates.pnlPercentage
    : Number(current.pnl_percentage);
  const strategy = updates.strategy !== undefined ? updates.strategy : current.strategy;
  const marketSession = updates.marketSession !== undefined ? updates.marketSession : current.market_session;
  const marketCondition = updates.marketCondition !== undefined ? updates.marketCondition : current.market_condition;
  const confidence = updates.confidence !== undefined ? updates.confidence : current.confidence;
  const plannedEntry = updates.plannedEntry !== undefined ? updates.plannedEntry : current.planned_entry;
  const notes = updates.notes !== undefined ? updates.notes : current.notes;
  const openedAt = updates.openedAt ?? current.opened_at;
  const closedAt = updates.closedAt !== undefined ? updates.closedAt : current.closed_at;

  const reviewStatus = updates.reviewStatus !== undefined ? updates.reviewStatus : ((current.review_status as ReviewStatus) || "unreviewed");
  const reviewedAtVal = updates.reviewedAt !== undefined ? updates.reviewedAt : current.reviewed_at;
  const reviewedAt = reviewedAtVal ? new Date(String(reviewedAtVal)).toISOString() : null;
  const executionGrade = updates.executionGrade !== undefined ? updates.executionGrade : (current.execution_grade as ExecutionGrade | null);
  const reviewRating = updates.reviewRating !== undefined ? updates.reviewRating : (current.review_rating ? Number(current.review_rating) : null);
  const followedRules = updates.followedRules !== undefined ? updates.followedRules : (current.followed_rules as FollowedRules | null);
  const mistakeTagsStr = updates.mistakeTags !== undefined ? (Array.isArray(updates.mistakeTags) ? JSON.stringify(updates.mistakeTags) : (updates.mistakeTags ? String(updates.mistakeTags) : null)) : (current.mistake_tags ? String(current.mistake_tags) : null);
  const whatWentWell = updates.whatWentWell !== undefined ? updates.whatWentWell : (current.what_went_well ? String(current.what_went_well) : null);
  const whatToImprove = updates.whatToImprove !== undefined ? updates.whatToImprove : (current.what_to_improve ? String(current.what_to_improve) : null);
  const lessonsLearned = updates.lessonsLearned !== undefined ? updates.lessonsLearned : (current.lessons_learned ? String(current.lessons_learned) : null);
  const reviewNotes = updates.reviewNotes !== undefined ? updates.reviewNotes : (current.review_notes ? String(current.review_notes) : null);
  const tradeManagement = updates.tradeManagement !== undefined ? updates.tradeManagement : (current.trade_management ? String(current.trade_management) : null);
  const screenshotsStr = updates.screenshots !== undefined ? (Array.isArray(updates.screenshots) ? JSON.stringify(updates.screenshots) : (updates.screenshots ? String(updates.screenshots) : null)) : (current.screenshots ? String(current.screenshots) : null);
  const screenshotTitlesStr = updates.screenshotTitles !== undefined ? JSON.stringify(updates.screenshotTitles ?? []) : (current.screenshot_titles ? String(current.screenshot_titles) : JSON.stringify([]));
  const entryConfluencesStr = updates.entryConfluences !== undefined ? JSON.stringify(updates.entryConfluences ?? []) : (current.entry_confluences ? String(current.entry_confluences) : JSON.stringify([]));
  const entryEmotion = updates.entryEmotion !== undefined ? updates.entryEmotion : (current.entry_emotion ? String(current.entry_emotion) : null);
  const exitEmotion = updates.exitEmotion !== undefined ? updates.exitEmotion : (current.exit_emotion ? String(current.exit_emotion) : null);

  const ruleVerdict = updates.ruleVerdict !== undefined ? updates.ruleVerdict : (current.rule_verdict as "ACCEPT" | "WARN" | "BLOCK" | null);
  const ruleViolationsCount = updates.ruleViolationsCount !== undefined ? updates.ruleViolationsCount : (current.rule_violations_count !== null ? Number(current.rule_violations_count) : 0);
  const ruleEvaluationStr = updates.ruleEvaluation !== undefined
    ? (updates.ruleEvaluation ? JSON.stringify(updates.ruleEvaluation) : null)
    : (current.rule_evaluation ? (typeof current.rule_evaluation === "string" ? current.rule_evaluation : JSON.stringify(current.rule_evaluation)) : null);

  const rows = (await sql`
    WITH updated AS (
    UPDATE trades
    SET
      symbol = ${symbol},
      side = ${side},
      entry_price = ${entryPrice},
      exit_price = ${exitPrice},
      quantity = ${quantity},
      stop_loss = ${stopLoss},
      take_profit = ${takeProfit},
      pnl = ${pnl},
      pnl_percentage = ${pnlPercentage},
      status = ${status},
      strategy = ${strategy},
      market_session = ${marketSession},
      market_condition = ${marketCondition},
      confidence = ${confidence},
      planned_entry = ${plannedEntry},
      notes = ${notes},
      opened_at = ${openedAt},
      closed_at = ${closedAt},
      review_status = ${reviewStatus},
      reviewed_at = ${reviewedAt},
      execution_grade = ${executionGrade ?? null},
      review_rating = ${reviewRating ?? null},
      followed_rules = ${followedRules ?? null},
      mistake_tags = ${mistakeTagsStr ?? null},
      what_went_well = ${whatWentWell ?? null},
      what_to_improve = ${whatToImprove ?? null},
      lessons_learned = ${lessonsLearned ?? null},
      review_notes = ${reviewNotes ?? null},
      trade_management = ${tradeManagement ?? null},
      screenshots = ${screenshotsStr ?? null},
      screenshot_titles = ${screenshotTitlesStr},
      entry_confluences = ${entryConfluencesStr},
      entry_emotion = ${entryEmotion ?? null},
      exit_emotion = ${exitEmotion ?? null},
      rule_verdict = ${ruleVerdict ?? null},
      rule_violations_count = ${ruleViolationsCount ?? 0},
      rule_evaluation = ${ruleEvaluationStr}::jsonb,
      updated_at = NOW()
    WHERE id = ${id} AND user_id = ${userId}
    RETURNING *,
      CASE WHEN status = 'closed' THEN COALESCE(pnl, 0) ELSE 0 END AS new_balance_contribution,
      CASE WHEN ${String(current.status)} = 'closed' THEN COALESCE(${Number(current.pnl)}, 0) ELSE 0 END AS old_balance_contribution
    ), balance_update AS (
      UPDATE trading_accounts account
      SET current_balance = COALESCE(account.current_balance, account.starting_balance)
        + updated.new_balance_contribution - updated.old_balance_contribution,
        trade_submission_version = account.trade_submission_version + CASE
          WHEN updated.status IS DISTINCT FROM ${String(current.status)}
            OR updated.pnl IS DISTINCT FROM ${Number(current.pnl)}
          THEN 1 ELSE 0 END,
        updated_at = NOW()
      FROM updated
      WHERE account.id::text = updated.account_id::text AND account.user_id = ${userId}
      RETURNING account.id
    )
    SELECT * FROM updated
  `) as Record<string, unknown>[];

  return rows[0] ? mapTradeRow(rows[0]) : null;
}

export async function deleteTrade(id: string, userId: string): Promise<boolean> {
  const res = (await sql`
    WITH deleted AS (
      DELETE FROM trades
      WHERE id = ${id} AND user_id = ${userId}
      RETURNING id, user_id, account_id, status, pnl
    ), balance_update AS (
      UPDATE trading_accounts account
      SET current_balance = COALESCE(account.current_balance, account.starting_balance)
        - CASE WHEN deleted.status = 'closed' THEN COALESCE(deleted.pnl, 0) ELSE 0 END,
        trade_submission_version = account.trade_submission_version + 1,
        updated_at = NOW()
      FROM deleted
      WHERE account.id::text = deleted.account_id::text
        AND account.user_id::text = deleted.user_id::text
      RETURNING account.id
    )
    SELECT id FROM deleted
  `) as Record<string, unknown>[];

  return res.length > 0;
}
