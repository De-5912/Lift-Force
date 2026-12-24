import "server-only";
import { createClient } from "@supabase/supabase-js";
import { webSession } from "../firebase/admin";
import {
  createTimedFetch,
  getSupabaseConfiguration,
  SUPABASE_REQUEST_TIMEOUT_MS,
} from "./config";

const supabaseFetch = createTimedFetch(SUPABASE_REQUEST_TIMEOUT_MS);
export const configured = () => getSupabaseConfiguration().ok;
export function getAuthAvailability() {
  const cfg = getSupabaseConfiguration();
  if (!cfg.ok) return { enabled: false, message: cfg.message };
  if (
    !process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    !process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    !process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
    !process.env.NEXT_PUBLIC_FIREBASE_APP_ID ||
    !process.env.NEXT_PUBLIC_SITE_URL ||
    !process.env.SESSION_SECRET ||
    (!process.env.GOOGLE_APPLICATION_CREDENTIALS &&
      !process.env.FIREBASE_SERVICE_ACCOUNT_JSON)
  ) {
    return {
      enabled: false,
      message:
        "Sign-in is temporarily unavailable. Firebase configuration is incomplete.",
    };
  }
  return { enabled: true };
}
export function userClient(token?: string) {
  const cfg = getSupabaseConfiguration();
  if (!cfg.ok) throw new Error(cfg.message);
  return createClient(cfg.url, cfg.key, {
    global: { fetch: supabaseFetch },
    accessToken: async () => token ?? null,
  });
}
export async function db() {
  const session = await webSession();
  return userClient(session?.idToken);
}
export { webSession };
