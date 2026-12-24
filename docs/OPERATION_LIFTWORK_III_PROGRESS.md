# Operation Liftwork III — Implementation Progress Record

- **Branch**: `feature/liftwork-product-expansion`
- **Production baseline**: `main` @ `d24390a033fb982f290084aa39c1d98d60d50c13` (8 migrations preserved)
- **Target staging**: Supabase `cystqyjssjmnhvgyjkxw`, Firebase `liftwork-auth-5912`, Vercel protected preview
- **Target production (pending approval checkpoint)**: `https://lift-force.vercel.app` (`kjqnwbrtubauyqkqwqap`, `liftwork-prod-5912`)

## Milestone Checklist

| Phase | Feature Group | Status | DB Migration | Tests | Notes |
| --- | --- | --- | --- | --- | --- |
| Prep | Backup envelope docs fix + `scripts/backup-crypto.mjs` | Completed | None | `tests/backup-crypto.test.ts` | Corrected Base64 nested fields (`kdf.salt_b64`, `cipher.iv_b64`, `cipher.auth_tag_b64`); added independent-key rekeying CLI. Owner supplies `LIFTWORK_BACKUP_ENCRYPTION_KEY` at cutover. |
| Schema | Migration #9 (`20261224160000_product_expansion.sql`) | In progress | #9 | PGlite regression suite | Strictly additive tables, RLS, triggers, and `private.expansion_command` dispatcher preserving all 8 prior migrations. |
| Phase A | Preferred manpower network, direct worker invitations, requirement templates, urgent requirements | Planned | #9 | Unit + DB + Staging | Private company networks, role-specific worker invites, clean reusable templates, urgency deadlines. |
| Phase B | Role-specific action centres, manpower fulfillment dashboard, project activity timelines, navigation improvements | Planned | #9 | Unit + DB + Staging | Operational queues across all 4 roles, non-double-counted role lifecycle breakdown, participant-scoped timelines. |
| Phase C | Structured commercial offers/counteroffers, availability calendars & scheduling | Planned | #9 | Unit + DB + Staging | Revision history, immutable accepted terms integrated into deployments, declared vs. committed calendars. |
| Phase D | Smart deterministic matching, advanced discovery & URL-preserved filtering, saved searches, recently viewed, enhanced comparisons | Planned | #9 | Unit + DB + Staging | Transparent match explanations, multi-role/urgent/range filters, saved search new-match alerts, private recent views. |
| Phase E | Printable summaries, categorized notifications & preferences, guided onboarding, responsive polish, PWA installability | Planned | #9 | Unit + Browser + Staging | Print-to-PDF commercial summaries, grouped notifications, dismissible onboarding, safe manifest/icons without caching private data. |
| Phase F | Full automated suite, staging migration & acceptance Scenarios A–H, PR & preview, before/after screenshots, production approval checkpoint | Planned | Staging only | Full suite + Playwright (390/768/1440px) | Production untouched until explicit owner approval. |
