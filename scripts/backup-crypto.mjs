#!/usr/bin/env node
/**
 * Liftwork encrypted backup envelope utility (`liftwork-backup-aes-256-gcm-v1`).
 *
 * Keeps backup encryption independent of live database/authentication credentials:
 * passphrases are supplied strictly via environment variables (default:
 * `LIFTWORK_BACKUP_ENCRYPTION_KEY`), never via CLI flags or repository files.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ENVELOPE_FORMAT = "liftwork-backup-aes-256-gcm-v1";
const DEFAULT_KDF = { algorithm: "scrypt", N: 16384, r: 8, p: 1, keylen: 32 };

export function deriveKey(passphrase, kdf) {
  if (!passphrase || typeof passphrase !== "string" || passphrase.length < 16) {
    throw new Error(
      "Backup encryption passphrase must be at least 16 characters.",
    );
  }
  if (kdf?.algorithm !== "scrypt") {
    throw new Error(`Unsupported KDF algorithm: ${kdf?.algorithm ?? "none"}`);
  }
  const salt = Buffer.from(kdf.salt_b64, "base64");
  if (salt.length < 16) {
    throw new Error("Invalid KDF salt in backup envelope.");
  }
  return crypto.scryptSync(passphrase, salt, kdf.keylen ?? 32, {
    N: kdf.N ?? 16384,
    r: kdf.r ?? 8,
    p: kdf.p ?? 1,
  });
}

export function encryptEnvelope(
  plaintextBuffer,
  passphrase,
  {
    projectRef = "",
    passphraseSource = "Independently managed LIFTWORK_BACKUP_ENCRYPTION_KEY (owner secret vault)",
    createdAt = new Date().toISOString(),
  } = {},
) {
  const plaintext = Buffer.isBuffer(plaintextBuffer)
    ? plaintextBuffer
    : Buffer.from(String(plaintextBuffer), "utf8");
  const salt = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const kdf = {
    ...DEFAULT_KDF,
    salt_b64: salt.toString("base64"),
    passphrase_source: passphraseSource,
  };
  const key = deriveKey(passphrase, kdf);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const sha256 = crypto.createHash("sha256").update(plaintext).digest("hex");

  return {
    format: ENVELOPE_FORMAT,
    created_at: createdAt,
    project_ref: projectRef,
    kdf,
    cipher: {
      algorithm: "aes-256-gcm",
      iv_b64: iv.toString("base64"),
      auth_tag_b64: authTag.toString("base64"),
    },
    plaintext_bytes: plaintext.length,
    plaintext_sha256: sha256,
    ciphertext_b64: ciphertext.toString("base64"),
  };
}

export function decryptEnvelope(envelope, passphrase) {
  if (!envelope || envelope.format !== ENVELOPE_FORMAT) {
    throw new Error(
      `Unsupported backup envelope format: ${envelope?.format ?? "unknown"}`,
    );
  }
  if (envelope.cipher?.algorithm !== "aes-256-gcm") {
    throw new Error(
      `Unsupported cipher algorithm: ${envelope.cipher?.algorithm ?? "none"}`,
    );
  }
  const key = deriveKey(passphrase, envelope.kdf);
  const iv = Buffer.from(envelope.cipher.iv_b64, "base64");
  const authTag = Buffer.from(envelope.cipher.auth_tag_b64, "base64");
  const ciphertext = Buffer.from(envelope.ciphertext_b64, "base64");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  if (plaintext.length !== envelope.plaintext_bytes) {
    throw new Error("Decrypted byte length does not match envelope metadata.");
  }
  const actualSha = crypto.createHash("sha256").update(plaintext).digest("hex");
  if (actualSha !== envelope.plaintext_sha256) {
    throw new Error("Decrypted SHA-256 does not match envelope digest.");
  }
  return plaintext;
}

export function verifyEnvelope(envelope, passphrase) {
  const plaintext = decryptEnvelope(envelope, passphrase);
  return {
    ok: true,
    format: envelope.format,
    project_ref: envelope.project_ref,
    plaintext_bytes: plaintext.length,
    plaintext_sha256_prefix: envelope.plaintext_sha256.slice(0, 16),
    passphrase_source: envelope.kdf?.passphrase_source ?? "",
  };
}

export function rekeyEnvelope(
  envelope,
  oldPassphrase,
  newPassphrase,
  {
    passphraseSource = "Independently managed LIFTWORK_BACKUP_ENCRYPTION_KEY (owner secret vault)",
  } = {},
) {
  const plaintext = decryptEnvelope(envelope, oldPassphrase);
  return encryptEnvelope(plaintext, newPassphrase, {
    projectRef: envelope.project_ref,
    passphraseSource,
    createdAt: envelope.created_at,
  });
}

function runCli(argv) {
  const [cmd, inputPath, outputPath] = argv;
  if (!cmd || !inputPath) {
    console.error(
      "Usage: node scripts/backup-crypto.mjs <verify|decrypt|encrypt|rekey> <input> [output]",
    );
    process.exitCode = 1;
    return;
  }
  const keyEnv = process.env.BACKUP_KEY_ENV || "LIFTWORK_BACKUP_ENCRYPTION_KEY";
  const key = process.env[keyEnv];

  if (cmd === "verify") {
    const env = JSON.parse(fs.readFileSync(inputPath, "utf8"));
    console.log(JSON.stringify(verifyEnvelope(env, key), null, 2));
    return;
  }
  if (cmd === "decrypt") {
    if (!outputPath) throw new Error("Output path required for decrypt.");
    const env = JSON.parse(fs.readFileSync(inputPath, "utf8"));
    const plaintext = decryptEnvelope(env, key);
    fs.writeFileSync(outputPath, plaintext, { mode: 0o600 });
    console.log(
      JSON.stringify({
        ok: true,
        plaintext_bytes: plaintext.length,
        output: path.basename(outputPath),
      }),
    );
    return;
  }
  if (cmd === "encrypt") {
    if (!outputPath) throw new Error("Output path required for encrypt.");
    const plaintext = fs.readFileSync(inputPath);
    const envelope = encryptEnvelope(plaintext, key, {
      projectRef: process.env.SUPABASE_PROJECT_REF || "",
    });
    fs.writeFileSync(outputPath, JSON.stringify(envelope, null, 2), {
      mode: 0o600,
    });
    console.log(
      JSON.stringify({
        ok: true,
        format: envelope.format,
        plaintext_bytes: envelope.plaintext_bytes,
        plaintext_sha256_prefix: envelope.plaintext_sha256.slice(0, 16),
      }),
    );
    return;
  }
  if (cmd === "rekey") {
    if (!outputPath) throw new Error("Output path required for rekey.");
    const oldEnv = process.env.OLD_BACKUP_KEY_ENV || "LIFTWORK_OLD_BACKUP_KEY";
    const oldKey = process.env[oldEnv];
    const current = JSON.parse(fs.readFileSync(inputPath, "utf8"));
    const rekeyed = rekeyEnvelope(current, oldKey, key);
    verifyEnvelope(rekeyed, key);
    fs.writeFileSync(outputPath, JSON.stringify(rekeyed, null, 2), {
      mode: 0o600,
    });
    console.log(
      JSON.stringify({
        ok: true,
        format: rekeyed.format,
        plaintext_bytes: rekeyed.plaintext_bytes,
        plaintext_sha256_prefix: rekeyed.plaintext_sha256.slice(0, 16),
      }),
    );
    return;
  }
  throw new Error(`Unknown command: ${cmd}`);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  runCli(process.argv.slice(2));
}
