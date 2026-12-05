/**
 * Run with: node --env-file=.env.local src/lib/db/migrate.mjs
 * Uses DATABASE_URL_UNPOOLED (direct connection) as required for DDL migrations.
 */
import { neon } from "@neondatabase/serverless";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { splitSqlStatements } from "./split-sql-statements.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!dbUrl) {
  throw new Error("Neither DATABASE_URL_UNPOOLED nor DATABASE_URL is set");
}
const sql = neon(dbUrl);
const schema = readFileSync(join(__dirname, "schema.sql"), "utf-8");

// Split on statement boundaries and run each non-empty statement
const statements = splitSqlStatements(schema);

console.log("Running database schema migrations...");
for (const stmt of statements) {
  await sql.query(stmt);
}
console.log("✓ Schema migration complete");

