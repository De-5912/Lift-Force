export const ENVELOPE_FORMAT: "liftwork-backup-aes-256-gcm-v1";
export type BackupEnvelope = {
  format: "liftwork-backup-aes-256-gcm-v1";
  created_at: string;
  project_ref: string;
  kdf: {
    algorithm: "scrypt";
    N: number;
    r: number;
    p: number;
    keylen: number;
    salt_b64: string;
    passphrase_source: string;
  };
  cipher: {
    algorithm: "aes-256-gcm";
    iv_b64: string;
    auth_tag_b64: string;
  };
  plaintext_bytes: number;
  plaintext_sha256: string;
  ciphertext_b64: string;
};
export function encryptEnvelope(
  plaintextBuffer: Buffer | string,
  passphrase: string,
  options?: { projectRef?: string; passphraseSource?: string; createdAt?: string },
): BackupEnvelope;
export function decryptEnvelope(
  envelope: BackupEnvelope,
  passphrase: string,
): Buffer;
export function verifyEnvelope(
  envelope: BackupEnvelope,
  passphrase: string,
): {
  ok: true;
  format: string;
  project_ref: string;
  plaintext_bytes: number;
  plaintext_sha256_prefix: string;
  passphrase_source: string;
};
export function rekeyEnvelope(
  envelope: BackupEnvelope,
  oldPassphrase: string,
  newPassphrase: string,
  options?: { passphraseSource?: string },
): BackupEnvelope;
