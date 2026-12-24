"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bookmark, Trash2 } from "lucide-react";
import { type ActionResult } from "@/app/actions";
import { useCommandRetry } from "@/lib/use-command-retry";
import type { SavedSearch } from "@/lib/domain";
import { Feedback } from "./action-form";

export function SavedSearchBar({
  target,
  savedSearches,
  currentFilters,
  onApply,
  canSave,
}: {
  target: SavedSearch["target"];
  savedSearches: SavedSearch[];
  currentFilters: Record<string, unknown>;
  onApply: (filters: Record<string, unknown>) => void;
  canSave: boolean;
}) {
  const router = useRouter();
  const { busy, submit } = useCommandRetry();
  const [name, setName] = useState("");
  const [showInput, setShowInput] = useState(false);
  const [result, setResult] = useState<ActionResult>({});

  if (!canSave) return null;

  return (
    <div
      className="panel"
      style={{ padding: "14px 18px", marginBottom: 18 }}
      aria-label="Saved searches"
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <strong style={{ fontSize: "0.85rem" }}>Saved searches:</strong>
          {savedSearches.length ? (
            savedSearches.map((s) => (
              <span
                key={s.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  background: "#edf1eb",
                  padding: "3px 8px",
                  borderRadius: 4,
                  fontSize: "0.82rem",
                }}
              >
                <button
                  type="button"
                  className="text-button"
                  style={{ padding: "2px 4px", fontSize: "0.82rem" }}
                  onClick={async () => {
                    onApply(s.filters ?? {});
                    await submit("touch_saved_search", { id: s.id });
                  }}
                >
                  {s.name}
                </button>
                <button
                  type="button"
                  aria-label={`Delete saved search ${s.name}`}
                  style={{
                    background: "transparent",
                    color: "#64726d",
                    padding: 2,
                  }}
                  disabled={busy}
                  onClick={async () => {
                    const res = await submit("delete_saved_search", {
                      id: s.id,
                    });
                    if (res?.success) router.refresh();
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </span>
            ))
          ) : (
            <small>None saved yet for this directory.</small>
          )}
        </div>
        <button
          type="button"
          className="button secondary small"
          onClick={() => setShowInput((v) => !v)}
        >
          <Bookmark size={14} />{" "}
          {showInput ? "Cancel" : "Save current search"}
        </button>
      </div>
      {showInput && (
        <form
          style={{
            display: "flex",
            gap: 10,
            marginTop: 12,
            flexWrap: "wrap",
            alignItems: "center",
          }}
          onSubmit={async (e) => {
            e.preventDefault();
            if (name.trim().length < 2) {
              setResult({ error: "Enter a name of at least 2 characters." });
              return;
            }
            const res = await submit("save_search", {
              name: name.trim(),
              target,
              filters: currentFilters,
            });
            if (!res) return;
            setResult(res);
            if (res.success) {
              setName("");
              setShowInput(false);
              router.refresh();
            }
          }}
        >
          <input
            aria-label="Saved search name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Urgent Mumbai Technicians"
            minLength={2}
            maxLength={120}
            required
            style={{ flex: "1 1 220px" }}
          />
          <button className="button small" disabled={busy}>
            {busy ? "Saving…" : "Save search"}
          </button>
        </form>
      )}
      <Feedback result={result} />
    </div>
  );
}
