# Commercial workflow release

The release adds pre-response requirement editing, partial recruitment during deployment, overlapping capacity checks, release of unconfirmed selections, role-level fulfillment, and staff moderation history.

## Release order

1. Match the target and migration history to the approved baseline. Confirm a recoverable database backup, separate Storage coverage and a known rollback deployment.
2. Apply `20261224131115_commercial_workflows.sql`, then `20261224133221_complete_after_released_selection.sql`. Run each atomically. Keep the original six migrations.
3. Confirm account and identity counts, role grants and RLS, the 4 MiB private document limit, and both recorded versions. Deploy the web application after the database checks pass.

Existing users keep their UUIDs and sign-in providers. Deployment status can now be `CANCELLED`. Check legacy clients that parse statuses as enums and clients that still attempt document uploads above 4 MiB.

For a web regression, restore the prior web deployment and retain the compatible schema and records. Earlier builds may lack controls for the new status. Treat a database restore as a separate recovery decision and reconcile any writes after the backup before restoring.

## Production release record (24 December 2026)

- **Status**: Released to `https://lift-force.vercel.app` via PR #2 (`feature/liftwork-commercial-readiness` @ `6eb3d8b` merged to `main` at `d7768a2`).
- **Live baseline deployment**: `dpl_8RxNxrCjBfXuN1u8s3kGR3BMnVSt` (`main` @ `d7768a2`; subsequent documentation commits deploy from `main`).
- **Prior rollback deployment**: `dpl_4dbm5E7VorDXpViFLyeNjAx5nhk7` (`main` @ `241a254`, compatible with the upgraded 8-migration schema without displaying the new `CANCELLED` release controls).
- **Applied production migrations (`kjqnwbrtubauyqkqwqap`)**: `20261224131115_commercial_workflows.sql` (`20261224131115`) and `20261224133221_complete_after_released_selection.sql` (`20261224133221`), preserving all six prior migrations, all 3 original accounts and UUID mappings, 36/36 public tables with RLS, admin-only `moderation_history`, and the 4 MiB (`4194304` bytes) private `documents` bucket limit.
- **Pre-cutover encrypted backup**: `prod-backup-kjqnwbrtubauyqkqwqap-pre-pr2.enc.json` (AES-256-GCM + `scrypt`, `352,967` bytes, SHA-256 prefix `b8ceeb6020cfed2b...`), stored outside Git in project resources. To decrypt offline, derive the 32-byte key via `crypto.scryptSync(serviceRoleJwt, Buffer.from(enc.salt_hex, "hex"), 32)` using `kjqnwbrtubauyqkqwqap`'s legacy `service_role` JWT from Supabase Dashboard → Project Settings → API Keys, then decrypt `ciphertext_b64` with `aes-256-gcm` using `iv_hex` and `auth_tag_hex`. This is a validated logical snapshot (schema, policies, functions, grants, `auth.users`, `auth.identities`, `private.*`, 35 public tables, Storage metadata); it is not a physical WAL-G/PITR restore.

