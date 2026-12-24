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
- **Pre-cutover encrypted backup**: `prod-backup-kjqnwbrtubauyqkqwqap-pre-pr2.enc.json` (`liftwork-backup-aes-256-gcm-v1`, `352,967` bytes, SHA-256 prefix `b8ceeb6020cfed2b...`), stored outside Git in project resources.
  - **Envelope schema**: Nested `kdf` (`algorithm: "scrypt"`, `N: 16384`, `r: 8`, `p: 1`, `keylen: 32`, Base64 `kdf.salt_b64`, `kdf.passphrase_source`), nested `cipher` (`algorithm: "aes-256-gcm"`, Base64 `cipher.iv_b64`, Base64 `cipher.auth_tag_b64`), `plaintext_bytes`, `plaintext_sha256`, and Base64 `ciphertext_b64`.
  - **Verification & offline decryption**: Use `scripts/backup-crypto.mjs` (never pass secrets on the command line; export the passphrase in an environment variable):
    - Legacy pre-PR #2 archive verification: `BACKUP_KEY_ENV=LEGACY_KEY node scripts/backup-crypto.mjs verify <backup.enc.json>` (or derive `crypto.scryptSync(passphrase, Buffer.from(enc.kdf.salt_b64, "base64"), enc.kdf.keylen, { N: enc.kdf.N, r: enc.kdf.r, p: enc.kdf.p })` and decrypt `Buffer.from(enc.ciphertext_b64, "base64")` with `aes-256-gcm`, `Buffer.from(enc.cipher.iv_b64, "base64")`, and `Buffer.from(enc.cipher.auth_tag_b64, "base64")`).
    - Re-encrypting to an independently managed owner backup key (without rotating live Supabase/Firebase credentials): `OLD_BACKUP_KEY_ENV=LEGACY_KEY BACKUP_KEY_ENV=LIFTWORK_BACKUP_ENCRYPTION_KEY node scripts/backup-crypto.mjs rekey <old.enc.json> <rekeyed.enc.json>`. All new backups must use an independently managed `LIFTWORK_BACKUP_ENCRYPTION_KEY` stored in the owner's secret vault rather than live database or authentication credentials.
  - **Recovery limitation**: This is a validated logical snapshot (schema, policies, functions, grants, `auth.users`, `auth.identities`, `private.*`, 35 public tables, Storage metadata); it is not a physical WAL-G/PITR restore.

## Operation Liftwork III production release record (24 December 2026)

- **Status**: Released to `https://lift-force.vercel.app` via PR #3 (`feature/liftwork-product-expansion` @ `5f280d5` merged to `main` at `f84aa51b3d95c1c2a346ef3db9ed3eff0407b577`).
- **Live release deployment**: `dpl_8JX1bCFepH61VZ6V9VyxUnFuKPrY` (`main` @ `f84aa51`; subsequent documentation commits deploy from `main`).
- **Prior rollback deployment**: `dpl_4ktFWYW2Z2hpbcVk1o8uH7Vzs9Uq` (`main` @ `d24390a`, compatible with the strictly additive 10-migration schema).
- **Applied production migrations (`kjqnwbrtubauyqkqwqap`)**: `20261224160000_product_expansion.sql` (`20261224160000`, `60,098` bytes, SHA-256 `0536b8a2d044969c`) and `20261224163000_harden_expansion_invariants.sql` (`20261224163000`, `16,653` bytes, SHA-256 `dcba9402fe324c73`), preserving all 8 prior migrations, all 3 original accounts and UUID mappings, 45/45 public tables with RLS, 4 MiB private `documents` bucket, Firebase TPA (`liftwork-prod-5912`), and legacy Supabase Auth.
- **Encrypted backups (independently managed `LIFTWORK_BACKUP_ENCRYPTION_KEY`, retained in Project Resources outside Git)**:
  - `prod-backup-kjqnwbrtubauyqkqwqap-pre-pr2-rekeyed.enc.json` (`352,930` encrypted bytes / `264,191` plaintext bytes, SHA-256 prefix `b8ceeb6020cfed2b`, re-encrypted from legacy `service_role` key).
  - `prod-backup-kjqnwbrtubauyqkqwqap-pre-pr3.enc.json` (`659,066` encrypted bytes / `493,792` plaintext bytes, SHA-256 prefix `f7fb058d86999950`, fresh pre-PR #3 full logical snapshot across 36 public tables, 5 private tables, auth, storage, DDL, policies, and 8 migrations).
  - Verify/decrypt offline using `LIFTWORK_BACKUP_ENCRYPTION_KEY=<owner-key> node scripts/backup-crypto.mjs <verify|decrypt> <backup.enc.json> [out.json]`. Both archives are logical snapshots, not physical WAL-G/PITR restores.
