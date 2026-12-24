"use client";
import { useRef, useState } from "react";
import { command, type ActionResult } from "@/app/actions";
import { withTimeout } from "@/lib/supabase/config";

/** Keep the request ID when the response was lost, or rotate when the form changes. */
export function useCommandRetry() {
  const last = useRef<{ payload: string; id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);

  async function submit(
    op: string,
    payload: unknown,
  ): Promise<ActionResult | undefined> {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    const serialized = JSON.stringify([op, payload]);
    if (last.current?.payload !== serialized)
      last.current = { payload: serialized, id: crypto.randomUUID() };
    try {
      const result = await withTimeout(
        command(op, payload, last.current.id),
        15_000,
        "Command response timed out.",
      );
      if (result.success) last.current = null;
      return result;
    } catch {
      return {
        error:
          "The response was interrupted. Retry this same form to check whether it saved.",
      };
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  return { submit, busy };
}
