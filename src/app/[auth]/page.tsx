import { notFound } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getAuthAvailability } from "@/lib/supabase/server";
const titles: Record<string, string> = {
  "sign-in": "Welcome back",
  register: "Join the workforce network",
  "forgot-password": "Reset your password",
  "reset-password": "Choose a new password",
  "verify-email": "Confirm your email",
};
export default async function AuthPage({
  params,
  searchParams,
}: {
  params: Promise<{ auth: string }>;
  searchParams: Promise<{ role?: string; mode?: string }>;
}) {
  const { auth } = await params,
    query = await searchParams;
  const mode =
    auth === "auth-action"
      ? query.mode === "verifyEmail"
        ? "verify-email"
        : query.mode === "resetPassword"
          ? "reset-password"
          : ""
      : auth;
  if (!Object.hasOwn(titles, mode)) notFound();
  const availability = getAuthAvailability();
  return (
    <div className="auth-wrap">
      <div className="panel">
        <p className="eyebrow">LIFTWORK ACCOUNTS</p>
        <h1>{titles[mode]}</h1>
        <p>Connect with India’s elevator project workforce.</p>
        <AuthForm
          key={mode}
          mode={mode}
          initialRole={
            ["COMPANY", "VENDOR", "WORKER"].includes(query.role ?? "")
              ? query.role
              : "WORKER"
          }
          enabled={availability.enabled}
          unavailableMessage={availability.message}
        />
      </div>
    </div>
  );
}
