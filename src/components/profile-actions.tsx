"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BookmarkCheck, BookmarkPlus, Send } from "lucide-react";
import { command, type ActionResult } from "@/app/actions";
import { useCommandRetry } from "@/lib/use-command-retry";
import {
  date,
  type Job,
  type PreferredContact,
  type Profile,
} from "@/lib/domain";
import { Feedback } from "./action-form";
import { Field } from "./ui";

export function ViewTracker({
  entityType,
  entityId,
}: {
  entityType: "worker" | "vendor" | "requirement" | "manpower";
  entityId: string;
}) {
  useEffect(() => {
    void command("record_view", {
      entity_type: entityType,
      entity_id: entityId,
    });
  }, [entityType, entityId]);
  return null;
}

export function ProfileCompanyActions({
  profile,
  savedContact,
  openJobs,
}: {
  profile: Profile;
  savedContact?: PreferredContact;
  openJobs: Job[];
}) {
  const router = useRouter();
  const { busy, submit } = useCommandRetry();
  const [result, setResult] = useState<ActionResult>({});
  const [inviteResult, setInviteResult] = useState<ActionResult>({});

  // Preferred contact editor state
  const [category, setCategory] = useState(savedContact?.category ?? "General");
  const [labelsInput, setLabelsInput] = useState(
    savedContact?.labels.join(", ") ?? "",
  );
  const [notes, setNotes] = useState(savedContact?.private_notes ?? "");
  const [showNoteEditor, setShowNoteEditor] = useState(false);

  // Direct worker invitation state
  const workerJobs = openJobs.filter(
    (j) =>
      j.status === "OPEN" &&
      j.individuals &&
      j.job_roles.some((r) => r.filled < r.quantity),
  );
  const [selectedJobId, setSelectedJobId] = useState(workerJobs[0]?.id ?? "");
  const selectedJob = workerJobs.find((j) => j.id === selectedJobId);
  const unfilledRoles =
    selectedJob?.job_roles.filter((r) => r.filled < r.quantity) ?? [];
  const [selectedRoleId, setSelectedRoleId] = useState(
    unfilledRoles[0]?.id ?? "",
  );
  const [inviteMessage, setInviteMessage] = useState("");

  if (profile.kind !== "WORKER" && profile.kind !== "VENDOR") return null;

  const saveContact = async () => {
    const labels = labelsInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);
    const res = await submit("save_preferred_contact", {
      contact_id: profile.id,
      category: category.trim() || "General",
      labels,
      private_notes: notes,
    });
    if (!res) return;
    setResult(res);
    if (res.success) {
      setShowNoteEditor(false);
      router.refresh();
    }
  };

  const removeContact = async () => {
    const res = await submit("remove_preferred_contact", {
      contact_id: profile.id,
    });
    if (!res) return;
    setResult(res);
    if (res.success) router.refresh();
  };

  const sendWorkerInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const roleId = selectedRoleId || unfilledRoles[0]?.id;
    if (!selectedJobId || !roleId) {
      setInviteResult({ error: "Select an open requirement and role first." });
      return;
    }
    const res = await submit("invite_worker", {
      worker_id: profile.id,
      requirement_id: selectedJobId,
      job_role_id: roleId,
      message: inviteMessage,
    });
    if (!res) return;
    setInviteResult(res);
    if (res.success) {
      setInviteMessage("");
      router.refresh();
    }
  };

  return (
    <div className="panel">
      <h2>Company actions (private to your company)</h2>
      <div className="actions">
        <button
          type="button"
          className={savedContact ? "button secondary" : "button"}
          disabled={busy}
          onClick={() =>
            savedContact ? setShowNoteEditor((v) => !v) : void saveContact()
          }
        >
          {savedContact ? (
            <>
              <BookmarkCheck size={16} /> Saved in preferred network
            </>
          ) : (
            <>
              <BookmarkPlus size={16} /> Save to preferred network
            </>
          )}
        </button>
        {savedContact && (
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => void removeContact()}
          >
            Remove from network
          </button>
        )}
      </div>
      {(showNoteEditor || !savedContact) && (
        <details open={showNoteEditor} style={{ marginTop: 14 }}>
          <summary>
            {savedContact
              ? "Edit private category, labels & notes"
              : "Add optional category, labels & private notes before saving"}
          </summary>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <Field label="Network category">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {[
                  "General",
                  "Installation",
                  "Modernization",
                  "AMC & Maintenance",
                  "Commissioning",
                  "Electrical & Controls",
                  "Trusted Standby",
                ].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Custom labels (comma-separated)">
              <input
                value={labelsInput}
                onChange={(e) => setLabelsInput(e.target.value)}
                placeholder="e.g. KONE, Night shift, Mumbai"
              />
            </Field>
          </div>
          <Field label="Private internal notes (never visible to others)">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              maxLength={3000}
              placeholder="Work quality, mobilization speed, site familiarity…"
            />
          </Field>
          <button
            type="button"
            className="button small"
            disabled={busy}
            onClick={() => void saveContact()}
          >
            Save network details
          </button>
        </details>
      )}
      <Feedback result={result} />

      {profile.kind === "WORKER" && (
        <div
          style={{
            marginTop: 20,
            paddingTop: 18,
            borderTop: "1px solid var(--line)",
          }}
        >
          <h3>Invite worker directly to a requirement</h3>
          {workerJobs.length ? (
            <form onSubmit={sendWorkerInvite}>
              <div className="form-grid">
                <Field label="Open requirement">
                  <select
                    name="requirement_id"
                    value={selectedJobId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedJobId(nextId);
                      const nextJob = workerJobs.find((j) => j.id === nextId);
                      const firstRole = nextJob?.job_roles.find(
                        (r) => r.filled < r.quantity,
                      );
                      setSelectedRoleId(firstRole?.id ?? "");
                    }}
                  >
                    {workerJobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.title} ({j.city} · starts {date(j.start_date)})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Manpower role">
                  <select
                    name="job_role_id"
                    value={selectedRoleId || unfilledRoles[0]?.id || ""}
                    onChange={(e) => setSelectedRoleId(e.target.value)}
                  >
                    {unfilledRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.worker_roles.name} ({r.quantity - r.filled} open)
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Optional invitation message">
                <textarea
                  name="message"
                  rows={2}
                  maxLength={2000}
                  value={inviteMessage}
                  onChange={(e) => setInviteMessage(e.target.value)}
                  placeholder="Share shift expectations, site overview or mobilization timing…"
                />
              </Field>
              <button className="button small" disabled={busy}>
                <Send size={15} /> {busy ? "Sending…" : "Send worker invitation"}
              </button>
              <Feedback result={inviteResult} />
            </form>
          ) : (
            <p>
              Publish an open requirement accepting individual workers with
              unfilled roles to send direct invitations.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
