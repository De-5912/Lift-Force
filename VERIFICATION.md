# Verification record

## Operation Liftwork III production release • 24 December 2026

**Release decision** — **Released to production** on [https://lift-force.vercel.app](https://lift-force.vercel.app) following explicit owner authorization of the revised 2-migration set. PR #3 (`feature/liftwork-product-expansion` @ `5f280d5`) merged into `main` at `f84aa51b3d95c1c2a346ef3db9ed3eff0407b577` (GitHub Actions CI run `51622157871` passed); Vercel production deployment `dpl_8JX1bCFepH61VZ6V9VyxUnFuKPrY` (`READY`, promoted to `lift-force.vercel.app`; rollback baseline `d24390a`, `dpl_4ktFWYW2Z2hpbcVk1o8uH7Vzs9Uq`).

### Encrypted backups & independent key validation

- Re-encrypted the prior pre-PR #2 production backup using the independently managed `LIFTWORK_BACKUP_ENCRYPTION_KEY`: `prod-backup-kjqnwbrtubauyqkqwqap-pre-pr2-rekeyed.enc.json` (`352,930` encrypted bytes / `264,191` plaintext bytes, exact SHA-256 prefix `b8ceeb6020cfed2b`, legacy `service_role` key verified rejected), retained in Antigravity Project Resources outside Git.
- Captured, encrypted (with `LIFTWORK_BACKUP_ENCRYPTION_KEY`), and validated a fresh pre-PR #3 full logical production backup: `prod-backup-kjqnwbrtubauyqkqwqap-pre-pr3.enc.json` (`659,066` encrypted bytes / `493,792` plaintext bytes, SHA-256 prefix `f7fb058d86999950`, wrong key verified rejected), covering all `36` public tables, `5` `private.*` tables, `3` `auth.users` (including password hashes) and `3` `auth.identities`, `storage.buckets`/`storage.objects` (`0` objects), functions, triggers, constraints, indexes, policies, grants, and `8` migrations, attached to Antigravity Project Resources outside Git. Note: both archives are logical snapshots, not physical WAL-G/PITR restores.

### Production database migrations (#9 & #10) & authorization invariants (`kjqnwbrtubauyqkqwqap`)

- Applied `20261224160000_product_expansion.sql` (`60,098` bytes, SHA-256 `0536b8a2d044969c`) atomically and recorded exact SQL in `supabase_migrations.schema_migrations`; verified intermediate 9-migration state (`45/45` RLS public tables, `3/3` accounts/identities).
- Applied `20261224163000_harden_expansion_invariants.sql` (`16,653` bytes, SHA-256 `dcba9402fe324c73`) atomically and recorded exact SQL in `supabase_migrations.schema_migrations`.
- Verified live production post-migration invariants: `10` migrations (`20260926095717`–`20261224163000`, exact parity with staging `cystqyjssjmnhvgyjkxw`); `45/45` public tables with RLS (`0` without RLS, `9` new RLS policies across the 9 new tables); `3/3` `auth.users`, `3/3` `accounts`, `3/3` `profiles`, `3/3` `identities` (`account_id = legacy_id`, all original UUIDs preserved); `authenticated` granted `EXECUTE` on `private.expansion_command(jsonb)` and revoked on `private.commercial_command(jsonb)` and `private.handle_offer_command(jsonb,uuid,public.account_role)` (`anon` revoked on all); post-confirmation offer lock, vendor `team_size` revalidation, role-scoped worker invitation auto-acceptance, `pg_advisory_xact_lock` replay serialization, and `guard_accepted_offer` trigger (`O`) all active; `documents` bucket `4194304` bytes (`public: false`); Firebase production `liftwork-prod-5912` (`billingEnabled: false`, `private.web_auth` + Firebase TPA `41e568f3-0af2-4c9a-a680-67c7978b7aea` with 2 RS256 JWKS keys) and legacy Supabase Auth intact.

### Live production verification (`https://lift-force.vercel.app`)

- **Public routes, responsive layout, PWA & security guards**: `/`, `/requirements`, `/manpower`, `/workers`, `/vendors`, `/about`, `/how-it-works`, `/contact`, `/sign-in`, and `/manifest.webmanifest` (`display: "standalone"`) returned `HTTP 200` across `390px`, `768px`, and `1440px` with zero console/page errors, zero broken assets, zero horizontal overflow, and zero staging leakage (`liftwork-auth-5912` / `cystqyjssjmnhvgyjkxw`). All 8 checked protected routes (`/dashboard`, `/dashboard/network`, `/dashboard/templates`, `/dashboard/offers`, `/dashboard/availability`, `/dashboard/invitations`, `/dashboard/saved`, `/dashboard/admin`) redirected unauthenticated browsers to `/sign-in`. `/api/session` rejected foreign origins (`403`) and oversized JSON bodies (`400`).
- **Four-role live authenticated QA**: Authorized disposable `@example.test` accounts exercised Firebase sign-in + `__Host-liftwork` `HttpOnly; Secure` session cookies across Company, Worker, Vendor, and temporary Admin roles: reusable requirement template creation → urgent requirement publication; Preferred Manpower Network save & view; Direct Worker Invitation with `?role=<job_role_id>` pre-selection & auto-acceptance on worker apply; structured commercial offer submission & counterparty rejection; saved searches on `/workers` persisted to `/dashboard/saved`; Company Action Centre (`/dashboard`), non-double-counted fulfillment (`/dashboard/requirements`), Project Activity Timeline (`/requirements/[id]`), Printable Operational Summary (`/requirements/[id]/summary`), categorized notifications (`/dashboard/notifications`), Worker/Vendor/Company availability calendars (`/dashboard/availability`, including 8-week vendor capacity outlook), worker `/dashboard/admin` denial, and Admin `/dashboard/admin` platform administration. Zero browser console/page errors occurred across all four roles.
- **Verified zero-residue QA cleanup**: Removed all tracked disposable QA database rows (without disabling any database trigger) and deleted all disposable `@example.test` Firebase users on `liftwork-prod-5912`. Verified final production state: `auth.users = 3`, `accounts = 3`, `profiles = 3`, `identities = 3` (`preserved_uuids = 3`), `jobs = 0`, `commercial_offers = 0`, `worker_invitations = 0`, `preferred_contacts = 0`, `requirement_templates = 0`, `saved_searches = 0`, `recent_views = 0`, `project_events = 0`, `storage.objects = 0`, and `0` leftover `@example.test` Firebase accounts.

## Operation Liftwork III (pre-cutover staging & protected preview verification) • 24 December 2026

**Release decision** — Completed prior to the production cutover recorded above. Branch `feature/liftwork-product-expansion` (PR #3).

### Release-gate defect fixes (Migration #10) & automated checks

- During pre-cutover commercial invariant inspection, 3 defects were caught and resolved before touching production:
  1. `submit_offer` and `respond_offer ('ACCEPTED')` could previously fire after an application/proposal reached `'SELECTED'`, `'ACCEPTED'`, or `'DEPLOYMENT_CONFIRMED'`, mutating rates/quantities out of sync with confirmed engagements. Fixed in Migration #10 (`supabase/migrations/20261224163000_harden_expansion_invariants.sql`) and UI (`src/components/offers-client.tsx`, `src/app/dashboard/applications/page.tsx`) to enforce strict post-confirmation lock and revalidate vendor `team_size` on offer acceptance.
  2. Direct worker invitation auto-acceptance on `op = 'submit'` did not scope to the invited `job_role_id`, and invitation links omitted `?role=<job_role_id>`. Fixed in Migration #10 and UI (`src/app/dashboard/invitations/page.tsx`, `src/app/requirements/[id]/apply/page.tsx`, `src/components/submission-form.tsx`).
  3. Delegated replay detection (`was_replay`) in `private.expansion_command` ran prior to `pg_advisory_xact_lock`, and staging `schema_migrations.statements` had stored a placeholder string for Migration #9. Fixed lock ordering in Migration #10 and reconciled exact byte-for-byte SQL tracking on staging.
- `59/59` automated tests passed (`tests/database.test.ts` 22/22, `tests/product-expansion-db.test.ts` 8/8 including post-confirmation offer lock, role-scoped worker invitation acceptance, and replay lock serialization, `tests/matching.test.ts` 3/3, `tests/backup-crypto.test.ts` 1/1, plus all existing auth, domain, taxonomy, commercial UI, and role-route suites).
- ESLint (`0` errors, `0` warnings), strict TypeScript (`tsc --noEmit`), Next.js 16.4.5 production build (36 routes), and GitHub Actions CI run `51619418385` (`02bcc93`) passed.
- Backup tooling & pre-PR #2 re-encryption: Corrected `docs/COMMERCIAL_RELEASE.md` to match the actual `liftwork-backup-aes-256-gcm-v1` nested Base64 envelope (`kdf.salt_b64`, `cipher.iv_b64`, `cipher.auth_tag_b64`), implemented `scripts/backup-crypto.mjs`, validated a staging logical snapshot encrypt → rekey → verify → decrypt rehearsal, and re-encrypted the existing pre-PR #2 production backup using the independently managed `LIFTWORK_BACKUP_ENCRYPTION_KEY` into `prod-backup-kjqnwbrtubauyqkqwqap-pre-pr2-rekeyed.enc.json` (`352,930` encrypted bytes / `264,191` plaintext bytes, SHA-256 prefix `b8ceeb6020cfed2b`, legacy `service_role` key verified rejected) retained in Antigravity Project Resources outside Git.

### Hosted staging migrations (#9 & #10) & live protected Vercel preview QA (`cystqyjssjmnhvgyjkxw` / `liftwork-auth-5912`)

- Applied forward Migration #9 (`20261224160000_product_expansion.sql`, `60,098` bytes, SHA-256 `0536b8a2d044969c`) and Migration #10 (`20261224163000_harden_expansion_invariants.sql`, `16,653` bytes, SHA-256 `dcba9402fe324c73`) atomically to isolated staging `cystqyjssjmnhvgyjkxw`. Verified `10` recorded migrations with exact byte-for-byte `schema_migrations.statements` parity against repository files, `45/45` public tables with RLS (`0` without RLS), `private.expansion_command(jsonb)` granted to `authenticated`, and `private.commercial_command(jsonb)` revoked from `authenticated`.
- Configured all 9 branch-scoped staging environment variables on Vercel for `feature/liftwork-product-expansion` (strictly isolated from production).
- **Live protected Vercel preview QA** (`dpl_851ds1RQNpwVW9t2gnsToAjiPBdi`, `https://lift-force-git-feature-liftwork-produc-beed90-de-5912s-projects.vercel.app`) passed directly against the hosted Vercel deployment: verified Vercel preview protection (`HTTP 302` without bypass), zero production Firebase/Supabase leakage (`liftwork-prod-5912` / `kjqnwbrtubauyqkqwqap`), `/manifest.webmanifest` (`HTTP 200`), unauthenticated `/dashboard` → `/sign-in` redirect, authenticated Firebase sign-in with `__Host-liftwork` `HttpOnly; Secure` session cookie, urgent requirement creation, preferred network save, direct worker invitation with `?role=<job_role_id>` pre-selection and auto-acceptance, structured commercial offer submission and acceptance, selection and deployment confirmation, post-confirmation offer lock UI enforcement, Action Centre, printable summary with agreed commercial terms, zero console/page errors, temporary automation bypass revoked, and complete disposable QA cleanup.
- **Full Scenarios A–H Playwright acceptance** passed across all 4 participant roles plus a competing company with zero browser console/page errors, zero horizontal overflow at `390px`, `768px`, and `1440px`, and complete disposable QA teardown:
  - **Scenario A**: Company saved worker & vendor to Preferred Manpower Network with private notes, created a reusable template, published an urgent requirement from the template, and sent a Direct Worker Invitation.
  - **Scenario B**: Worker received direct invitation on `/dashboard/invitations`, submitted application (auto-accepting role-matched invite), and negotiated structured commercial offers (Rev 1 → Rev 2 counteroffer → immutable `ACCEPTED` lock).
  - **Scenario C**: Vendor declared availability on `/dashboard/availability`, submitted partial proposal, and received capacity-safe selection with `deployments.agreed_offer_id` linked.
  - **Scenario D**: Company inspected Action Centre (`/dashboard`), non-double-counted role fulfillment breakdown (`/dashboard/requirements`), Project Activity Timeline (`/requirements/[id]`), and Printable Operational Summary (`/requirements/[id]/summary`).
  - **Scenario E**: Saved searches persisted and reopened cleanly; private recently viewed records appeared on `/dashboard/saved`; deterministic smart matching rendered transparent scores and explanations.
  - **Scenario F**: Competing company received zero visibility into Company 1's preferred network notes, templates, commercial offers, requirement detail, or printable summary.
  - **Scenario G**: Mobile (`390px`), tablet (`768px`), and desktop (`1440px`) public and authenticated dashboards rendered with zero horizontal overflow and valid standalone PWA `/manifest.webmanifest` (`HTTP 200`, no insecure caching of private/authenticated data).
  - **Scenario H**: Existing selection release (`Cancel selection` → `CANCELLED` + capacity restoration), categorized notifications (`/dashboard/notifications`), and admin operational alerts + moderation history (`/dashboard`, `/dashboard/admin`) operated without regression.

## Commercial readiness production release • 24 December 2026

**Release decision** — **Released to production** on [https://lift-force.vercel.app](https://lift-force.vercel.app) following explicit owner authorization. PR #2 (`feature/liftwork-commercial-readiness` @ `6eb3d8b`) merged into `main` at `d7768a2`; Vercel production deployment `dpl_8RxNxrCjBfXuN1u8s3kGR3BMnVSt` (`READY`, promoted to `lift-force.vercel.app`; prior rollback baseline `241a254`, `dpl_4dbm5E7VorDXpViFLyeNjAx5nhk7`).

### Pre-cutover verification & encrypted backup

- Verified PR #2 was `MERGEABLE` at `6eb3d8b578ad54be555ff6a22ea105c41e3ad1a0` with passing GitHub Actions run `51596969854` (47 automated tests, ESLint, TypeScript, production build, clean audit) and `READY` protected Vercel preview `dpl_H7Jq4NB6ko4zhtkLQaRtiNn616gL`.
- Confirmed `kjqnwbrtubauyqkqwqap` matched the 6-migration baseline (`20260926095717`–`20261224060146`), 3 original accounts and identity mappings, 35 RLS public tables, 0 storage objects, exact staging-to-repository SQL parity for both new migrations, and the migration #8 drift guard (`private.command` single exact match).
- Captured a fresh AES-256-GCM encrypted full logical backup (`prod-backup-kjqnwbrtubauyqkqwqap-pre-pr2.enc.json`, `352,967` encrypted bytes / `264,191` plaintext bytes, SHA-256 prefix `b8ceeb6020cfed2b...`) covering all 35 public tables, complete `auth.users` (including password hashes) and `auth.identities`, `private.*` tables, `storage.buckets`/`storage.objects`, functions, triggers, policies, constraints, grants, and 6-migration history. Verified round-trip decryption/SHA-256 integrity, dry-ran migrations #7 and #8 in isolated PGlite against the restored snapshot (`36/36` RLS public tables, `3/3` accounts/identities, `documents` limit `4194304`), and attached the encrypted archive to project resources outside Git for owner retrieval independent of the VM. Note: Supabase Free tier provides no automated physical WAL-G/PITR backups; this logical snapshot does not replace a bare-metal GoTrue/WAL-G restore.

### Production database migration & integrity checks

- Applied `20261224131115_commercial_workflows.sql` atomically to `kjqnwbrtubauyqkqwqap`, recorded version `20261224131115`, verified intermediate state, then applied `20261224133221_complete_after_released_selection.sql` atomically and recorded version `20261224133221`. All 8 migrations are recorded cleanly without altering the original 6.
- Post-migration verification passed on live production: `3/3` `auth.users`, `3/3` `accounts`, `3/3` `identities` (`account_id = legacy_id`, UUIDs preserved); `36/36` public tables have RLS (`0` without RLS); `public.moderation_history` restricted to admin-only SELECT policy `staff_history`; direct `EXECUTE` revoked from `authenticated`/`anon` on `private.command`, `private.manpower_command`, `private.complete_invited_proposal`, `private.edit_requirement`, and `private.release_selection` (client access routed solely through `public.run_command` → `private.commercial_command`); all 6 commercial triggers active (`close_cancelled_requirement`, `guard_application`, `guard_commitment`, `guard_commitment_quantity`, `guard_job_lifecycle`, `guard_proposal`); migration #8 completion patch verified inside `private.command(jsonb)`; `private.command_receipts` present; `documents` bucket `file_size_limit = 4194304` (`public: false`); Firebase TPA intact (`liftwork-prod-5912`, 2 JWKS keys) and legacy Supabase Auth enabled.

### Live production verification (`https://lift-force.vercel.app`)

- Verified all 9 Vercel `production` environment variables isolate strictly to `liftwork-prod-5912`, `kjqnwbrtubauyqkqwqap`, and `https://lift-force.vercel.app` (zero staging leakage).
- Public routes rendered `HTTP 200` across `390px`, `768px`, and `1440px` viewports with zero console/page errors, zero broken assets, zero horizontal overflow, and zero staging references. Protected routes redirected unauthenticated browsers to `/sign-in`; `/api/session` rejected oversized (>10,000 byte) JSON payloads (`400`) and foreign-origin requests (`403`).
- Authorized disposable QA accounts exercised end-to-end on live production: Firebase sign-in and `__Host-` `HttpOnly` `Secure` session persistence; company requirement publication and pre-response editing (`/dashboard/requirements/[id]/edit`); worker non-admin `/dashboard/admin` denial and requirement application; vendor `/dashboard/manpower` interface and multi-role proposal submission; company `/dashboard/applications?job=<id>` review, `Select worker`, role-level fulfillment indicators (`1 of N allocated` on `/dashboard/requirements` and `1 / N` on `/requirements/[id]`), `/dashboard/deployments` `SELECTED` → `Cancel selection` → `CANCELLED` status with `job_roles.filled` restored to `0`, and replacement vendor `Accept proposal` (`SELECTED`); temporary QA admin `/dashboard/admin` rendering `Platform administration` and `Recent moderation activity` (`moderation_history`). Zero browser console/page errors occurred across all four roles.
- Complete QA teardown verified afterward: `auth.users = 3`, `accounts = 3`, `profiles = 3`, `identities = 3`, `0` QA jobs/deployments/applications/proposals/moderation_history/command_receipts/storage_objects, and `0` remaining `@example.test` Firebase users on `liftwork-prod-5912`.

### Remaining limitations

- Physical Android device testing against `De-5912/Lift-Force-Android` remains outstanding for the new `CANCELLED` deployment status, the 4 MiB private document bucket limit, and new commercial workflow validation errors (explicitly acknowledged by owner prior to cutover; legacy Supabase Auth and identity mappings remain intact).
- Confirmed deployments do not yet have structured amendment or cancellation workflows; vendor availability remains aggregate declared headcount (`profiles.team_size`) rather than named personnel rosters; uploaded private files are not malware-scanned.

## Production release verification • 24 December 2026

**Release decision** — **Released to production** on [https://lift-force.vercel.app](https://lift-force.vercel.app) following explicit owner authorization. PR #1 merged into `main` at `11467bd`; live Vercel deployment `dpl_BVJex3YNtkFdkaN4Zw26pTzn4JuV` (rollback baseline `5e4b09e`, `dpl_4N311BZ6LES1NC1BRC5e43MBgbES`).

### Staging acceptance & upload fix (pre-cutover)

- Fixed Vercel serverless upload ceiling mismatch: direct staging preview tests confirmed `3.8 MiB` reached Next.js (`HTTP 200`) while `4.3 MiB` and `4.7 MiB` hit `HTTP 413 FUNCTION_PAYLOAD_TOO_LARGE`. Enforced a 4 MB document limit and client-side size validation (`9421a60`); `41/41` tests, lint, typecheck, build, GitHub Actions (`51546513161`), and staging preview Playwright (`390px`/`1440px`, `4 MiB` edge pass) passed.
- Verified real `@gmail.com` inbox email verification and real `@gmail.com` Google Sign-In consent on staging (`liftwork-auth-5912`), both receiving `role=authenticated` via `/api/session` and provisioning cleanly in `cystqyjssjmnhvgyjkxw`.
- Verified live staging Android legacy Supabase Auth (`user_created` + `zz_sync_legacy` triggers, password login, `refresh_token` rotation, RLS, 4 MiB private PDF upload/download, unrelated-user denial) and full live admin moderation (`admin_stats`, private verification document review, verify → `VERIFIED`, report → `RESOLVED`, account suspension/denial/restoration, listing moderation, and taxonomy editing) with complete QA cleanup.

### Production infrastructure, backup & migration

- Provisioned isolated free Spark tier Firebase production project `liftwork-prod-5912` (`billingEnabled: false`, Web App `1:19801532703:web:6a664a24d5d270f876a82a`), Email/Password with enforced 12–128 char policy and improved email enumeration protection, Google Sign-In, production-only authorized domains (`lift-force.vercel.app`, `liftwork-prod-5912.firebaseapp.com`, `liftwork-prod-5912.web.app`), and least-privilege custom IAM role `liftworkAuthVerifier` (`firebaseauth.users.get`, `firebaseauth.users.update` only). Stored production-scoped Firebase and `SESSION_SECRET` variables strictly in Vercel `production` (sensitive server secrets; staging preview variables remain isolated).
- Reconciled all 5 historical production migrations (`20260926095717`–`20261007150836`) content-for-content (`exactMatch: true`). Captured a full logical pre-migration snapshot of `kjqnwbrtubauyqkqwqap` (all 35 public tables, complete `auth.users`/`auth.identities` rows including password hashes, Storage metadata, and pre-migration function/policy DDL; note this is a logical snapshot rather than a physical WAL-G/GoTrue system restore) and dry-ran `20261224060146_firebase_identity.sql` in isolated PGlite before cutover.
- Applied `20261224060146_firebase_identity.sql` atomically to `kjqnwbrtubauyqkqwqap` and recorded version `20261224060146`. All 6 post-migration runbook checks passed: `3/3` existing accounts mapped with preserved UUIDs (`account_id = legacy_id`), `0` missing identities, `0` broken legacy refs, `35/35` public tables with RLS, `0` remaining `auth.uid()` policies or private helpers, and intact `documents` (private) / `profile-media` (public) buckets. Configured `private.web_auth` for `liftwork-prod-5912` and registered Firebase Third-Party Auth (`41e568f3-0af2-4c9a-a680-67c7978b7aea`, 2 RS256 JWKS keys resolved) while retaining legacy Supabase Auth settings.

### Live public website verification (`https://lift-force.vercel.app`)

- Public accessibility without Vercel preview auth passed across all public routes at `390px`, `768px`, and `1440px` with zero browser console/page errors, zero broken assets, zero horizontal overflow, zero staging leaks (`liftwork-auth-5912` / `cystqyjssjmnhvgyjkxw`), and zero exposed credentials.
- Protected routes (`/dashboard`, `/dashboard/admin`, `/dashboard/documents`, `/requirements`) redirected unauthenticated browsers to `/sign-in`. `/api/session` rejected foreign origins (`403`) and forged tokens (`401`). Google Sign-In popup navigated to `accounts.google.com` targeting `liftwork-prod-5912.firebaseapp.com/__/auth/handler` with clean cancellation recovery.
- Authorized disposable QA accounts verified end-to-end on production: `/auth-action` `verifyEmail` and `resetPassword` OOB flows + sign-in with updated password, `/register` + `__Host-` `HttpOnly` `Secure` session cookie + reload persistence + admin role denial + client-side 4 MB rejection (`4.3 MiB`) + private PDF upload and signed download (`HTTP 200`) + logout, dual-proof legacy account linking preserving the original UUID and `COMPANY` role, and post-link legacy Supabase `refresh_token` survival for Android. All disposable QA records, Storage objects, and Firebase users were removed afterward, confirming the 3 original production accounts remained intact.

### Remaining operational notes

- Physical Android device testing against `De-5912/Lift-Force-Android` was not performed remotely (acknowledged by owner; automated legacy Supabase Auth + refresh + RLS + Storage checks passed on both staging and production).
- One pre-existing production account (`00ac25b8-a9ad-493d-bc3e-b3d4999ccb3b`) had an unconfirmed legacy email; per security design, it must confirm via legacy Auth before linking to Firebase.
- Real human-inbox receipt and interactive Google consent were verified on staging; on production, Firebase OOB action flows and Google OAuth redirect configuration were verified end-to-end (interactive inbox/Google consent on production can be spot-checked directly by the owner).

## Firebase migration (staging) • 24 December 2026

**Release decision** — Staging exercised prior to production cutover above. The October and September entries below describe earlier versions.

### Recovery and automated checks

- Full clone of main at 5e4b09e, also the deployed production commit. Branch feature/firebase-auth-migration. Five baseline SQL migrations, including October 7 requirement isolation. The older four-migration and 22-test counts were historical.
- Before edits, frozen installation, all 33 tests, ESLint, TypeScript and Next production build passed. Local Node 26.8.1, bundled pnpm 11.25.0 and a repeated frozen install with the project pin 11.19.0. Vercel uses Node 24.
- The pinned frozen install, 41 automated tests, lint, typecheck and production build passed. The new suite includes verified-claim checks, cookie expiry/tampering/key rotation, cross-origin denial, mocked refresh responses, rate limits, route guards and the six-migration identity path. PGlite uses a minimal simulated auth.jwt, auth.users and Storage schema. PostgreSQL executes real migration logic, RLS and transactions. Route unit tests use mocked React/Next/database adapters. No emulator was used.
- The original agent-browser smoke process stalled on Windows. Its replacement uses the existing Playwright dependency and headless Chrome. Tests now enforce browser error checks, mobile navigation and all original widths. Responsive tests passed at 390, 768 and 1440 pixels. The optional `test:staging` test passed with a verified worker.

### Local production build with hosted staging services

- Provisioned a new Firebase web project, email/password and Google providers, authorized local and preview origins and a 12-character minimum. Provisioned a free isolated Supabase project and applied all six migrations there. Initial Firebase tokens returned PGRST301 until the management API registered the official issuer and resolved its keys. The next five parallel onboarding requests created one account and returned one UUID.
- Company, vendor and mobile worker email/password registration requested verification. Those isolated workflow users were confirmed via Firebase Admin. A separate user completed verification and password reset via real Firebase-generated action codes and the Liftwork action UI. Re-login with the changed password passed. A password reset request was accepted. Inbox receipt was not tested.
- Google opened accounts.google.com. Cancellation returned control to the form. No personal Google account was used to complete consent. Duplicate registration and network-failure feedback cleared pending state. Revocation, forced near-expiry renewal against Firebase, fixed cookie deadline, tampered and expired cookies, sign-out, sign-in, and protected redirects passed.
- Incorrect legacy password denied. Correct original password linked a confirmed Supabase user and Firebase UID. The original Supabase session refreshed after linking. Both tokens returned the same UUID. A forged ID token, request for ADMIN and foreign Origin were rejected with 401, 400 and 403. A temporary staging administrator opened the admin dashboard. Ordinary accounts redirected. A suspended staging user got 403, zero account rows and SQLSTATE 42501 on a command. The temporary promotion and suspension were reversed.
- Browser tests saved all three profiles and skills, uploaded public profile media and fetched it anonymously, published and duplicated a multi-role requirement, created a vendor listing, invited the vendor, submitted individual and vendor responses, sent a message and observed notifications. Mobile filter disclosure, search, empty results and restoration passed for both marketplaces. The company shortlisted, selected and accepted, confirmed and completed two deployments. Two reviews persisted.
- A worker uploaded a private PDF using Firebase-backed Storage. Worker and entitled company downloaded it with HTTP 200. An unrelated vendor received 404. This tests authorization, not PDF content or scanning.

### Preview and production

- Preview is restricted by Vercel Authentication. The first configured deployment failed because externalized Firebase Admin loaded ESM via CommonJS. Bundling the dependency boundary fixed it. On the 4fa0a30 preview, homepage, directories, manpower, about, contact and sign-in rendered. Worker sign-in, reload, admin denial, requirements, mobile sign-out and protected redirect passed. Temporary test access URLs must remain private.
- The free production project was resumed with permission. Read-only audit showed 35 RLS tables, public profile-media, private documents, no duplicate normalized emails and the five original migrations. The fifth hosted migration is requirement_role_isolation at 20261007150836. Production homepage returned HTTP 200. No new provider, migration, account, seed or deployment was applied there.
- Production advisors reported leaked-password protection disabled and performance findings for foreign keys, RLS initialization and unused indexes. No health issues were returned. Staging advisors reported RLS without a policy and index observations. Review them before release. Private identity tables intentionally allow no client access.

### Still outside verified coverage

Full Google consent and provider collisions, verification/resend/reset delivery to a real mailbox, production Firebase configuration, an actual Android build, concurrent capacity selection across independent clients, full live moderation and taxonomy journeys, backups/restore, and post-cutover production behavior remain outstanding. Real workflow testing used localhost against hosted staging. The protected preview received the narrower checks above. No malware scanning was added. The existing 5 MB document UI exceeds the [default Vercel request body limit](https://vercel.com/docs/functions/limitations) near the upper end. Only small uploads were verified. Check platform limits before promising 5 MB support.

See [the runbook](MIGRATION_AND_ROLLBACK.md) for release gates and recovery.


## Production verification — 6 October 2026

Production URL: https://lift-force.vercel.app. Vercel hosts Next.js from `De-5912/Lift-Force`, with `main` as the production branch. Node 24/pnpm 11.19.0 use the frozen lockfile. GitHub Actions runs tests, lint, TypeScript and build without hosted credentials.

- Frozen installation, **22 tests**, lint, TypeScript and production build passed.
- Environment names configured: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`. No service-role key is used. Only `.env.example` is tracked; no secret-key/private-key patterns were found in Git history.
- All 35 public tables have RLS. `public.run_command(jsonb)` exists. Storage has public `profile-media`, private `documents`, and the intended upload/private-read policies. No local seed users exist on hosted Auth.
- Confirm email is enabled. Site URL is `https://lift-force.vercel.app`; confirmation/reset callbacks are allowlisted alongside preserved development callbacks.
- Live company sign-in, requirement publication, sign-out/protected redirects, and subsequent sign-in passed.
- Live vendor creation of a two-role 14-person listing, pause/reactivate, company city/capacity/travel filtering and listing detail passed.
- Company invitation created a vendor notification. Vendor submitted through the existing proposal form; invitation became `PROPOSAL_SUBMITTED`, company received notification, reviewed and shortlisted the proposal.
- Mobile testing exposed hidden sign-out; it is now available in mobile navigation.
- Live `/`, `/requirements`, `/manpower`, `/workers`, `/vendors`, `/about`, `/how-it-works`, `/contact`, and `/sign-in` returned HTTP 200 with real page content. No framework errors, configuration warnings, localhost links, broken images, failed asset responses or browser console/page errors were observed. Desktop and mobile manpower pages had no horizontal overflow.
- Disposable test users, requirement, listing, proposal, invitation, notifications and associated conversation were removed after verification; the follow-up database counts are zero.

All four migrations were already applied. Each hosted stored migration matches the corresponding repository file after whitespace normalization; connector-generated versions differ from filenames:

| Repository file | Hosted version |
| --- | --- |
| `20260926071705_workforce_core.sql` | `20260926095717` |
| `20260926090000_reference_catalog.sql` | `20260926095729` |
| `20261006141245_available_manpower_marketplace.sql` | `20261006142927` |
| `20261006143013_manpower_invitation_listing_index.sql` | `20261006143040` |

No reset, hosted seed or migration replay was performed. Authenticated verification used only administrator-provisioned disposable accounts, with global confirmation enabled. This tests sign-in and application workflows but **does not prove email confirmation delivery**. Only records created specifically for this verification may be removed.

### Remaining production email task

Custom SMTP is disabled; Supabase still uses its restricted/rate-limited built-in sender. No connected SMTP credentials are available. Real confirmation/reset email delivery remains unverified; general-public registration is not yet production-ready. See [Supabase SMTP guidance](https://supabase.com/docs/guides/auth/auth-smtp).

Provide a transactional SMTP account (for example Resend, Postmark or Amazon SES), SMTP host, port, username, password/API credential, verified sender email and sender display name through a secure channel. Add that provider's exact SPF/DKIM verification records to the sender domain's DNS and DMARC if required. DNS values must come from the provider. Configure Supabase custom SMTP, then verify real confirmation/reset email links. A custom application domain is optional; the Vercel URL already works.

Security advisor has no table/RLS findings but reports leaked-password protection disabled; see [password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection). Backups, monitoring, document malware scanning and true multi-session contention remain operational considerations.

## Historical development verification — 26 September 2026

Verification was completed on 26 September 2026 against the finished local source and the configured hosted Supabase development project. No service-role credential or other hosted secret is stored in the repository.

## Hosted Supabase

- Applied migrations: `workforce_core` and `reference_catalog`.
- Read-only schema audit: 30 public tables, `public.run_command(jsonb)`, public-schema RLS policies, and both expected Storage buckets are present.
- Supabase security advisor: no findings.
- Supabase performance advisor: informational missing-index findings and RLS initialization-plan warnings remain for future workload tuning. They do not disable RLS or block the tested workflows.
- Hosted Auth audit: none of the seven documented `@liftwork.test` local seed users exists in `auth.users`; the published `Liftwork-Demo-2026!` seed password is therefore not usable against the hosted project.

## Hosted account and workflow checks

The following browser journeys completed against hosted Supabase:

- Registration and sign-in for company, worker, and vendor accounts.
- Sign-out and protected dashboard redirects.
- Company, worker, and vendor profile onboarding.
- Company creation and publication of a multi-role requirement.
- Worker submission of an individual application.
- Vendor submission of a partial manpower proposal.
- Company applicant/proposal listing, comparison, and status review.
- Auth callback error handling and visible recovery from unavailable or invalid configuration.

The client submit state resets through `finally`; request and action deadlines prevent unavailable Auth services from leaving sign-in or registration pending indefinitely.

## Automated checks

- ESLint: passed with no warnings or errors.
- Strict TypeScript: passed.
- Next.js 16 production build: passed; the complete application route manifest and Auth proxy compiled.
- Automated suite: 17 tests passed.
  - Four Supabase configuration, URL, fetch-deadline, and client-operation deadline tests.
  - Nine PostgreSQL workflow and authorization scenarios plus their parent suite.
  - Three domain validation/allocation tests.
- Database coverage includes duplicate submissions and reviews, role spoofing, company IDOR, direct table mutation denial, selection rollback, over-allocation, private site addresses, participant-scoped conversations, professional-history ownership, vendor team limits, private attachment isolation, verification, reports, suspension, requirement closure, deployment completion, and mutual reviews.

## Public and responsive browser checks

- Public pages were exercised at 390, 768, and 1440 pixel widths.
- No horizontal overflow, blank pages, framework overlays, or browser console errors appeared on the checked routes.
- Marketplace city filtering, no-results state, filter clearing, and the mobile filter disclosure passed.
- Unauthenticated dashboard navigation redirected to sign-in.

## Production-release checks still required

- Configure the production site URL and exact Auth redirect allowlist after the final domain is known.
- Verify production SMTP delivery, sender reputation, email templates, and reset/confirmation links.
- Re-run all signed-in journeys in an isolated staging deployment using production-like environment settings.
- Exercise simultaneous selection from independent live database sessions under realistic contention.
- Review the Supabase performance-advisor findings against real query plans and traffic before adding indexes or rewriting policies.
- Configure backups, retention, monitoring, incident response, support ownership, and malware scanning for uploaded documents.

These remaining items are deployment and operations work; they do not require local Docker and do not change the completed application flow.
