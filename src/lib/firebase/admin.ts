import "server-only";
import {
  getApps,
  initializeApp,
  cert,
  applicationDefault,
} from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { cache } from "react";
import { cookies } from "next/headers";
import { withTimeout } from "../supabase/config";
import { cookieName, unseal } from "./session";
import { validateIdentity } from "./identity";

export function adminAuth() {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!projectId || process.env.FIREBASE_AUTH_EMULATOR_HOST)
    throw new Error("Invalid Firebase server configuration");
  const existing = getApps().find((app) => app.name === "liftwork");
  if (existing) return getAuth(existing);
  const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const credential = serviceAccount
    ? cert(JSON.parse(serviceAccount))
    : applicationDefault();
  return getAuth(initializeApp({ projectId, credential }, "liftwork"));
}
export async function verify(token: string, fresh = false) {
  const claims = await withTimeout(
    adminAuth().verifyIdToken(token, true),
    8000,
    "Verification timed out",
  );
  return validateIdentity(
    claims,
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!,
    fresh,
  );
}
export const webSession = cache(async () => {
  const session = await unseal((await cookies()).get(cookieName)?.value);
  if (!session) return null;
  try {
    const user = await verify(session.idToken);
    if (user.uid !== session.uid || user.role !== "authenticated") return null;
    return { ...session, email: user.email };
  } catch {
    return null;
  }
});
