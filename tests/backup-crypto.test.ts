import test from "node:test";
import assert from "node:assert/strict";
import {
  ENVELOPE_FORMAT,
  decryptEnvelope,
  encryptEnvelope,
  rekeyEnvelope,
  verifyEnvelope,
} from "../scripts/backup-crypto.mjs";

test("backup envelope encrypt/decrypt/verify/rekey matches liftwork-backup-aes-256-gcm-v1", () => {
  const sample = JSON.stringify({
    project_ref: "staging-test",
    accounts: [{ id: "00000000-0000-4000-8000-000000000001" }],
  });
  const legacyKey = "legacy-service-role-placeholder-key-32chars";
  const independentKey = "independent-owner-managed-backup-key-40chars";

  const envelope = encryptEnvelope(sample, legacyKey, {
    projectRef: "staging-test",
    passphraseSource: "Legacy test source",
  });

  assert.equal(envelope.format, ENVELOPE_FORMAT);
  assert.equal(typeof envelope.kdf.salt_b64, "string");
  assert.equal(typeof envelope.cipher.iv_b64, "string");
  assert.equal(typeof envelope.cipher.auth_tag_b64, "string");
  assert.equal(envelope.plaintext_bytes, Buffer.byteLength(sample, "utf8"));
  assert.equal(envelope.plaintext_sha256.length, 64);

  const decrypted = decryptEnvelope(envelope, legacyKey).toString("utf8");
  assert.equal(decrypted, sample);

  // Wrong passphrase fails GCM authentication
  assert.throws(() => decryptEnvelope(envelope, independentKey));

  // Tampered ciphertext fails GCM authentication
  const tampered = {
    ...envelope,
    ciphertext_b64: Buffer.from("tampered-payload").toString("base64"),
  };
  assert.throws(() => decryptEnvelope(tampered, legacyKey));

  // Rekey to independently managed key preserves exact plaintext digest and rejects old key
  const rekeyed = rekeyEnvelope(envelope, legacyKey, independentKey);
  assert.equal(rekeyed.plaintext_sha256, envelope.plaintext_sha256);
  assert.notEqual(rekeyed.kdf.salt_b64, envelope.kdf.salt_b64);
  assert.notEqual(rekeyed.cipher.iv_b64, envelope.cipher.iv_b64);
  assert.throws(() => decryptEnvelope(rekeyed, legacyKey));
  const summary = verifyEnvelope(rekeyed, independentKey);
  assert.equal(summary.ok, true);
  assert.equal(summary.plaintext_bytes, envelope.plaintext_bytes);
});
