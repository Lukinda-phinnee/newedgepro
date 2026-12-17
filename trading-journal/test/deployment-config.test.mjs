import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(appRoot, "..");
const read = (relativePath) => fs.readFileSync(path.join(appRoot, relativePath), "utf8");

test("unauthenticated debug environment route is removed", () => {
  assert.equal(fs.existsSync(path.join(appRoot, "src/app/api/debug-env/route.ts")), false);
});

test("AI routes do not read .env.local at runtime", () => {
  const routes = [
    "src/app/api/sanctuary/serenity/route.ts",
    "src/app/api/plans/copilot/route.ts",
  ];
  for (const route of routes) {
    const source = read(route);
    assert.doesNotMatch(source, /\.env\.local/, route);
    assert.doesNotMatch(source, /\bdotenv\b/, route);
    assert.match(source, /process\.env\.GROQ_API_KEY/, route);
  }
});

test("environment example documents active variables only and contains no committed secret", () => {
  const example = read(".env.example");
  assert.doesNotMatch(example, /JWT_SECRET/, "stale legacy JWT_SECRET must be removed");
  assert.doesNotMatch(example, /debug-env/);
  assert.doesNotMatch(example, /gsk_[A-Za-z0-9]+/, "provider key must not be committed");
  assert.match(example, /DATABASE_URL=/);
  assert.match(example, /NEON_AUTH_BASE_URL=/);
  assert.match(example, /NEON_AUTH_COOKIE_SECRET=/);
});

test("CI workflow does not inject a stale JWT_SECRET", () => {
  const workflow = fs.readFileSync(path.join(repoRoot, ".github/workflows/verify-build.yml"), "utf8");
  assert.doesNotMatch(workflow, /JWT_SECRET/);
});

test("deployment documentation set exists", () => {
  const docs = [
    "docs/deployment/staging-architecture.md",
    "docs/deployment/staging-environment.md",
    "docs/deployment/staging-operations-runbook.md",
    "docs/deployment/PHASE_4_STAGING_ACCEPTANCE_REPORT.md",
  ];
  for (const doc of docs) {
    const fullPath = path.join(repoRoot, doc);
    assert.equal(fs.existsSync(fullPath), true, `${doc} must exist`);
    assert.ok(fs.statSync(fullPath).size > 200, `${doc} must contain real content`);
  }
});
