# Staging Authentication Configuration — EdgePro

- Date: 2026-12-16
- Status: **Staging Neon Auth is enabled; no staging application origin is
  trusted yet. No hosted login/session test has run.**
- Related: [`staging-topology.md`](./staging-topology.md),
  [`staging-provisioning-guide.md`](./staging-provisioning-guide.md),
  [`hosting-platform-decision.md`](./hosting-platform-decision.md)

## What the application actually uses

- `trading-journal/src/lib/auth/server.ts:8-31` creates the Neon Auth server
  instance with:
  - `NEON_AUTH_BASE_URL`
  - `NEON_AUTH_COOKIE_SECRET`
  - no development fallback: the server throws if either is missing.
- `trading-journal/src/lib/auth/client.ts:3-6` creates a same-origin auth client
  (`createAuthClient()` with no arguments); browser requests go through
  `/api/auth/[...path]`.
- `trading-journal/src/app/api/auth/[...path]/route.ts` proxies the auth
  requests and methods to Neon Auth. It has a local-HTTP cookie compatibility
  path only when `NODE_ENV !== "production"` and the host is localhost.
- `trading-journal/src/proxy.ts:5-49` protects non-public pages with
  `auth.middleware({ loginUrl: "/sign-in" })`. Public pages are `/`, `/sign-in`,
  `/sign-up`, `/legal`, and `/api/auth`; API routes bypass the redirect and
  return their own JSON errors. The matcher excludes Next static assets and
  common image/font extensions (`src/proxy.ts:52-62`).
- `NEXT_PUBLIC_APP_URL` and `NEON_AUTH_JWKS_URL` are present in the local
  environment but are **not read by the current auth code**. Do not treat them
  as required staging configuration or as a substitute for the two variables
  above.

## Staging identity and isolation

- Neon project: `shy-hill-10104749` (staging)
- Branch: `staging`
- Branch ID: `br-shiny-resonance-besr44te`
- Database: `neondb`
- Neon Auth base URL:
  `https://ep-restless-base-begjophp.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth`
- Neon Auth provider reported by the staging project: `better_auth`
- Existing Neon Auth trusted domains: **none**
- Staging users: **0** (read-only verification)

The local `trading-journal/.env.local` points at the **production** project
`flat-shadow-42631545`. It must not be copied, loaded, or used for staging
auth, builds, or migrations. Generate a fresh cookie secret for staging; do not
reuse the production one.

## Required staging environment variables

| Variable | Classification | Value source / handling |
|---|---|---|
| `NEON_AUTH_BASE_URL` | Required at runtime | Use the staging branch auth URL above. Do not use the production project's auth URL. |
| `NEON_AUTH_COOKIE_SECRET` | Required at runtime, secret | Generate a new random secret in the hosting secret manager / operator shell. Never write it to a committed file or print it. Do not reuse production or `.env.local`. |
| `DATABASE_URL` | Required at runtime | Pooled staging database URL. This is the app database; Neon Auth's managed tables live in the same staging branch. |
| `NEXT_PUBLIC_APP_URL` | Optional / currently unused | May be set to the final staging origin for future links; it does not configure callbacks or trusted origins. |

Do not set `DATABASE_URL_UNPOOLED` in the runtime environment. Do not set
`JWT_SECRET` or add production auth credentials.

## Manual configuration steps

1. Connect the application to the temporary Netlify staging origin
   (`https://<site>.netlify.app` or the team's assigned staging hostname). The
   origin must be known before it can be trusted.
2. In the staging Neon Auth project, add the exact staging origin as a trusted
   domain. The documented CLI form, from this environment's Neon CLI, is:
   ```sh
   neon neon-auth domain add "<https://staging-origin>" \
     --project-id shy-hill-10104749 --branch staging
   ```
   The exact hostname placeholder must be replaced with the real staging
   origin. This command is **not executed** by this handoff and requires Neon
   authorization plus an existing hosted origin. Check the current CLI help if
   the installed CLI version differs.
3. Set the two auth variables and the pooled staging `DATABASE_URL` in Netlify's
   environment/secret configuration for the staging site only. If preview
   deployments are enabled, either disable them or give each preview its own
   isolated environment and trusted origin.
4. Set `NODE_ENV=production` for the deployed runtime. The localhost HTTP cookie
   compatibility path must not activate in staging.
5. For any future external identity provider (none is configured in the current
   repository), confirm its callback URL in the Neon Auth dashboard at that
   time. Do not invent callback paths or providers now.
6. Do not rotate or copy the production Groq key as part of auth setup.

## Post-deploy verification (manual; NOT RUN)

- [ ] `/sign-up` creates a synthetic staging-only user.
- [ ] `/sign-in` and `/sign-out` work over HTTPS.
- [ ] `Set-Cookie` uses the `__Secure-neon-auth.*` prefix in production; no
      non-Secure auth cookie is emitted by the staging host.
- [ ] A protected page redirects to `/sign-in` when signed out.
- [ ] A protected page renders for the synthetic user after sign-in.
- [ ] Session persistence survives a new browser context/reload; `GET
      /api/auth/ok` and an authenticated session check succeed.
- [ ] An unauthenticated API request returns JSON 401 rather than an HTML
      redirect (for example, `/api/accounts`).
- [ ] A protected API request from a different user cannot access the first
      user's data.
- [ ] The auth response and app response expose `x-request-id`.
- [ ] No production user/session data is accessible from staging.

These are manual acceptance checks for the first authorized deployment; the
handoff report must keep them **NOT RUN** until a real staging host exists.
