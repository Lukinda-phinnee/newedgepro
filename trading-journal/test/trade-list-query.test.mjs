import assert from "node:assert/strict";
import { test } from "node:test";

import {
  TRADE_LIST_DEFAULT_PAGE_SIZE,
  TRADE_LIST_MAX_PAGE_SIZE,
  buildTradeListPagination,
  buildTradeListSql,
  parseTradeListQuery,
} from "../src/lib/trade-list-query.mjs";

function params(values = {}) {
  return new URLSearchParams(values);
}

function parse(values) {
  const result = parseTradeListQuery(params(values));
  assert.equal(result.ok, true, result.ok ? "" : `${result.error.field}: ${result.error.message}`);
  return result.params;
}

test("defaults are bounded and deterministic", () => {
  const parsed = parse();
  assert.equal(parsed.page, 1);
  assert.equal(parsed.pageSize, TRADE_LIST_DEFAULT_PAGE_SIZE);
  assert.equal(parsed.offset, 0);
  assert.equal(parsed.sort, "date-desc");
  assert.equal(parsed.accountId, null);
});

test("validates page, page size and rejects unbounded or unknown query input", () => {
  assert.equal(parse({ page: "3", pageSize: "50" }).offset, 100);
  assert.equal(parse({ pageSize: "200" }).pageSize, TRADE_LIST_MAX_PAGE_SIZE);

  const cases = [
    [{ page: "0" }, "page"],
    [{ page: "-1" }, "page"],
    [{ page: "1.5" }, "page"],
    [{ page: "100001" }, "page"],
    [{ pageSize: "0" }, "pageSize"],
    [{ pageSize: "201" }, "pageSize"],
    [{ pageSize: "abc" }, "pageSize"],
    [{ unknown: "1" }, "unknown"],
    [{ accountId: "not-a-uuid" }, "accountId"],
    [{ search: "x".repeat(201) }, "search"],
    [{ side: "buy" }, "side"],
    [{ outcome: "unknown" }, "outcome"],
    [{ reviewStatus: "pending" }, "reviewStatus"],
    [{ executionGrade: "Z" }, "executionGrade"],
    [{ followedRules: "maybe" }, "followedRules"],
    [{ discipline: "neutral" }, "discipline"],
    [{ media: "none" }, "media"],
    [{ sort: "heap" }, "sort"],
    [{ from: "not-a-date" }, "from"],
    [{ from: "2026-02-01T00:00:00Z", to: "2026-01-01T00:00:00Z" }, "from"],
  ];
  for (const [values, field] of cases) {
    const result = parseTradeListQuery(params(values));
    assert.equal(result.ok, false, JSON.stringify(values));
    assert.equal(result.error.code, "INVALID_TRADE_QUERY");
    assert.equal(result.error.field, field);
  }
});

test("normalizes filters and execution grade", () => {
  const parsed = parse({
    accountId: "123e4567-e89b-42d3-a456-426614174000",
    search: "  eurusd  ",
    side: "long",
    outcome: "win",
    strategy: "Breakout",
    reviewStatus: "flagged",
    executionGrade: "b+",
    followedRules: "partial",
    discipline: "warning",
    media: "with-charts",
    from: "2026-01-01",
    to: "2026-02-01",
    sort: "pnl-asc",
  });
  assert.equal(parsed.search, "eurusd");
  assert.equal(parsed.executionGrade, "B+");
  assert.equal(parsed.from, "2026-01-01T00:00:00.000Z");
  assert.equal(parsed.to, "2026-02-01T00:00:00.000Z");
});

test("pagination metadata handles empty, middle and final pages", () => {
  assert.deepEqual(buildTradeListPagination({ page: 1, pageSize: 25, total: 0 }), {
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  const middle = buildTradeListPagination({ page: 2, pageSize: 25, total: 120 });
  assert.equal(middle.totalPages, 5);
  assert.equal(middle.hasNextPage, true);
  assert.equal(middle.hasPreviousPage, true);
  const last = buildTradeListPagination({ page: 5, pageSize: 25, total: 120 });
  assert.equal(last.hasNextPage, false);
  assert.equal(last.hasPreviousPage, true);
});

test("SQL is always user-scoped, parameterized and bounded", () => {
  const parsed = parse({ page: "2", pageSize: "25", search: "50%_off!", side: "short" });
  const sql = buildTradeListSql("user-1", parsed);

  assert.match(sql.rows.text, /WHERE t\.user_id = \$1/);
  assert.match(sql.rows.text, /LIMIT \$\d+ OFFSET \$\d+$/);
  assert.match(sql.rows.text, /ORDER BY t\.opened_at DESC, t\.id DESC LIMIT \$\d+ OFFSET \$\d+$/);
  assert.ok(sql.rows.values.includes("%50!%!_off!!%"));
  assert.equal(sql.rows.values.at(-2), 25);
  assert.equal(sql.rows.values.at(-1), 25);
  assert.doesNotMatch(sql.summary.text, /LIMIT|OFFSET/);
  assert.equal(sql.summary.text.includes("LIMIT"), false);
  assert.deepEqual(sql.summary.values, sql.rows.values.slice(0, -2));
  assert.equal(sql.summary.text.split("$").length - 1 > 0, true);
});

test("search escapes LIKE wildcards inside the bound parameter", () => {
  const parsed = parse({ search: "a%b_c!d" });
  const sql = buildTradeListSql("user-1", parsed);
  assert.equal(sql.rows.values[1], "%a!%b!_c!!d%");
  assert.match(sql.rows.text, /ILIKE \$2 ESCAPE '!'/);
});

test("all sorts include a deterministic unique tie-breaker", () => {
  for (const sort of ["date-desc", "date-asc", "pnl-desc", "pnl-asc"]) {
    const sql = buildTradeListSql("user-1", parse({ sort }));
    assert.match(sql.rows.text, /ORDER BY .*t\.id (ASC|DESC) LIMIT \$\d+ OFFSET \$\d+$/, sort);
  }
});

test("filters are appended as bound values and never as SQL fragments", () => {
  const parsed = parse({
    accountId: "123e4567-e89b-42d3-a456-426614174000",
    strategy: "'; DROP TABLE trades; --",
    outcome: "loss",
    reviewStatus: "unreviewed",
    discipline: "violation",
    from: "2026-01-01",
    to: "2026-02-01",
  });
  const sql = buildTradeListSql("user-1", parsed);
  assert.equal(sql.rows.values.includes("'; DROP TABLE trades; --"), true);
  assert.doesNotMatch(sql.rows.text, /DROP TABLE/);
  assert.match(sql.rows.text, /t\.pnl < 0/);
  assert.match(sql.rows.text, /review_status IS NULL/);
  assert.match(sql.rows.text, /rule_verdict = 'BLOCK'/);
});
