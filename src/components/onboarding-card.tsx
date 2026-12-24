"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Circle, X } from "lucide-react";
import { useCommandRetry } from "@/lib/use-command-retry";
import type { AccountRole } from "@/lib/domain";

export type OnboardingStep = {
  label: string;
  done: boolean;
  href: string;
  cta: string;
};

export function OnboardingCard({
  role,
  completion,
  steps,
}: {
  role: AccountRole;
  completion: number;
  steps: OnboardingStep[];
}) {
  const router = useRouter();
  const { busy, submit } = useCommandRetry();
  const [hidden, setHidden] = useState(false);

  if (hidden) return null;

  const doneCount = steps.filter((s) => s.done).length;
  const heading =
    role === "COMPANY"
      ? "Getting started for companies"
      : role === "VENDOR"
        ? "Getting started for manpower vendors"
        : "Getting started for elevator professionals";

  return (
    <section
      className="panel"
      style={{
        marginBottom: 22,
        borderLeft: "4px solid var(--green)",
      }}
      aria-label="Guided onboarding"
    >
      <div className="submission-top" style={{ marginBottom: 10 }}>
        <div>
          <p className="eyebrow" style={{ marginBottom: 4 }}>
            Guided onboarding · {doneCount} of {steps.length} complete
          </p>
          <h2 style={{ marginBottom: 4 }}>{heading}</h2>
          <p style={{ marginBottom: 0 }}>
            Profile completion: <strong>{completion}%</strong>. Complete these
            steps to speed up matching and mobilization.
          </p>
        </div>
        <button
          type="button"
          className="text-button"
          disabled={busy}
          aria-label="Dismiss onboarding guide"
          onClick={async () => {
            setHidden(true);
            await submit("update_preferences", { onboarding_dismissed: true });
            router.refresh();
          }}
        >
          <X size={15} /> Dismiss
        </button>
      </div>
      <div className="progress" style={{ marginBottom: 14 }}>
        <span style={{ width: `${Math.round((doneCount / steps.length) * 100)}%` }} />
      </div>
      <div className="onboarding-grid">
        {steps.map((step) => (
          <div className="onboarding-step" key={step.label}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {step.done ? (
                <CheckCircle2 size={17} color="#37654b" />
              ) : (
                <Circle size={17} color="#64726d" />
              )}
              <strong>{step.label}</strong>
            </div>
            {!step.done && (
              <Link className="text-button" href={step.href}>
                {step.cta} →
              </Link>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
