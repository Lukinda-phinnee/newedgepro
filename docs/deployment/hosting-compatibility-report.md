# Hosting Compatibility Report — EdgePro Staging

- Date: 2026-12-16
- Intended host: **Netlify** (see
  [`hosting-platform-decision.md`](./hosting-platform-decision.md))
- Scope: repository and build compatibility. No exterior hosting account or
  staging URL exists in this task; any row marked **NOT RUN** or **BLOCKED** was
  not verified on a real host.

## Application requirements observed

- **Framework:** Next.js 16.4.2 with React 19.3.0, App Router, server
  components, route handlers, and Node runtime route handlers. No Edge-runtime
  API usage was found.
- **Next configuration:** `cacheComponents: true` and
  `partialPrefetching: true` (`trading-journal/next.config.ts:5-6`), plus a
  Tailwind CSS Turbopack loader rule (`trading-journal/next.config.ts:8-14`).
- **Authentication:** Neon Auth (`@neondatabase/auth`) with a same-origin
  `/api/auth/[...path]` proxy. The proxy requires a base URL and cookie secret;
  no development fallback credential was found. Page requests are protected by
  `auth.middleware({ loginUrl: "/sign-in" })`
  (`trading-journal/src/proxy.ts:5`).
- **Database:** Neon serverless HTTP driver using pooled `DATABASE_URL` for
  application queries (`trading-journal/src/lib/db/index.ts:1-29`). No TCP
  socket or long-lived connection pool is required. Unpooled connections are
  for migrations only.
- **Storage:** Private S3-compatible object storage is optional for note
  attachments and cover images. The client resolves credentials and
  `ASSETS_BUCKET` lazily; the current code has no application-level key-prefix
  setting (`trading-journal/src/lib/storage/index.ts:3-61`).
- **AI providers:** Groq, Gemini, and OpenAI are called server-side from
  request-time environment variables. Calls are bounded in application code
  (no streaming). The existing providers are preserved; no provider was changed.
- **FX provider:** OANDA is called server-side through the existing provider
  abstraction. OANDA credentials are unavailable. The default environment is
  `practice` only if `OANDA_ENVIRONMENT=practice` is set; otherwise the
  provider can select live. No live OANDA verification was performed or
  claimed.
- **Other runtime needs:** No queue, cron worker, WebSocket, or durable local
  filesystem dependency was found. Logging is structured and sanitized
  server-side; request correlation uses `x-request-id`. Host log retention and
  alerting are not yet verified.

## Compatibility matrix

| Area | Requirement | Repository evidence | Status |
|---|---|---|---|
| Node runtime | Node 22+ (Kysely dependency floor `>= 22.0.0`) | `netlify.toml` sets `NODE_VERSION=22`. Local CI and Amplify files were aligned to Node 22 during this handoff. | **PASS (configuration)**; live runtime **NOT RUN** |
| Install | `npm install --legacy-peer-deps` | `netlify.toml` sets `NPM_FLAGS`. `postinstall` patches two UI packages. A clean, host-equivalent install was not performed. | **NOT RUN (clean install)** |
| Build | `npm run build` in `trading-journal` | Existing `netlify.toml` command. Isolated production build with the webpack builder passed. | **PASS (isolated)**; Netlify build **NOT RUN** |
| Next 16 + adapter | Next.js server/route handlers via `@netlify/plugin-nextjs` | Plugin declared (`^5.16.10`). Official Netlify/docs evidence indicates a current Next.js adapter path, but the resolved adapter/Next 16.4.2 combination has not been deployed. | **BLOCKED (no host)** |
| Cache Components / prefetching | `cacheComponents: true`, `partialPrefetching: true` | Present in `next.config.ts`. No host-level validation. | **NOT RUN (host)** |
| Build-time generated routes | No stale removed routes | Local stale `.next` types referenced removed `/api/debug-env`; an isolated source copy generated fresh route types and built without that route. Do not reuse stale `.next` output on the host. | **PASS (isolated)** |
| Database | Pooled HTTP connection; no `DATABASE_URL_UNPOOLED` at runtime | Neon serverless driver selected in `src/lib/db/index.ts`. Staging DB is reachable and migrated. | **PASS (staging DB)**; host connection **NOT RUN** |
| Auth | Same-origin proxy; cookie secret; trusted origin | `src/lib/auth/server.ts:8-31` requires `NEON_AUTH_BASE_URL` and `NEON_AUTH_COOKIE_SECRET`. Neon Auth is enabled on the staging branch. Trusted domains are currently empty. | **BLOCKED (add hosted origin)** |
| Storage (optional) | Private S3-compatible bucket, staging-only credentials | No bucket exists on the staging Neon project. Storage credentials are absent for staging. Upload routes accept 8 MB; Netlify buffers 6 MB. | **BLOCKED (out of scope unless provisioned)** |
| Upload request size | Must fit hosting request body limit | `uploads/route.ts:20` and `cover-upload/route.ts:20` permit 8 MB; Netlify buffered limit is 6 MB. | **FAIL for attachment acceptance** until fixed or excluded |
| AI calls | Non-streaming, bounded | Provider code has timeouts/retry bounds; no provider credential was set or rotated. | **PASS (code)**; timeout behavior on host **NOT RUN** |
| OANDA FX | Provider abstraction preserved; no fabricated rates | No OANDA credentials. Provider defaults must be pinned to `OANDA_ENVIRONMENT=practice` when credentials become available. | **BLOCKED (credentials unavailable)** |
| Health checking | Startup/liveness signal | No `/api/health` route exists. `/`, `/sign-in`, and `/api/auth/ok` can be used for initial probes; `/api/auth/ok` tests the auth proxy, not application databases. | **NOT RUN (host)**; no dedicated health endpoint |
| Logs | Sanitized logs + request ID propagation | Implemented in app code (`x-request-id`, sanitized structured logging). Host log delivery/retention was not verified. | **PASS (code)**; host **NOT RUN** |
| CSV export | Defined product requirement or deferred | No CSV export route, library, or tests found in the current application. Product docs do not define it as a Phase 4.3 requirement. | **DEFERRED** (not implemented) |
| Preview environments | Must not share production writes or secrets | Not configured. If previews are enabled, they need staging-only variables and each origin must be trusted, or previews must be disabled. | **BLOCKED / decision required** |

