import type { DecodedIdToken } from "firebase-admin/auth";

// Only call after the Admin SDK has verified the JWT signature and checked revocation.
export function validateIdentity(
  claims: DecodedIdToken,
  project: string,
  fresh = false,
  now = Date.now() / 1000,
) {
  if (
    claims.iss !== "https://securetoken.google.com/" + project ||
    claims.aud !== project ||
    !claims.uid ||
    claims.uid !== claims.sub ||
    claims.uid.length > 128 ||
    !claims.email ||
    claims.email_verified !== true ||
    !["password", "google.com"].includes(claims.firebase?.sign_in_provider) ||
    claims.firebase.tenant ||
    !(claims.exp > now) ||
    !(claims.auth_time > 0 && claims.auth_time <= now + 30) ||
    (fresh && now - claims.auth_time > 300)
  )
    throw new Error("Verified sign-in required");
  return { uid: claims.uid, email: claims.email, role: claims.role as unknown };
}
