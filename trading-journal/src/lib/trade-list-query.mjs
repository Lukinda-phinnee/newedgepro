export const TRADE_LIST_DEFAULT_PAGE_SIZE = 25;
export const TRADE_LIST_MAX_PAGE_SIZE = 200;
export const TRADE_LIST_DEFAULT_SORT = "date-desc";
export const TRADE_LIST_MAX_PAGE = 100_000;
export const TRADE_LIST_SORTS = ["date-desc", "date-asc", "pnl-desc", "pnl-asc"];
export const TRADE_LIST_SIDES = ["long", "short"];
export const TRADE_LIST_OUTCOMES = ["win", "loss", "open", "breakeven"];
export const TRADE_LIST_REVIEW_STATUSES = ["unreviewed", "reviewed", "flagged"];
export const TRADE_LIST_FOLLOWED_RULES = ["yes", "partial", "no"];
export const TRADE_LIST_DISCIPLINE = ["compliant", "warning", "violation"];
export const TRADE_LIST_MEDIA = ["with-charts"];

const ALLOWED_QUERY_KEYS = new Set([
  "accountId",
  "page",
  "pageSize",
  "search",
  "side",
  "outcome",
  "strategy",
  "reviewStatus",
  "executionGrade",
  "followedRules",
  "discipline",
  "media",
  "from",
  "to",
  "sort",
]);

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const INTEGER_PATTERN = /^\d+$/;
const EXECUTION_GRADE_PATTERN = /^[A-Fa-f][+-]?$/;

function fail(field, message) {
  return { ok: false, error: { code: "INVALID_TRADE_QUERY", field, message } };
}

function getValue(searchParams, key) {
  const value = searchParams.get(key);
  if (value === null) return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function parsePositiveInteger(raw, field, max) {
  if (!INTEGER_PATTERN.test(raw)) {
    return { error: fail(field, `${field} must be a positive integer.`) };
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    return { error: fail(field, `${field} must be between 1 and ${max}.`) };
  }
  return { value };
}

function parseDate(raw, field) {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return { error: fail(field, `${field} must be a valid ISO date/time.`) };
  }
  return { value: date.toISOString() };
}

