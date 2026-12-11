/** Apply additive schema for account profile preferences.
 * Run with: node --env-file=.env.local src/lib/db/migrate-profile.mjs
 */
import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!dbUrl) throw new Error("Neither DATABASE_URL_UNPOOLED nor DATABASE_URL is set");

const sql = neon(dbUrl);
await sql.query(`CREATE TABLE IF NOT EXISTS user_profile_settings (
  user_id TEXT PRIMARY KEY,
  phone_number VARCHAR(32),
  phone_country_code VARCHAR(5) NOT NULL DEFAULT '+1',
  phone_region VARCHAR(2) NOT NULL DEFAULT 'US',
  timezone VARCHAR(80) NOT NULL DEFAULT 'Europe/Paris',
  time_format VARCHAR(4) NOT NULL DEFAULT '24h' CHECK (time_format IN ('12h', '24h')),
  currency_display CHAR(3),
  theme VARCHAR(8) NOT NULL DEFAULT 'dark' CHECK (theme IN ('light', 'dark', 'system')),
  avatar_data TEXT,
  pre_market_routine JSONB,
  during_market_routine JSONB,
  post_market_routine JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`);
await sql.query("ALTER TABLE user_profile_settings ADD COLUMN IF NOT EXISTS phone_country_code VARCHAR(5) NOT NULL DEFAULT '+1'");
await sql.query("ALTER TABLE user_profile_settings ADD COLUMN IF NOT EXISTS phone_region VARCHAR(2) NOT NULL DEFAULT 'US'");
await sql.query("ALTER TABLE user_profile_settings ADD COLUMN IF NOT EXISTS theme VARCHAR(8) NOT NULL DEFAULT 'dark'");
await sql.query("ALTER TABLE user_profile_settings ADD COLUMN IF NOT EXISTS pre_market_routine JSONB");
await sql.query("ALTER TABLE user_profile_settings ADD COLUMN IF NOT EXISTS during_market_routine JSONB");
await sql.query("ALTER TABLE user_profile_settings ADD COLUMN IF NOT EXISTS post_market_routine JSONB");
await sql.query(`CREATE TABLE IF NOT EXISTS app_information (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  app_name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  version VARCHAR(40) NOT NULL,
  environment VARCHAR(32) NOT NULL DEFAULT 'production',
  support_email VARCHAR(255),
  website_url TEXT,
  privacy_url TEXT,
  terms_url TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`);
await sql.query(`INSERT INTO app_information (id, app_name, description, version)
  VALUES (1, 'EdgePro', 'Trading journal and performance workspace.', '1.0.0')
  ON CONFLICT (id) DO NOTHING`);
await sql.query("ALTER TABLE app_information ADD COLUMN IF NOT EXISTS environment VARCHAR(32) NOT NULL DEFAULT 'production'");
await sql.query("UPDATE app_information SET version = '1.0.0', environment = 'production' WHERE id = 1 AND version = '0.1.0'");
await sql.query(`CREATE TABLE IF NOT EXISTS legal_documents (
  slug VARCHAR(60) PRIMARY KEY,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  source_url TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`);
await sql.query("ALTER TABLE legal_documents ADD COLUMN IF NOT EXISTS version VARCHAR(40) NOT NULL DEFAULT '1.0.0'");
await sql.query(`CREATE TABLE IF NOT EXISTS legal_document_versions (
  slug VARCHAR(60) NOT NULL,
  version VARCHAR(40) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  content_sha256 CHAR(64) NOT NULL,
  effective_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (slug, version),
  UNIQUE (slug, content_sha256)
)`);
await sql.query(`CREATE TABLE IF NOT EXISTS legal_acceptances (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id TEXT NOT NULL,
  terms_version VARCHAR(40) NOT NULL,
  privacy_version VARCHAR(40) NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, terms_version, privacy_version)
)`);

const legalDocuments = [
  ["terms-of-service", "Terms of Service", "terms-of-service.md", "2026-12-11"],
  ["privacy-policy", "Privacy Policy", "privacy-policy.md", "2026-12-11"],
  ["risk-policy", "Trading Risk Notice", "risk-policy.md", "2026-12-11"],
  ["cookie-policy", "Cookie and Browser Storage Notice", "cookie-policy.md", "2026-12-11"],
];
for (const [slug, title, fileName, version] of legalDocuments) {
  const body = readFileSync(new URL(`../../content/legal/${fileName}`, import.meta.url), "utf8");
  const contentHash = createHash("sha256").update(body).digest("hex");
  const [current] = await sql.query("SELECT version, title, body FROM legal_documents WHERE slug = $1 LIMIT 1", [slug]);
  const [publishedVersion] = await sql.query("SELECT content_sha256 FROM legal_document_versions WHERE slug = $1 AND version = $2 LIMIT 1", [slug, version]);
  if (publishedVersion && publishedVersion.content_sha256.trim() !== contentHash) {
    throw new Error(`Legal document ${slug} changed without a version update (current version: ${version}).`);
  }
  if (current && current.body !== body) {
    const previousHash = createHash("sha256").update(current.body).digest("hex");
    const previousVersion = current.version || `legacy-${previousHash.slice(0, 12)}`;
    await sql.query("INSERT INTO legal_document_versions (slug, version, title, body, content_sha256) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING", [slug, previousVersion, current.title || title, current.body, previousHash]);
  }
  await sql.query("INSERT INTO legal_document_versions (slug, version, title, body, content_sha256) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING", [slug, version, title, body, contentHash]);
  await sql.query("INSERT INTO legal_documents (slug, title, body, source_url, version, updated_at) VALUES ($1, $2, $3, NULL, $4, NOW()) ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body, source_url = NULL, version = EXCLUDED.version, updated_at = NOW()", [slug, title, body, version]);
}
console.log("Profile, app information, legal document versions, and consent ledger are ready.");
