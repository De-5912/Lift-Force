# Liftwork release runbook

Production cutover to Firebase web authentication (`liftwork-prod-5912` + `kjqnwbrtubauyqkqwqap`) completed on 24 December 2026 via PR #1 (`11467bd`, Vercel deployment `dpl_BVJex3YNtkFdkaN4Zw26pTzn4JuV`). Vercel builds `main` for production. Keep this runbook for rollback, incident response, and future environments.

## Inventory and gates

- The existing production Supabase project is `kjqnwbrtubauyqkqwqap`. Check the ref and name in the dashboard before any operation. LiftWork Staging is separate. Never connect production to the staging Firebase issuer or deploy staging credentials to production.
- Capture the current Vercel deployment ID, main commit, public configuration, authorized domains and provider settings. Confirm the previous deployment can be restored. On 24 December 2026 the pre-migration production baseline was `5e4b09e`, deployment `dpl_4N311BZ6LES1NC1BRC5e43MBgbES`, and the live Firebase production deployment is `11467bd`, deployment `dpl_BVJex3YNtkFdkaN4Zw26pTzn4JuV`.
- Obtain a verified restore point covering application records, Auth, private objects, schema, roles, grants, policies and functions. Back up Storage files separately from their metadata. Test restoration to an isolated project. If automated backups are unavailable, arrange an approved export and verify recovery before proceeding. Never reset production or replay the seed.
- Compare migration definitions with the deployed functions, triggers and policies. The production history uses different timestamps. The original five hosted versions are 20260926095717, 20260926095729, 20261006142927, 20261006143040 and 20261007150836. Match by name and content, not just timestamp. Stop on drift. A blind CLI push against this history could replay the original schema.
- Inventory accounts with missing or duplicate normalized emails, orphan profiles, missing Auth rows, unconfirmed emails, administrative roles and suspensions. Resolve ambiguous ownership through trusted support. Do not merge by email. Recheck at release time.
- Verify Google consent through the final redirect with a designated QA Google account and real mailbox delivery for verification and reset. Test Android sign-in, token refresh, document paths and ongoing usage on an actual supported build. Verify staging workflows in [VERIFICATION.md](VERIFICATION.md). Resolve all release blockers and get explicit owner approval.

## Release order

1. Prepare a dedicated production Firebase project using [FIREBASE_SETUP.md](FIREBASE_SETUP.md). Set production-only Vercel configuration for the existing application with NEXT_PUBLIC_SITE_URL=https://lift-force.vercel.app. Keep the previous deployment active. Never promote a preview built with staging values. Build a production-targeted deployment without assigning domains and verify its environment.
2. For a **new** database, apply `workforce_core`, `reference_catalog`, `available_manpower_marketplace`, `manpower_invitation_listing_index`, `requirement_role_isolation`, then `firebase_identity`. On the audited production baseline the only new migration is [20261224060146_firebase_identity.sql](supabase/migrations/20261224060146_firebase_identity.sql). After approval schedule a low-traffic window. Apply it once as an atomic migration. It briefly locks Auth writes, moves the legacy FK, backfills identity rows, and rewrites enumerated helpers and policies. Definitions and schema changes must commit together.
3. Confirm the following checks. Also compare all affected policies in pg_policies against review, including Storage. Newly created Firebase-only accounts will not have legacy IDs.

```sql
select count(*) from public.accounts a left join private.identities i on i.account_id=a.id
where i.account_id is null;
select count(*) from private.identities i left join auth.users u on u.id=i.legacy_id
where i.legacy_id is not null and u.id is null;
select tablename from pg_tables where schemaname='public' and not rowsecurity;
select schemaname,tablename,policyname from pg_policies
where schemaname in ('public','storage') and concat(qual,with_check) like '%auth.uid()%';
select proname from pg_proc where pronamespace='private'::regnamespace and prosrc like '%auth.uid()%';
select id,public from storage.buckets where id in ('documents','profile-media');
```

4. Configure the singleton issuer pair in private.web_auth and then add the production Firebase provider in Supabase. Check signing-key resolution and the legacy API issuer. Keep legacy email confirmation and session settings. Verify RLS, signed downloads, old Android access and security advisors. Retain the old deployment until the checks pass.
5. Release the reviewed commit using the existing Git/Vercel workflow with owner approval. Confirm that `https://lift-force.vercel.app` points at the production build, the sign-in page has no configuration warnings and anonymous dashboards redirect. Check public directories and mobile navigation, legitimate existing sign-ins with owner consent, Firebase claims and server logs. Do not create production QA records without separate authorization. Monitor 401/403/5xx rates and rejected links.

## Existing users and administrators

Tell users to register with the same verified address or use its Google account. After Firebase verification, enter the original Liftwork password in the linking step. This proves control of both identities. The stored UUID, profile and role win. Existing passwords are not copied. A legacy-only password needs the original recovery process. Firebase password reset changes only the Firebase password. Resolve unconfirmed addresses through the original provider and check recovery delivery before rollout. No automatic linking of mismatched or re-created accounts is permitted. Investigate any manual change with evidence of control of both identities and an audit trail.

Administrators must be provisioned from a trusted database session. Confirm the exact UUID and operator authorization, check the current mapping, then update accounts.role and profiles.kind together to ADMIN inside a transaction. Verify exactly one affected row per table. There is no web promotion action.

## Failure and rollback

- **Transaction failure** — roll back the transaction. Check schema and migration history before retrying. If the migration committed but configuration failed, keep the old deployment running. Legacy UUIDs and the original signup trigger still work. Complete or correct the issuer configuration before enabling Firebase.
- **Preview or promotion failure** — roll the production domain back to the saved Vercel deployment and restore previous production settings for subsequent builds. Ensure main will not immediately redeploy the failing release. Do not change Android sessions. Verify legacy login, job privacy and Storage paths.
- **Identity or access incident** — suspend affected accounts promptly, disable the Firebase integration for the affected environment if required and rotate affected credentials. Disable Firebase refresh for compromised accounts. Encrypted cookies can be invalidated by rotating SESSION_SECRET. Already-issued direct JWTs and signed URLs require separate containment.
- **After new registrations** — keep identity tables, triggers, FK and all business rows. Firebase-only users cannot use the old login. Communicate temporary loss of web access and roll forward with a corrected build. Do not create a second legacy identity, drop mappings, or reinstate the former FK while Firebase-only accounts exist. Prefer a reviewed forward repair. A destructive restore risks losing new writes and requires a separate recovery decision with reconciliation and approval.