export function parseTradeListQuery(searchParams) {
  const keys = [];
  if (typeof searchParams?.forEach === "function") {
    searchParams.forEach((_value, key) => keys.push(key));
  } else if (searchParams && typeof searchParams === "object") {
    for (const key of Object.keys(searchParams)) keys.push(key);
  }

  for (const key of keys) {
    if (!ALLOWED_QUERY_KEYS.has(key)) {
      return fail(key, `Unsupported query parameter "${key}".`);
    }
  }

  const get = (key) => {
    if (typeof searchParams?.get === "function") return getValue(searchParams, key);
    const raw = searchParams?.[key];
    return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;
  };

  const rawAccountId = get("accountId");
  if (rawAccountId !== undefined && !UUID_PATTERN.test(rawAccountId)) {
    return fail("accountId", "accountId must be a valid UUID.");
  }

  const rawPage = get("page");
  const pageResult = rawPage === undefined ? { value: 1 } : parsePositiveInteger(rawPage, "page", TRADE_LIST_MAX_PAGE);
  if (pageResult.error) return pageResult.error;

  const rawPageSize = get("pageSize");
  const pageSizeResult = rawPageSize === undefined
    ? { value: TRADE_LIST_DEFAULT_PAGE_SIZE }
    : parsePositiveInteger(rawPageSize, "pageSize", TRADE_LIST_MAX_PAGE_SIZE);
  if (pageSizeResult.error) return pageSizeResult.error;

  const rawSearch = get("search");
  if (rawSearch !== undefined && rawSearch.length > 200) {
    return fail("search", "search must be at most 200 characters.");
  }

  const side = get("side");
  if (side !== undefined && !TRADE_LIST_SIDES.includes(side)) {
    return fail("side", `side must be one of: ${TRADE_LIST_SIDES.join(", ")}.`);
  }

  const outcome = get("outcome");
  if (outcome !== undefined && !TRADE_LIST_OUTCOMES.includes(outcome)) {
    return fail("outcome", `outcome must be one of: ${TRADE_LIST_OUTCOMES.join(", ")}.`);
  }

  const strategy = get("strategy");
  if (strategy !== undefined && strategy.length > 100) {
    return fail("strategy", "strategy must be at most 100 characters.");
  }

  const reviewStatus = get("reviewStatus");
  if (reviewStatus !== undefined && !TRADE_LIST_REVIEW_STATUSES.includes(reviewStatus)) {
    return fail("reviewStatus", `reviewStatus must be one of: ${TRADE_LIST_REVIEW_STATUSES.join(", ")}.`);
  }

  const executionGrade = get("executionGrade");
  if (executionGrade !== undefined && !EXECUTION_GRADE_PATTERN.test(executionGrade)) {
    return fail("executionGrade", "executionGrade must be a valid grade.");
  }

  const followedRules = get("followedRules");
  if (followedRules !== undefined && !TRADE_LIST_FOLLOWED_RULES.includes(followedRules)) {
    return fail("followedRules", `followedRules must be one of: ${TRADE_LIST_FOLLOWED_RULES.join(", ")}.`);
  }

  const discipline = get("discipline");
  if (discipline !== undefined && !TRADE_LIST_DISCIPLINE.includes(discipline)) {
    return fail("discipline", `discipline must be one of: ${TRADE_LIST_DISCIPLINE.join(", ")}.`);
  }

  const media = get("media");
  if (media !== undefined && !TRADE_LIST_MEDIA.includes(media)) {
    return fail("media", `media must be one of: ${TRADE_LIST_MEDIA.join(", ")}.`);
  }

  const rawFrom = get("from");
  const fromResult = rawFrom === undefined ? { value: null } : parseDate(rawFrom, "from");
  if (fromResult.error) return fromResult.error;
  const rawTo = get("to");
  const toResult = rawTo === undefined ? { value: null } : parseDate(rawTo, "to");
  if (toResult.error) return toResult.error;
  if (fromResult.value && toResult.value && fromResult.value > toResult.value) {
    return fail("from", "from must be earlier than or equal to to.");
  }

  const sort = get("sort") ?? TRADE_LIST_DEFAULT_SORT;
  if (!TRADE_LIST_SORTS.includes(sort)) {
    return fail("sort", `sort must be one of: ${TRADE_LIST_SORTS.join(", ")}.`);
  }

  const page = pageResult.value;
  const pageSize = pageSizeResult.value;
  return {
    ok: true,
    params: {
      accountId: rawAccountId ?? null,
      page,
      pageSize,
      offset: (page - 1) * pageSize,
      search: rawSearch ?? null,
      side: side ?? null,
      outcome: outcome ?? null,
      strategy: strategy ?? null,
      reviewStatus: reviewStatus ?? null,
      executionGrade: executionGrade ? executionGrade.toUpperCase() : null,
      followedRules: followedRules ?? null,
      discipline: discipline ?? null,
      media: media ?? null,
      from: fromResult.value,
      to: toResult.value,
      sort,
    },
  };
}

export function buildTradeListPagination({ page, pageSize, total }) {
  const safeTotal = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  const totalPages = safeTotal === 0 ? 0 : Math.ceil(safeTotal / pageSize);
  return {
    page,
    pageSize,
    total: safeTotal,
    totalPages,
    hasNextPage: page * pageSize < safeTotal,
    hasPreviousPage: page > 1,
  };
}

function escapeLike(value) {
  return value.replace(/[!%_]/g, (character) => `!${character}`);
}

/**
 * Builds parameterized SQL for the paginated trade list. Every filter is
 * optional; the query is always scoped by user_id and always has a LIMIT and
 * deterministic tie-breaker. No caller-controlled SQL fragments are accepted.
 */
