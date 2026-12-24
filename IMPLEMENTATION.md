# Liftwork implementation

Liftwork is a Next.js App Router application using Firebase web authentication with Supabase PostgreSQL, legacy Auth and Storage. Strict TypeScript, server components, server actions, Zod validation, row-level security, and transactional database commands keep identity and workflow rules consistent across the browser and database.

## System layout

- `src/app/` contains public pages, authenticated dashboards, server actions, the session exchange, and signed document downloads.
- `src/components/` contains the marketplace, role-aware forms, profile directories, navigation, submissions, and shared UI primitives.
- `src/lib/domain.ts` defines lifecycle constants, TypeScript types, formatting helpers, and validation schemas.
- `src/lib/data.ts` centralizes server-only reads and request-scoped identity checks.
- `src/lib/supabase/` validates public configuration, supplies timeout-aware fetches, and creates user-scoped data clients using verified ID tokens.
- `src/proxy.ts` renews encrypted sessions. The Firebase Admin verification boundary lives in `src/lib/firebase/admin.ts`.
- `supabase/migrations/` defines the relational model, indexes, RLS policies, Storage buckets, notifications, and transactional workflow API.
- `supabase/seed.sql` and `scripts/generate-seed.ts` provide disposable local fixtures only.
- `tests/` exercises validation, authorization, and the real migration through PGlite.

## Data and authorization

Public profiles are separated from private accounts and organization data. Requirements contain relational role and skill lines. Individual applications and vendor proposals use separate tables; proposal items record the quantity offered for each role. Deployments and deployment items record final allocations. Conversations, messages, notifications, bookmarks, attachments, reviews, reports, and verification requests have dedicated tables.

All exposed tables use row-level security. Clients receive row-scoped read access and cannot directly mutate workflow tables. `public.run_command(jsonb)` is a security-invoker entry point into a private transactional implementation that rechecks the authenticated user, database-owned role, suspension state, ownership, eligibility, lifecycle state, and remaining capacity. Role claims from mutable Auth metadata are not trusted after account creation.

Selection locks the requirement and validates remaining quantities before creating deployment allocations. Duplicate submissions and reviews, over-allocation, cross-company reads, private site-address access, and unrelated conversation access are rejected by database rules as well as application checks.

## Identity and release

[Authentication architecture](AUTH_ARCHITECTURE.md) describes the two accepted issuers, private account mapping, verified linking, sessions and revocation. Use [Firebase setup](FIREBASE_SETUP.md) for local and Vercel configuration, [the runbook](MIGRATION_AND_ROLLBACK.md) for migration order and [verification](VERIFICATION.md) for current test results. The five original migrations are preserved. The sixth updates ownership resolution and provisioning without changing application UUIDs.
