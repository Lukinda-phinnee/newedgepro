# Staging Storage Configuration — EdgePro

- Date: 2026-12-16
- Status: **No staging bucket exists and no staging storage credentials are
  configured. Storage is optional for the core staging smoke tests.**
- Related: [`staging-topology.md`](./staging-topology.md),
  [`staging-provisioning-guide.md`](./staging-provisioning-guide.md)

## Current implementation

- `trading-journal/src/lib/storage/index.ts:3-30` resolves credentials lazily,
  accepting the canonical `STORAGE_*` names first and then legacy aliases
  (`S3_*`, `APP_AWS_*`, `AWS_*`). The bucket is
  `STORAGE_BUCKET || S3_BUCKET || "assets"` (`src/lib/storage/index.ts:61`).
- The S3 client is constructed only when storage is used
  (`src/lib/storage/index.ts:34-51`). Missing access/secret credentials throw;
  upload routes then return HTTP 500. There is no local-filesystem fallback.
- Note attachments:
  `trading-journal/src/app/api/notes/documents/[documentId]/uploads/route.ts`
  authenticates the user, checks document ownership, accepts PNG/JPEG/GIF/WebP
  up to **8 MB**, uploads to `trader-notes/<userId>/<uuid>.<ext>`, then inserts
  an `note_attachments` row.
- Covers:
  `trading-journal/src/app/api/notes/[workspaceId]/cover-upload/route.ts` uses
  the same bucket and is also limited to **8 MB**.
- Retrieval:
  `trading-journal/src/app/api/notes/files/[...objectKey]/route.ts` verifies a
  matching `note_attachments`/`note_media` row for the signed-in user and then
  redirects to a presigned `GetObject` URL valid for 300 seconds.
- **There is no application-level key-prefix setting** (no `STORAGE_PREFIX`).
  A shared bucket cannot be isolated by key prefix through configuration. Use
  a dedicated staging bucket.
- No `STORAGE_*` variables were added to the staging Neon project, and no
  object-storage bucket was created. The Neon project's bucket list is empty.

## Isolation rule

The staging bucket must be separate from production. Do not reuse production
`AWS_*`/`S3_*`/`APP_AWS_*` credentials, bucket names, IAM users, or access
keys. Do not set legacy aliases in staging when the canonical `STORAGE_*` names
are configured; the fallback order makes a stray production `AWS_*` variable a
real mixing risk.

The bucket should be private (public access blocked), encrypted at rest using
the provider default, and scoped to staging-only IAM credentials. The current
application only needs object write (`PutObject`) and object read
(`GetObject`/presigned GET); no listing, delete, or bucket-administration
permission is required by the current code.

## Manual provisioning steps (not executed)

1. Decide whether attachments/covers are in scope for staging. If not, leave
   all storage variables unset and exclude the note attachment/cover tests from
   acceptance. Core journal, trades, accounts, governance, pagination, and
   settings do not require S3.
2. If in scope, authorize and create a private, staging-only S3-compatible
   bucket in a region close to the staging application and database. The
   existing client can use an AWS S3 bucket or another S3-compatible endpoint
   by setting `STORAGE_ENDPOINT_URL`; no provider is selected or provisioned by
   this task.
3. Create staging-only credentials with the minimum permissions above. Store
   them in the hosting secret manager; never commit them or print them.
4. Before enabled-object tests, fix the request-size mismatch: both upload
   routes accept 8 MB while the selected Netlify host buffers at most 6 MB
   (effectively less for multipart overhead). Either lower the application
   limit to a host-safe value (for example, 4 MB) or implement direct
   presigned-upload to storage. The current `formData()` buffering flow is not
   compatible with near-limit files on Netlify.
5. Set the following variables for the staging site only:

   | Variable | Required when storage is used | Notes |
   |---|---|---|
   | `STORAGE_ACCESS_KEY_ID` | Yes | Staging-only credential. Do not use `AWS_ACCESS_KEY_ID` fallback. |
   | `STORAGE_SECRET_ACCESS_KEY` | Yes | Staging-only secret; mark secret in hosting UI. |
   | `STORAGE_REGION` | Yes | Bucket region. |
   | `STORAGE_BUCKET` | Yes | Dedicated staging bucket. Do not rely on the `"assets"` default. |
   | `STORAGE_ENDPOINT_URL` | Only for non-AWS S3-compatible service | Set only if the chosen provider requires an S3 endpoint; force-path-style is enabled when set. |

6. Do not copy production storage variables from `.env.local` or the production
   host. Do not expose storage credentials to build-time output.
7. Verify on the staging host:
   - [ ] Upload a small synthetic PNG as the staging test user; response is 201
         and the object appears in the staging bucket only.
   - [ ] The attachment row references that staging object key and user.
   - [ ] Fetch through the authenticated file route; redirect target is a
         short-lived signed URL and the object loads.
   - [ ] An unauthenticated request is rejected (401), and another user cannot
         retrieve the object.
   - [ ] An oversize file is rejected cleanly by the app or by the host with a
         documented response; the 8 MB/6 MB mismatch is not left ambiguous.
   - [ ] Production bucket credentials/objects are unreachable.

All verification boxes above are **NOT RUN** until a staging bucket and host
exist. Creating the bucket, IAM credentials, or any storage configuration is an
external action requiring explicit authorization; none was performed here.
