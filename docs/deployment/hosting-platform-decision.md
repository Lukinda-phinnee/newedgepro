# Hosting Platform Decision — EdgePro Staging

- Date: 2026-12-16
- Status: **Repository decision recorded; external connection not performed.**
- Scope: staging only. Production hosting is not selected or authorized here.

## Decision

**Recommended primary staging platform: Netlify**, using the existing
`netlify.toml` and `@netlify/plugin-nextjs` configuration.

No Netlify site was created or changed in this task. No hosting account, CLI
session, API token, or GitHub App authorization was available. The decision is
therefore a repo-level recommendation, not evidence that the application is
deployed or that Netlify accepts the production build.

## Why Netlify

1. The repository already has a staging-shaped Netlify configuration:
   `netlify.toml` sets base `trading-journal`, build command `npm run build`,
   publish `.next`, Node 22, and the official Next.js adapter plugin.
2. The application is a Next.js 16.4.2 server application with server
   components, route handlers, middleware-style auth protection, and no
   WebSocket, queue, or long-running background workload. Netlify's Next.js
   runtime is a direct fit; the site needs only Node 22 and environment
   variables.
3. Node 22 is already requested by `netlify.toml`. This matters because the
   installed Kysely dependency reached through Neon Auth requires Node
   `>= 22.0.0`, even though Next.js itself only requires `>= 20.9.0`.
4. Netlify avoids adopting a second cloud-provider control plane for this
   staging step. The application already depends on Neon and optionally S3;
   adding AWS Amplify would introduce AWS hosting credentials and a second IAM
   surface, while Vercel would introduce a third vendor without an existing
   account or configuration.
5. There are no streaming AI responses in the current implementation; AI calls
   are bounded server-side. This removes a common serverless-hosting objection.

The decision does not claim that live compatibility has been verified. The
first deploy must confirm the adapter version, Node runtime, function timeout,
middleware behavior, staging origin, and log delivery against the real site.

## Options evaluated

| Option | Existing repository fit | Next.js / operational fit | Decision |
|---|---|---|---|
| **Netlify** | `netlify.toml` and `@netlify/plugin-nextjs ^5.16.10`; Node 22; base `trading-journal`; publish `.next`. | Official Next.js adapter route; supports the app's server-rendered and route-handler model. Account access and a clean build trigger are still required. | **Selected primary** |
| **AWS Amplify Hosting** | `amplify.yml` exists, but this tree originally used Node 20, writes a broad set of environment variables into `.env.production`, and has no verified Next.js 16 adapter behavior. | Could be made to work, but requires AWS account access, Node 22 alignment, environment capture hardening, and live verification. It also adds AWS IAM/credential scope alongside optional S3 storage. | **Conditional fallback only** |
| **Vercel** | No repository configuration or account integration found. | Strong Next.js fit, but adds a third vendor and a new account. The Hobby plan is non-commercial; any paid plan needs explicit authorization. | **Not selected** |
| **Self-hosted Node/container** | No container image, process manager, reverse proxy, TLS, or host exists in the repository. | Technically possible with Node 22, but requires a provisioned host, TLS/domain, secrets, patching, backups, and monitoring. That is more infrastructure than this handoff authorizes. | **Not selected** |
| **Neon Functions** | Not a Next.js hosting target for this application. | Would require moving route handlers out of the Next.js server and reworking auth/proxy assumptions. Not a low-change staging option. | **Not selected** |

## Compatibility conditions for Netlify

These are conditions to verify at the first authorized deployment, not claims
that the hosted deployment passed:

- **Node 22 for build and runtime.** `netlify.toml` requests `NODE_VERSION=22`.
  The local tree's CI and Amplify configuration were aligned to Node 22 during
  this handoff because Node 20 does not satisfy the Kysely dependency floor.
- **Install command.** `NPM_FLAGS="--legacy-peer-deps"` is required by the
  current dependency graph. A clean install under the real host build image has
  not been observed.