## Local verification evidence

- **Tests:** 15 test files, 137 passing tests and 0 failures, run with the
  repository's Node test runner using direct `node test/<file>.test.mjs`
  invocations. The full `npm test` command is sensitive to the local Windows
  sandbox's process-spawn policy; direct file execution produced the baseline.
- **TypeScript:** `tsc --noEmit --incremental false` passed with a temporary
  verification tsconfig that excluded stale generated `.next` route types and
  supplied Next's standard image-module references. The temporary files are
  verification scaffolding and were not committed.
- **Isolated production build:** `next build --webpack` exited 0, generated 49
  static pages, and emitted the current route set (no `/api/debug-env`). It ran
  in a temporary source copy with safe dummy environment values, excluding
  `.env.local`. The default Turbopack builder failed in that copy because the
  copied `node_modules` was a junction outside the temporary root ("Could not
  find the Next.js package"); that failure is specific to the verification
  setup, not evidence of an application defect. Netlify must be checked with
  its own dependency layout.
- **Lint:** ESLint on the current working-tree TypeScript/TSX/script/test set
  reported 11 errors and 49 warnings. All 11 errors are in pre-existing UI
  components and predate the Phase 4.3 handoff changes; the non-UI
  application/script/test files have 0 errors and 4 warnings. They must not be
  mistaken for new Phase 4.3 regressions. A production host should not be
  considered clean of baseline lint debt; see the handoff report for the exact
  files and the manual follow-up.

## Conditions to verify on first authorized Netlify deploy

1. Confirm the resolved `@netlify/plugin-nextjs` version and that the site
   build uses Node 22. Pin the adapter after successful verification.
2. Confirm a clean install (not a reused local `node_modules`) and whether the
   build uses Turbopack or the webpack fallback. The repository build command is
   `npm run build`.
3. Confirm Node middleware/proxy runs correctly on the host and that
   unauthenticated pages redirect to `/sign-in`, API routes return JSON 401
   rather than an HTML redirect, and the request ID response header is present.
4. Set only staging values in Netlify: pooled `DATABASE_URL`,
   `NEON_AUTH_BASE_URL`, and a newly generated `NEON_AUTH_COOKIE_SECRET`.
   Do not add `DATABASE_URL_UNPOOLED`. Do not copy `.env.local`.
5. Add the generated staging origin to the staging Neon Auth trusted domains.
6. Set `OANDA_ENVIRONMENT=practice` if and when practice credentials are
   provided; until then keep FX live checks **BLOCKED**.
7. Confirm the function timeout covers the application AI budget before testing
   timeout behavior. Do not interpret a platform timeout as an application
   provider failure.
8. If previews are enabled, isolate their environment and trusted origins or
   disable previews. If attachments are in scope, provision a separate staging
   bucket and resolve the 8 MB/6 MB request-size mismatch first.
9. Confirm database and storage namespace isolation from production; verify no
   production credentials are present in site settings or build logs.

## Known non-blockers for initial staging

- Note attachments/covers can be excluded from initial smoke tests; the core
  trading journal, auth, accounts, trades, governance, pagination, and settings
  do not require object storage.
- CSV export is not implemented and is not a staging acceptance prerequisite in
  this handoff; document it as deferred rather than claiming it passes.
- A custom domain is not required for initial staging.

## References

- Netlify Next.js overview:
  https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/
- Netlify function configuration:
  https://docs.netlify.com/build/functions/configuration/
- Netlify environment variables and secrets:
  https://docs.netlify.com/build/environment-variables/secrets-controller/
- AWS Amplify SSR support and quotas:
  https://docs.aws.amazon.com/amplify/latest/userguide/ssr-supported-features.html ,
  https://docs.aws.amazon.com/amplify/latest/userguide/quotas-chapter.html
