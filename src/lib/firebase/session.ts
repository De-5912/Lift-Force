import { EncryptJWT, jwtDecrypt, base64url } from "jose";
import { z } from "zod";
import { createTimedFetch } from "../supabase/config";

export const sessionLifetime = 5 * 24 * 3600;
export const cookieName =
  process.env.NEXT_PUBLIC_SITE_URL?.startsWith("https://") || process.env.VERCEL
    ? "__Host-liftwork"
    : "liftwork-local";
export const cookieOptions = {
  secure: cookieName.startsWith("__Host-"),
  sameSite: "lax" as const,
  httpOnly: true,
  path: "/",
};
const schema = z.object({
  idToken: z.string().min(1),
  refreshToken: z.string().min(1),
  uid: z.string().min(1),
  accountId: z.uuid(),
  tokenExpires: z.number().int(),
  exp: z.number().int(),
});
export type Session = z.infer<typeof schema>;
function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || !/^[\w-]{43}$/.test(secret))
    throw new Error("Session configuration missing");
  return base64url.decode(secret);
}
export async function seal(session: Session) {
  const value = await new EncryptJWT(schema.parse(session))
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuedAt()
    .setJti(crypto.randomUUID())
    .encrypt(key());
  if (value.length > 3900) throw new Error("Session too large");
  return value;
}
export async function unseal(value?: string) {
  if (!value) return null;
  try {
    const { payload } = await jwtDecrypt(value, key(), {
      keyManagementAlgorithms: ["dir"],
      contentEncryptionAlgorithms: ["A256GCM"],
    });
    return schema.parse(payload);
  } catch {
    return null;
  }
}
export const now = () => Math.floor(Date.now() / 1000);
export function allowedOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (
    !origin ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return false;
  const expected = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  return (
    origin === expected &&
    (request.headers.get("host") ?? new URL(request.url).host) ===
      new URL(origin).host
  );
}
export async function refresh(refreshToken: string) {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const response = await createTimedFetch(6500)(
    "https://securetoken.googleapis.com/v1/token?key=" +
      encodeURIComponent(apiKey ?? ""),
    {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      }),
      cache: "no-store",
      redirect: "error",
    },
  );
  if (!response.ok) throw new Error("Session renewal failed");
  const data = z
    .object({
      id_token: z.string(),
      refresh_token: z.string(),
      user_id: z.string(),
      expires_in: z.coerce.number().positive(),
    })
    .parse(await response.json());
  return {
    uid: data.user_id,
    idToken: data.id_token,
    refreshToken: data.refresh_token,
    tokenExpires: now() + Math.min(3600, data.expires_in),
  };
}