- **Next.js adapter.** `@netlify/plugin-nextjs` is declared as a range
  (`^5.16.10`). The first deploy must confirm the resolved adapter supports Next
  16.4.2, including `cacheComponents` and `partialPrefetching`. Pin the tested
  adapter version (or rely on the lockfile) after verification.
- **No local disk persistence.** Uploaded files go to S3-compatible object
  storage. Notes attachments/covers are optional and require a separate staging
  bucket before they can be tested.
- **6 MB request limit.** Note image upload routes currently accept up to 8 MB
  and read the multipart body with `formData()`. Netlify's buffered request
  limit is 6 MB, so near-limit uploads can be rejected before the application
  validates them. Attachments must remain out of the initial smoke scope until
  the limit is reduced to 4 MB or the upload flow is changed (for example, a
  presigned direct-to-S3 PUT).
- **Function timeout.** AI provider calls are bounded in application code, but
  no route declares a platform `maxDuration`. Confirm the site's function
  timeout is at least the application's maximum budget before testing AI
  timeout behavior.
- **Auth origin.** The generated `*.netlify.app` staging origin must be added
  to the staging Neon Auth trusted domains. `NEXT_PUBLIC_APP_URL` is not read
  by the current application code.
- **Secret isolation.** Do not import production parameters or `.env.local`.
  Use only the staging Neon project, staging-only auth secret, and staging-only
  storage credentials. Do not expose `DATABASE_URL_UNPOOLED` to the runtime.
- **No custom domain required.** A default Netlify staging hostname is
  sufficient. A custom hostname would require DNS authority and an additional
  trusted-domain update.

## Access and authorization still required

The following human actions are required before any external change:

1. **Netlify account and role.** An account owner/developer with permission to
   create or connect a site, set site environment variables (secret flags),
   and trigger deployments. No Netlify CLI session or token is available in
   this environment.
2. **GitHub authorization.** Approval to install/authorize the Netlify GitHub
   App for the repository, or use an approved deploy branch. The repository
   was not pushed and no branch protection or deployment authorization was
   changed.
3. **Repository integration decision.** A reviewed commit containing the
   staging fixes and documentation. The working tree is intentionally still
   uncommitted; this task did not commit or push.
4. **Neon access.** Access to the existing staging project
   `shy-hill-10104749` / branch `staging` to add the staging origin to its Auth
   trusted domains. The branch already exists and has no genuine user data.
5. **Billing confirmation.** The account owner must confirm whether the chosen
   Netlify team/plan is free or paid and authorize any charge. No paid
   infrastructure was created by this task.
6. **Optional custom domain.** Only if a custom staging hostname is desired:
   DNS ownership and the corresponding trusted-domain update.
7. **Optional object storage.** Only if note attachments/covers are in scope:
   a staging-only private bucket and scoped credentials, created outside this
   task.

## Alternatives that would require a new decision

Amplify remains a fallback only after an explicit decision to use AWS, a Node
22 build check, and removal of the broad `.env.production` capture in
`amplify.yml`. Vercel requires an account and a commercial-plan decision before
it can host this application. Self-hosting requires a provisioned host and
operational ownership. None of these were started.

## References inspected

- Netlify Next.js overview:
  https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/
- Netlify function configuration:
  https://docs.netlify.com/build/functions/configuration/
- Netlify environment variables and secrets:
  https://docs.netlify.com/build/environment-variables/secrets-controller/
- AWS Amplify SSR support:
  https://docs.aws.amazon.com/amplify/latest/userguide/ssr-supported-features.html
- AWS Amplify quotas:
  https://docs.aws.amazon.com/amplify/latest/userguide/quotas-chapter.html
- AWS Amplify environment variables:
  https://docs.aws.amazon.com/amplify/latest/userguide/access-env-vars.html

Platform limits and plan terms can change; the account owner must recheck them
at connection time.
