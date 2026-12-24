import { initializeApp, getApps } from "firebase/app";
import {
  initializeAuth,
  getAuth,
  inMemoryPersistence,
  browserPopupRedirectResolver,
} from "firebase/auth";

export function browserAuth() {
  const existing = getApps().find((a) => a.name === "liftwork");
  if (existing) return getAuth(existing);
  const app = initializeApp(
    {
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    },
    "liftwork",
  );
  return initializeAuth(app, {
    persistence: inMemoryPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  });
}

const errors: Record<string, string> = {
  "auth/invalid-email": "Enter a valid email address.",
  "auth/invalid-credential":
    "Check your email and password, or use Google. If you joined before the upgrade, register with the same email first.",
  "auth/wrong-password": "Check your email and password.",
  "auth/email-already-in-use":
    "This email is registered. Sign in or reset your password. Sign in to resend verification.",
  "auth/account-exists-with-different-credential":
    "Sign in with the original provider for this email. Accounts cannot be merged here.",
  "auth/credential-already-in-use":
    "This sign-in method is already linked. Use the original account.",
  "auth/weak-password": "Use a stronger password with at least 12 characters.",
  "auth/password-does-not-meet-requirements":
    "Choose a password of 12 to 128 characters.",
  "auth/too-many-requests":
    "Too many attempts. Wait a few minutes and try again.",
  "auth/user-disabled": "This account is disabled. Contact your administrator.",
  "auth/popup-blocked": "Allow pop-ups for this site and try Google again.",
  "auth/popup-closed-by-user": "Google sign-in was cancelled.",
  "auth/cancelled-popup-request": "Google sign-in was cancelled.",
  "auth/unauthorized-domain": "Google sign-in isn’t enabled on this domain.",
  "auth/invalid-action-code":
    "This link is invalid or has already been used. Request a new one.",
  "auth/expired-action-code": "This link expired. Request a new one.",
  "auth/network-request-failed":
    "Unable to reach Firebase. Check your connection and try again.",
  expired: "Sign-in expired or was revoked. Sign in again.",
  denied: "Unable to verify your identity. Sign in again.",
  suspended: "This account is suspended. Contact your administrator.",
  conflict:
    "An existing account needs manual verification. Ask your administrator to check the original email.",
  "invalid-proof":
    "Could not verify your original Liftwork password. Check it or recover your original account before linking.",
  invalid: "Check your name and account type and try again.",
  timeout: "Sign-in took too long. Check your connection and try again.",
  "missing-code": "Open the latest link in your email or request a new one.",
};
export function authMessage(error: unknown) {
  const code =
    error instanceof Error && "code" in error
      ? String(error.code)
      : String(error);
  return (
    errors[code] ?? "The account service is unavailable. Please try again."
  );
}