export function buildTradeListSql(userId, params) {
  const values = [];
  const add = (value) => {
    values.push(value);
    return `$${values.length}`;
  };
  const conditions = [`t.user_id = ${add(userId)}`];

  if (params.accountId) {
    conditions.push(`t.account_id = ${add(params.accountId)}::uuid`);
  }
  if (params.search) {
    const pattern = `%${escapeLike(params.search)}%`;
    const placeholder = add(pattern);
    const searchFields = [
      "t.symbol",
      "t.notes",
      "t.strategy",
      "t.lessons_learned",
      "t.what_went_well",
      "t.what_to_improve",
      "t.mistake_tags",
      "t.market_session",
    ];
    conditions.push(`(${searchFields.map((field) => `${field} ILIKE ${placeholder} ESCAPE '!'`).join(" OR ")})`);
  }
  if (params.side) {
    conditions.push(`t.side = ${add(params.side)}`);
  }
  if (params.outcome === "win") conditions.push("t.pnl > 0");
  if (params.outcome === "loss") conditions.push("t.pnl < 0");
  if (params.outcome === "open") conditions.push("t.status = 'open'");
  if (params.outcome === "breakeven") conditions.push("t.pnl = 0");
  if (params.strategy) {
    conditions.push(`t.strategy = ${add(params.strategy)}`);
  }
  if (params.reviewStatus === "unreviewed") {
    conditions.push("(t.review_status IS NULL OR t.review_status = 'unreviewed')");
  } else if (params.reviewStatus) {
    conditions.push(`t.review_status = ${add(params.reviewStatus)}`);
  }
  if (params.executionGrade) {
    conditions.push(`upper(t.execution_grade) = ${add(params.executionGrade)}`);
  }
  if (params.followedRules) {
    conditions.push(`t.followed_rules = ${add(params.followedRules)}`);
  }
  if (params.discipline === "compliant") {
    conditions.push("(t.rule_verdict = 'ACCEPT' OR (t.rule_verdict IS NULL AND t.followed_rules = 'yes'))");
  } else if (params.discipline === "warning") {
    conditions.push("(t.rule_verdict = 'WARN' OR (t.rule_verdict IS NULL AND t.followed_rules = 'partial'))");
  } else if (params.discipline === "violation") {
    conditions.push("(t.rule_verdict = 'BLOCK' OR (t.rule_verdict IS NULL AND t.followed_rules = 'no'))");
  }
  if (params.media === "with-charts") {
    conditions.push("(t.screenshots IS NOT NULL AND btrim(t.screenshots) NOT IN ('', '[]', 'null'))");
  }
  if (params.from) {
    conditions.push(`t.opened_at >= ${add(params.from)}::timestamptz`);
  }
  if (params.to) {
    conditions.push(`t.opened_at <= ${add(params.to)}::timestamptz`);
  }

  const where = `WHERE ${conditions.join(" AND ")}`;
  const orderBy = {
    "date-desc": "t.opened_at DESC, t.id DESC",
    "date-asc": "t.opened_at ASC, t.id ASC",
    "pnl-desc": "t.pnl DESC NULLS LAST, t.opened_at DESC, t.id DESC",
    "pnl-asc": "t.pnl ASC NULLS LAST, t.opened_at DESC, t.id DESC",
  }[params.sort];

  const rowsValues = [...values, params.pageSize, params.offset];
  const limitPlaceholder = `$${values.length + 1}`;
  const offsetPlaceholder = `$${values.length + 2}`;
  return {
    rows: {
      text: `SELECT t.* FROM trades t ${where} ORDER BY ${orderBy} LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
      values: rowsValues,
    },
    summary: {
      text: `SELECT COUNT(*)::int AS count,
        COALESCE(SUM(t.pnl), 0)::double precision AS total_pnl,
        COUNT(*) FILTER (WHERE t.pnl > 0)::int AS wins,
        COUNT(*) FILTER (WHERE t.pnl < 0)::int AS losses
        FROM trades t ${where}`,
      values: [...values],
    },
  };
}
