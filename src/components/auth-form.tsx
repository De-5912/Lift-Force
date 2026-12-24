"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  applyActionCode,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { browserAuth, authMessage } from "@/lib/firebase/client";
import { AUTH_ACTION_TIMEOUT_MS, withTimeout } from "@/lib/supabase/config";
import { Field } from "./ui";
import { Feedback } from "./action-form";
import type { ActionResult } from "@/app/actions";

type Details = { role: string; name: string };
type Step = "start" | "verify" | "onboard" | "link" | "done";
export function AuthForm({
  mode,
  initialRole = "WORKER",
  enabled,
  unavailableMessage,
}: {
  mode: string;
  initialRole?: string;
  enabled: boolean;
  unavailableMessage?: string;
}) {
  const [result, setResult] = useState<ActionResult>({});
  const [step, setStep] = useState<Step>("start");
  const [pending, setPending] = useState(false);
  const [details, setDetails] = useState<Details>();
  const register = mode === "register",
    forgot = mode === "forgot-password",
    reset = mode === "reset-password",
    verify = mode === "verify-email",
    login = mode === "sign-in";
  const fields = (register && step === "start") || step === "onboard";

  async function run(
    operation: (signal: AbortSignal) => Promise<void>,
    deadline = AUTH_ACTION_TIMEOUT_MS,
  ) {
    const abort = new AbortController();
    setPending(true);
    setResult({});
    try {
      await withTimeout(operation(abort.signal), deadline, "timeout");
    } catch (error) {
      setResult({
        error: authMessage(
          error instanceof Error && error.message === "timeout"
            ? "timeout"
            : error,
        ),
      });
    } finally {
      abort.abort();
      setPending(false);
    }
  }

  async function exchange(
    user: User,
    signal: AbortSignal,
    profile?: Details,
    originalPassword?: string,
  ) {
    signal.throwIfAborted();
    if (!user.emailVerified) {
      setStep("verify");
      setResult({
        success:
          "Verify your email, then return here. You can request another link below.",
      });
      return;
    }
    const idToken = await user.getIdToken(true);
    const response = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        idToken,
        refreshToken: user.refreshToken,
        ...profile,
        originalPassword,
      }),
      signal,
    });
    const { state } = await response.json();
    signal.throwIfAborted();
    if (state === "link" || state === "onboard") {
      setStep(state);
      return;
    }
    if (!response.ok || !["created", "ready"].includes(state)) {
      if (state === "expired") setStep("start");
      throw state;
    }
    await signOut(browserAuth());
    window.location.replace(
      state === "created" ? "/dashboard/profile" : "/dashboard",
    );
  }
  async function sendVerification(signal: AbortSignal) {
    const user = browserAuth().currentUser;
    if (!user) throw "expired";
    await sendEmailVerification(user, {
      url: window.location.origin + "/sign-in",
    });
    signal.throwIfAborted();
    setResult({
      success:
        "Verification sent. Check your inbox and spam folder. After verifying, continue below.",
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const get = (key: string) => String(form.get(key) ?? "");
    const email = get("email").trim(),
      password = get("password");
    void run(async (signal) => {
      const auth = browserAuth();
      const profile = fields
        ? { role: get("role"), name: get("name").trim() }
        : details;
      if (fields) setDetails(profile);
      if (step !== "start") {
        const user = auth.currentUser;
        if (!user) throw "expired";
        if (step === "verify") await reload(user);
        return exchange(
          user,
          signal,
          profile,
          step === "link" ? get("originalPassword") : undefined,
        );
      }
      if (forgot) {
        await sendPasswordResetEmail(auth, email, {
          url: window.location.origin + "/sign-in",
        });
        signal.throwIfAborted();
        setResult({
          success: "If an account exists, check your email for a reset link.",
        });
        return;
      }
      if (reset || verify) {
        const code = new URLSearchParams(window.location.search).get("oobCode");
        if (!code) throw "missing-code";
        if (reset) await confirmPasswordReset(auth, code, password);
        else await applyActionCode(auth, code);
        signal.throwIfAborted();
        window.history.replaceState(null, "", window.location.pathname);
        setStep("done");
        setResult({
          success: reset
            ? "Password updated. Sign in with your new password."
            : "Email verified. Return to registration or sign in to continue.",
        });
        return;
      }
      if (register) {
        await createUserWithEmailAndPassword(auth, email, password);
        signal.throwIfAborted();
        setStep("verify");
        await sendVerification(signal);
        return;
      }
      const { user } = await signInWithEmailAndPassword(auth, email, password);
      await exchange(user, signal);
    });
  }
  const button =
    step === "link"
      ? "Link existing account"
      : step === "onboard"
        ? "Complete registration"
        : step === "verify"
          ? "I’ve verified my email"
          : register
            ? "Create account"
            : forgot
              ? "Send reset link"
              : reset
                ? "Update password"
                : verify
                  ? "Verify email"
                  : "Sign in";
  return (
    <form onSubmit={submit}>
      {!enabled && <div className="notice">{unavailableMessage}</div>}
      {step === "start" && (login || register) && (
        <>
          <button
            type="button"
            className="button secondary"
            disabled={pending || !enabled}
            onClick={() =>
              void run(async (signal) => {
                const { user } = await signInWithPopup(
                  browserAuth(),
                  new GoogleAuthProvider(),
                );
                await exchange(user, signal);
              }, 120000)
            }
          >
            Continue with Google
          </button>
          <p className="auth-divider">or use email</p>
        </>
      )}
      {fields && (
        <>
          <Field label="I’m joining as">
            <select name="role" defaultValue={details?.role ?? initialRole}>
              <option value="WORKER">Individual worker</option>
              <option value="VENDOR">Manpower vendor</option>
              <option value="COMPANY">Client company</option>
            </select>
          </Field>
          <Field label="Full name / company name">
            <input
              name="name"
              defaultValue={details?.name}
              autoComplete="name"
              minLength={2}
              maxLength={180}
              required
            />
          </Field>
        </>
      )}
      {step === "link" && (
        <>
          <p>
            Keep your original profile, role and records. Confirm the password
            you used on Liftwork before the upgrade.
          </p>
          <Field label="Original Liftwork password">
            <input
              name="originalPassword"
              type="password"
              autoComplete="current-password"
              required
              maxLength={256}
            />
          </Field>
        </>
      )}
      {step === "start" && !reset && !verify && (
        <Field label="Email address">
          <input name="email" type="email" autoComplete="email" required />
        </Field>
      )}
      {step === "start" && !forgot && !verify && (
        <Field
          label={reset ? "New password" : "Password"}
          hint={login ? undefined : "Use at least 12 characters."}
        >
          <input
            type="password"
            name="password"
            minLength={login ? 1 : 12}
            maxLength={128}
            autoComplete={login ? "current-password" : "new-password"}
            required
          />
        </Field>
      )}
      {step !== "done" && (
        <button
          className="button"
          disabled={pending || !enabled}
          aria-busy={pending}
        >
          {pending ? "Please wait…" : button}
        </button>
      )}
      {step === "verify" && (
        <button
          type="button"
          className="text-button"
          disabled={pending}
          onClick={() => void run(sendVerification)}
        >
          Resend verification email
        </button>
      )}
      <Feedback result={result} />
      <div className="auth-links">
        <Link href={login ? "/register" : "/sign-in"}>
          {login ? "Create an account" : "Back to sign in"}
        </Link>
        {!forgot && <Link href="/forgot-password">Forgot password?</Link>}
      </div>
      {login && step === "start" && (
        <p>
          Used Liftwork before the upgrade?{" "}
          <Link href="/register">
            <u>Register with the same email</u>
          </Link>{" "}
          to link your existing account.
        </p>
      )}
    </form>
  );
}
