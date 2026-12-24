# Liftwork

A project manpower marketplace for the elevator industry in India. Companies publish multi-role requirements; individual professionals apply for one role; vendors quote for a complete or partial team. Selection allocates manpower, followed by deployment confirmation, completion and mutual reviews.

## Web authentication migration

The production site is [lift-force.vercel.app](https://lift-force.vercel.app). Production is still on the original Supabase Auth deployment. This branch uses Firebase Authentication on web, retains Supabase Postgres and Storage, and preserves Supabase Auth for existing Android users. Staging and production have separate databases. Deployment to production requires a backup, review, configuration, acceptance checks and owner approval.

- [Setup and environment variables](FIREBASE_SETUP.md)
- [Authentication architecture and account linking](AUTH_ARCHITECTURE.md)
- [Migration and rollback](MIGRATION_AND_ROLLBACK.md)
- [Executed checks and pending verification](VERIFICATION.md)

## Features implemented

- Vendors publish multi-role Available Manpower listings, manage availability, and receive company invitations. Companies filter listings and invite vendors to their own open requirements; existing proposal, review, messaging and notification workflows take over.
- Firebase email/password and Google sign-in, address verification, resend, reset and sign-out. Company, worker and vendor self-registration; trusted admin provisioning only.
- Editable profiles, public photos/logos, manpower categories, industry skills, availability, rates, private company contact/GST fields and private document uploads. Employment, projects, certifications, training and education use structured history entries.
- Database-managed elevator categories, manpower roles and skills, ready for additional industries.
- Multi-role requirements with site privacy, project/elevator types and unit counts, schedule, role-specific skills/certifications/budgets, compensation, overtime, facilities, safety instructions, team-size limits, publication controls and duplication.
- Role-scoped requirement discovery, details and public worker/vendor directories with keyword, city, category, role, experience, start date, duration, rate and facilities filters.
- Distinct individual applications and vendor proposals; per-role quantities, partial proposals, mobilization and quotation terms.
- Company comparison, review, shortlist, interview/negotiation, rejection and selection; individual/vendor withdrawal.
- Transactional capacity checks. Selection locks the requirement, validates remaining quantities and creates deployment allocations in the same transaction.
- Deployment confirmation/completion and one mutual review per completed engagement participant.
- Participant-only conversations, unread counts, notifications, saved requirements and private document sharing.
- Manual verification, reports, account suspension, listing deactivation and taxonomy administration.
- Mobile navigation, collapsible phone filters, loading/empty/error states and labelled forms.

### Available Manpower marketplace

Available Manpower adds supply-side discovery alongside company-posted requirements. A listing advertises a vendor's team capacity, rather than one individual employee, and can contain multiple worker roles and quantities.

1. **Vendor:** creates a listing, describes availability and capabilities, manages listing status (including pause/reactivation), and receives invitations from companies.
2. **Company:** browses and filters available manpower, opens a vendor's listing, and invites the vendor to an existing open requirement owned by that company.
3. **Vendor:** receives the invitation/notification, reviews the requirement, and submits through the existing vendor proposal workflow.
4. **Company:** reviews, shortlists and accepts the proposal through the existing application flow.

Browse listings at `/manpower`; vendors manage their listings at `/dashboard/manpower`, and both sides track invitations at `/dashboard/invitations`. Listings reuse the existing roles, categories, skills, vendor profiles, notifications and participant-scoped messaging. There is no separate quotation or messaging system.

## Architecture

```text
src/app/                 App Router pages, server actions and document and session routes
src/components/          Reusable forms, marketplace, navigation and UI primitives
src/lib/domain.ts        Types, lifecycle constants and Zod validation
src/lib/data.ts          Server-only reads with request-scoped identity
src/lib/supabase/        Supabase client with verified Firebase ID tokens
src/lib/firebase/        Browser SDK, Admin verification and encrypted sessions
src/proxy.ts             Token renewal within the original session lifetime
supabase/migrations/     Relational model, RLS, transactional workflow commands
supabase/seed.sql        Local-only demo accounts, taxonomies and projects
scripts/                 Seed generator and public browser smoke checks
tests/                   Validation and PostgreSQL authorization/workflow tests
artifacts/               Browser screenshots
```

Next.js 16 App Router, React, strict TypeScript, Tailwind CSS and accessible semantic controls. Hosted Supabase provides PostgreSQL, legacy Auth and Storage with public profile images and private documents. Dependencies are pinned in `package.json`, with a pnpm lockfile. PGlite is used only in automated SQL tests; it is not an application database or an auth replacement.

### Database model

Public profiles are separated from authorization accounts and private organization data. Requirements contain relational manpower and skill lines. Available Manpower listings contain normalized role/quantity items and category/skill relations; invitations link a company, vendor, listing and existing requirement. Applications and proposals are separate tables; proposal items represent each offered role. Deployments and deployment items record allocations. Conversations, participants, messages, notifications, verification requests, reviews, reports, attachments and bookmarks have separate tables.

UUID primary/foreign keys, restrictive deletion for engagement history, enums for stable lifecycle states, editable taxonomy tables, check constraints and indexes enforce data structure. Core domain names are industry-neutral.

### Authorization

All exposed tables have RLS. Clients have SELECT access under row-specific policies and no direct table mutation grants. A small public SECURITY INVOKER command wrapper calls a private transactional service. Its privileged implementation checks `private.account_id()`, a database-owned account role, suspension, ownership, eligibility and state on every operation. Definer helpers use an empty search path and explicit grants; internal trigger/notification helpers are not client-callable.

Role claims in mutable Auth user metadata are never used for ongoing authorization. Signup accepts a closed non-admin role allowlist once, then stores the role in `accounts`. Admin promotion requires trusted SQL.

Next.js server actions add validation and their built-in origin/CSRF protection; the database independently enforces critical invariants against direct RPC calls. A per-user database command limit complements Supabase Auth limits. Uploads enforce a 4 MB document limit (within Vercel's 4.5 MB serverless payload ceiling), a 2 MB profile-image limit, MIME allowlist and magic-byte checks. Profile images use public profile-media; documents remain private and authorized downloads use 60-second signed URLs. Uploads do not yet include a malware-scanning service.

## Development

Use Node 24, pnpm 11.19.0 and the committed lockfile. Chrome is required for Playwright checks.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000](http://localhost:3000). Without Supabase configuration the app has a labelled, read-only public preview. To sign in, populate the ignored `.env.local` from `.env.example` following [Firebase setup](FIREBASE_SETUP.md). Use isolated staging. Never run the seed against hosted data. Credentials, test users and environment files stay outside Git.

```sh
pnpm test
pnpm lint
pnpm typecheck
pnpm build
pnpm start
# In a second terminal while the server runs
pnpm test:browser
# Optional, requires verified disposable staging credentials
pnpm test:staging
```

The unit and PostgreSQL suite runs without external credentials. It supplies small Auth and Storage schema fixtures to PGlite and executes the real workflow migrations. GitHub Actions also builds and checks anonymous browser routes. The optional staging test makes live requests. See the verification record for coverage and limits.

For a disposable local Supabase stack, use Docker and `pnpm exec supabase start`. Run `pnpm seed:generate` to regenerate local-only seed SQL after changing the typed examples. These Supabase demo users are unrelated to Firebase and cannot sign into the migrated web app. Keep Supabase Auth enabled for legacy clients.

## Acceptance flows

1. Register each self-service account type; confirm email, reset a password and verify logout/protected routes.
2. Company: complete profile → publish multi-role requirement → receive worker and partial vendor responses → compare → shortlist → message → select → verify filled counts → confirm deployments → complete → review.
3. Worker: profile and skills → filter work → apply → upload resume linked to the requirement → track status → receive messages → deployment → completion → review company.
4. Vendor: profile → publish/manage available manpower → receive company invitation → submit a normal proposal with partial manpower quantities and rate → negotiation → acceptance → deployment → completion → review.
5. Admin: login → inspect verification documents → approve/reject → review report → suspend account/deactivate listing → edit taxonomy.
6. With a second company, attempt to access private submissions/documents/messages through changed URLs and direct RPC requests; verify denial. Test file downloads and expiry, not only upload UI.
7. Repeat main forms on a phone and keyboard, including error recovery. Test simultaneous selections from two separate database sessions.

## Scope still requiring implementation or expansion

The supplied code covers the central P0 workflow and the main P1 operations. Certifications are supplied and reviewed manually; closest-match sorting uses shared skills and city, never an automatic hiring decision. Disputes use the report/moderation workflow; a dedicated dispute-resolution case system remains future work. Contact support is explicitly unconfigured; no invented email address is shown. Automatic email/SMS/WhatsApp delivery beyond authentication is not enabled.

Payments, attendance, contracts, invoices, payroll, escrow, GPS, mobile apps and external WhatsApp/SMS delivery remain P2, as requested. The deployed application persists business records in hosted Supabase; the unconfigured local preview remains read-only.
