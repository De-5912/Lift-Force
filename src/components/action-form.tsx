"use client";
import { useState, useTransition, type ReactNode } from "react";
import { type ActionResult, upload } from "@/app/actions";
import { useCommandRetry } from "@/lib/use-command-retry";
import { useRouter } from "next/navigation";
export function Feedback({ result }: { result: ActionResult }) {
  return result.error || result.success ? (
    <div
      role={result.error ? "alert" : "status"}
      className={`feedback ${result.error ? "error" : ""}`}
    >
      {result.error ?? result.success}
    </div>
  ) : null;
}
export function ActionForm({
  op,
  values = {},
  children,
  submit = "Save",
  redirectTo,
  confirm,
}: {
  op: string;
  values?: Record<string, unknown>;
  children?: ReactNode;
  submit?: string;
  redirectTo?: string;
  confirm?: string;
}) {
  const [result, setResult] = useState<ActionResult>({}),
    { busy: pending, submit: send } = useCommandRetry(),
    router = useRouter();
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (confirm && !window.confirm(confirm)) return;
        const fields = Object.fromEntries(new FormData(form));
        const res = await send(op, { ...values, ...fields });
        if (!res) return;
        setResult(res);
        if (res.success) {
          if (op === "message") form.reset();
          if (redirectTo) router.push(redirectTo);
          router.refresh();
        }
      }}
    >
      {children}
      <button className="button secondary" disabled={pending}>
        {pending ? "Saving…" : submit}
      </button>
      <Feedback result={result} />
    </form>
  );
}
export function CommandButton({
  op,
  values,
  label,
  confirm,
}: {
  op: string;
  values: Record<string, unknown>;
  label: string;
  confirm?: string;
}) {
  return (
    <ActionForm op={op} values={values} submit={label} confirm={confirm} />
  );
}
export function UploadForm({ jobId }: { jobId?: string }) {
  const [result, setResult] = useState<ActionResult>({}),
    [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const file = data.get("file");
        if (!(file instanceof File) || !file.size || file.size > 4194304) {
          setResult({ error: "Choose a PDF, JPEG or PNG up to 4 MB." });
          return;
        }
        start(async () => {
          try {
            setResult(await upload(data));
          } catch {
            setResult({
              error:
                "The upload response was interrupted. Check your documents before retrying.",
            });
          }
        });
      }}
    >
      <label className="field">
        <span>Private document (PDF, JPEG, PNG; up to 4 MB)</span>
        <input
          type="file"
          name="file"
          accept="application/pdf,image/jpeg,image/png"
          required
        />
      </label>
      {jobId && <input type="hidden" name="job_id" value={jobId} />}
      <button className="button secondary" disabled={pending}>
        {pending ? "Uploading…" : "Upload document"}
      </button>
      <Feedback result={result} />
    </form>
  );
}
