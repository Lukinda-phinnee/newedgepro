import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { splitSqlStatements } from "../src/lib/db/split-sql-statements.mjs";

test("SQL splitter preserves semicolons inside PL/pgSQL dollar-quoted bodies", async () => {
  const schema = await readFile(new URL("../src/lib/db/schema.sql", import.meta.url), "utf8");
  const statements = splitSqlStatements(schema);
  const trigger = statements.find((statement) => statement.includes("CREATE OR REPLACE FUNCTION invalidate_trade_submissions_for_rule_set"));

  assert.ok(trigger);
  assert.match(trigger, /RETURN OLD;[\s\S]*RETURN NEW;[\s\S]*\$\$ LANGUAGE plpgsql/);
  assert.equal(trigger.includes("CREATE TRIGGER rules_invalidate_trade_submissions"), false);
});

test("SQL splitter ignores semicolons in strings and comments", () => {
  const statements = splitSqlStatements("-- comment;\nSELECT 'a;b'; /* block; /* nested; */ comment */ SELECT E'a\\';b'; SELECT \"semi;colon\";");
  assert.equal(statements.length, 3);
});

test("SQL splitter rejects unterminated quoted content", () => {
  assert.throws(() => splitSqlStatements("SELECT $$unfinished"), /unterminated/);
});
