"use client";

import { useState } from "react";
import { Bookmark, Trash2 } from "lucide-react";
import type { SavedSearch } from "@/lib/domain";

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
  const [items, setItems] = useState<SavedSearch[]>(savedSearches);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [showInput, setShowInput] = useState(false);
  const [message, setMessage] = useState<{ error?: string; success?: string }>(
    {},
  );

  if (!canSave) return null;

  const runAction = async (op: string, payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      const { command } = await import("@/app/actions");
      const reqId =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : undefined;
      return await command(op, payload, reqId);
    } finally {
      setBusy(false);
    }
  };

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
        <div
          style={{
            display: "flex",
            gap: 8,
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          <strong style={{ fontSize: "0.85rem" }}>Saved searches:</strong>
          {items.length ? (
            items.map((s) => (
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
                    await runAction("touch_saved_search", { id: s.id });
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
                    const res = await runAction("delete_saved_search", {
                      id: s.id,
                    });
                    if (res?.success) {
                      setItems((prev) => prev.filter((x) => x.id !== s.id));
                    }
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
              setMessage({ error: "Enter a name of at least 2 characters." });
              return;
            }
            const res = await runAction("save_search", {
              name: name.trim(),
              target,
              filters: currentFilters,
            });
            setMessage(res);
            if (res.success && res.id) {
              const now = new Date().toISOString();
              setItems((prev) => [
                {
                  id: res.id!,
                  user_id: "",
                  name: name.trim(),
                  target,
                  filters: currentFilters,
                  last_checked_at: now,
                  created_at: now,
                  updated_at: now,
                },
                ...prev,
              ]);
              setName("");
              setShowInput(false);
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
      {message.error && <p className="feedback error">{message.error}</p>}
      {message.success && <p className="feedback success">{message.success}</p>}
    </div>
  );
}
