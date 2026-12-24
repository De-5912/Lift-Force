"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, Send, Trash2, BookmarkPlus } from "lucide-react";
import { type ActionResult } from "@/app/actions";
import { useCommandRetry } from "@/lib/use-command-retry";
import {
  date,
  label,
  money,
  type Job,
  type PreferredContact,
} from "@/lib/domain";
import type { CommittedDeployment } from "@/lib/matching";
import { Badge, Empty, Field, Verified } from "./ui";
import { Feedback } from "./action-form";
import { Avatar } from "./avatar";

export function PreferredNetworkClient({
  contacts,
  openJobs,
  recentDeployments,
}: {
  contacts: PreferredContact[];
  openJobs: Job[];
  recentDeployments: CommittedDeployment[];
}) {
  const router = useRouter();
  const { busy, submit } = useCommandRetry();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("ALL");
  const [category, setCategory] = useState("ALL");
  const [labelFilter, setLabelFilter] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [invitingContactId, setInvitingContactId] = useState<string | null>(
    null,
  );
  const [feedback, setFeedback] = useState<Record<string, ActionResult>>({});

  const categories = [...new Set(contacts.map((c) => c.category))].sort();
  const allLabels = [
    ...new Set(contacts.flatMap((c) => c.labels)),
  ].sort();

  const savedIds = new Set(contacts.map((c) => c.contact_id));

  // Recently engaged manpower (unique participants from deployments)
  const engagedMap = new Map<
    string,
    {
      applicantId: string;
      name: string;
      kind: string;
      deployments: CommittedDeployment[];
    }
  >();
  for (const dep of recentDeployments) {
    if (!dep.profiles) continue;
    const existing = engagedMap.get(dep.applicant_id);
    if (existing) existing.deployments.push(dep);
    else
      engagedMap.set(dep.applicant_id, {
        applicantId: dep.applicant_id,
        name: dep.profiles.name,
        kind: dep.profiles.kind ?? "WORKER",
        deployments: [dep],
      });
  }
  const recentlyEngaged = [...engagedMap.values()];

  const filtered = contacts.filter((c) => {
    const p = c.contact;
    const hay =
      `${p.name} ${p.city} ${p.state} ${p.primary_role} ${c.category} ${c.labels.join(" ")} ${c.private_notes}`.toLowerCase();
    return (
      (!q || hay.includes(q.toLowerCase())) &&
      (kind === "ALL" || p.kind === kind) &&
      (category === "ALL" || c.category === category) &&
      (!labelFilter || c.labels.includes(labelFilter))
    );
  });

  const workerJobs = openJobs.filter(
    (j) =>
      j.status === "OPEN" &&
      j.individuals &&
      j.job_roles.some((r) => r.filled < r.quantity),
  );

  return (
    <>
      <div className="search-bar">
        <div className="search-wrap">
          <Search size={18} />
          <input
            className="search-input"
            aria-label="Search preferred manpower"
            placeholder="Search saved workers, vendors, labels, city or private notes…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>

      <div className="form-grid" style={{ marginBottom: 20 }}>
        <Field label="Participant type">
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="ALL">Workers & vendors</option>
            <option value="WORKER">Individual workers</option>
            <option value="VENDOR">Manpower vendors</option>
          </select>
        </Field>
        <Field label="Network category">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="ALL">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Label">
          <select
            value={labelFilter}
            onChange={(e) => setLabelFilter(e.target.value)}
          >
            <option value="">All labels</option>
            {allLabels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {!filtered.length ? (
        <Empty
          title={
            contacts.length
              ? "No saved contacts match these filters"
              : "Your preferred manpower network is empty"
          }
          body="Save trusted technicians and manpower vendors from their profiles or past engagements to organize private notes and invite them rapidly."
          href="/workers"
          action="Discover workers"
        />
      ) : (
        filtered.map((item) => {
          const p = item.contact;
          const pastDeps = engagedMap.get(item.contact_id)?.deployments ?? [];
          const isEditing = editingId === item.id;
          const isInviting = invitingContactId === item.contact_id;
          return (
            <article className="submission-card" key={item.id}>
              <div className="submission-top">
                <div className="company-row" style={{ marginBottom: 0 }}>
                  <Avatar profile={p} />
                  <div>
                    <div className="badges" style={{ margin: "0 0 6px" }}>
                      <Badge>
                        {p.kind === "VENDOR"
                          ? "Manpower vendor"
                          : "Individual worker"}
                      </Badge>
                      <Badge tone="green">{item.category}</Badge>
                      {item.labels.map((lbl) => (
                        <Badge key={lbl} tone="neutral">
                          {lbl}
                        </Badge>
                      ))}
                    </div>
                    <h2>
                      <Link href={`/profiles/${p.id}`}>{p.name}</Link>
                    </h2>
                    <p style={{ marginBottom: 4 }}>
                      {p.primary_role} · {p.city}, {p.state} · {p.experience}{" "}
                      yrs · {money(p.expected_rate)} / day
                    </p>
                    {p.verified && <Verified />}
                  </div>
                </div>
                <Badge tone="green">
                  {p.availability || "Ask availability"}
                </Badge>
              </div>

              {item.private_notes && (
                <div className="notice" style={{ marginTop: 12 }}>
                  <strong>Private note:</strong> {item.private_notes}
                </div>
              )}

              {pastDeps.length > 0 && (
                <p style={{ marginTop: 10 }}>
                  <small>
                    <strong>Previous engagements ({pastDeps.length}):</strong>{" "}
                    {pastDeps
                      .slice(0, 3)
                      .map((d) => `${d.jobs.title} (${label(d.status)})`)
                      .join(" · ")}
                  </small>
                </p>
              )}

              <div className="actions" style={{ marginTop: 12 }}>
                <Link className="button secondary small" href={`/profiles/${p.id}`}>
                  View profile
                </Link>
                {p.kind === "WORKER" ? (
                  <button
                    type="button"
                    className="button small"
                    onClick={() =>
                      setInvitingContactId(isInviting ? null : item.contact_id)
                    }
                  >
                    <Send size={14} /> Invite to requirement
                  </button>
                ) : (
                  <Link
                    className="button small"
                    href={`/manpower?keyword=${encodeURIComponent(p.name)}`}
                  >
                    View vendor listings
                  </Link>
                )}
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => setEditingId(isEditing ? null : item.id)}
                >
                  {isEditing ? "Close editor" : "Edit notes & labels"}
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={async () => {
                    const res = await submit("remove_preferred_contact", {
                      contact_id: item.contact_id,
                    });
                    if (!res) return;
                    setFeedback((f) => ({ ...f, [item.id]: res }));
                    if (res.success) router.refresh();
                  }}
                >
                  <Trash2 size={14} /> Remove
                </button>
              </div>

              {isEditing && (
                <form
                  style={{
                    marginTop: 14,
                    paddingTop: 14,
                    borderTop: "1px solid var(--line)",
                  }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    const res = await submit("save_preferred_contact", {
                      contact_id: item.contact_id,
                      category: String(fd.get("category") ?? "General"),
                      labels: String(fd.get("labels") ?? "")
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .slice(0, 10),
                      private_notes: String(fd.get("private_notes") ?? ""),
                    });
                    if (!res) return;
                    setFeedback((f) => ({ ...f, [item.id]: res }));
                    if (res.success) {
                      setEditingId(null);
                      router.refresh();
                    }
                  }}
                >
                  <div className="form-grid">
                    <Field label="Category">
                      <input
                        name="category"
                        defaultValue={item.category}
                        required
                      />
                    </Field>
                    <Field label="Labels (comma-separated)">
                      <input
                        name="labels"
                        defaultValue={item.labels.join(", ")}
                      />
                    </Field>
                  </div>
                  <Field label="Private notes (visible only to your company)">
                    <textarea
                      name="private_notes"
                      rows={3}
                      defaultValue={item.private_notes}
                    />
                  </Field>
                  <button className="button small" disabled={busy}>
                    Save changes
                  </button>
                </form>
              )}

              {isInviting && p.kind === "WORKER" && (
                <QuickWorkerInviteForm
                  workerId={item.contact_id}
                  workerJobs={workerJobs}
                  onDone={(res) => {
                    setFeedback((f) => ({ ...f, [item.id]: res }));
                    if (res.success) {
                      setInvitingContactId(null);
                      router.refresh();
                    }
                  }}
                />
              )}

              <Feedback result={feedback[item.id] ?? {}} />
            </article>
          );
        })
      )}

      <section className="panel" style={{ marginTop: 28 }}>
        <h2>Recently engaged manpower</h2>
        <p>
          Workers and vendors from your selected, confirmed or completed
          deployments.
        </p>
        {!recentlyEngaged.length ? (
          <p>
            <small>
              Completed and active deployments will automatically appear here for
              quick re-engagement.
            </small>
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Latest engagement</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {recentlyEngaged.map((entry) => {
                  const latest = entry.deployments[0];
                  return (
                    <tr key={entry.applicantId}>
                      <td>
                        <Link href={`/profiles/${entry.applicantId}`}>
                          <strong>{entry.name}</strong>
                        </Link>
                      </td>
                      <td>{label(entry.kind)}</td>
                      <td>
                        <Link href={`/requirements/${latest.job_id}`}>
                          {latest.jobs.title}
                        </Link>{" "}
                        · <Badge>{label(latest.status)}</Badge>
                      </td>
                      <td>
                        {savedIds.has(entry.applicantId) ? (
                          <Badge tone="green">In network</Badge>
                        ) : (
                          <button
                            type="button"
                            className="button secondary small"
                            disabled={busy}
                            onClick={async () => {
                              const res = await submit(
                                "save_preferred_contact",
                                {
                                  contact_id: entry.applicantId,
                                  category: "Previously Engaged",
                                  labels: ["Past Deployment"],
                                  private_notes: "",
                                },
                              );
                              if (res?.success) router.refresh();
                            }}
                          >
                            <BookmarkPlus size={14} /> Save to network
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function QuickWorkerInviteForm({
  workerId,
  workerJobs,
  onDone,
}: {
  workerId: string;
  workerJobs: Job[];
  onDone: (res: ActionResult) => void;
}) {
  const { busy, submit } = useCommandRetry();
  const [jobId, setJobId] = useState(workerJobs[0]?.id ?? "");
  const job = workerJobs.find((j) => j.id === jobId);
  const roles = job?.job_roles.filter((r) => r.filled < r.quantity) ?? [];
  const [roleId, setRoleId] = useState(roles[0]?.id ?? "");
  const [message, setMessage] = useState("");

  if (!workerJobs.length) {
    return (
      <p style={{ marginTop: 12 }}>
        <small>
          No open requirements accepting individual workers with unfilled slots.{" "}
          <Link href="/dashboard/requirements/new">Post a requirement →</Link>
        </small>
      </p>
    );
  }

  return (
    <form
      style={{
        marginTop: 14,
        paddingTop: 14,
        borderTop: "1px solid var(--line)",
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        const res = await submit("invite_worker", {
          worker_id: workerId,
          requirement_id: jobId,
          job_role_id: roleId || roles[0]?.id,
          message,
        });
        if (res) onDone(res);
      }}
    >
      <div className="form-grid">
        <Field label="Requirement">
          <select
            value={jobId}
            onChange={(e) => {
              setJobId(e.target.value);
              const next = workerJobs.find((j) => j.id === e.target.value);
              setRoleId(
                next?.job_roles.find((r) => r.filled < r.quantity)?.id ?? "",
              );
            }}
          >
            {workerJobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title} ({date(j.start_date)})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Role">
          <select
            value={roleId || roles[0]?.id || ""}
            onChange={(e) => setRoleId(e.target.value)}
          >
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.worker_roles.name} ({r.quantity - r.filled} open)
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Invitation message (optional)">
        <input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Optional note about site, shift or urgency"
        />
      </Field>
      <button className="button small" disabled={busy}>
        {busy ? "Sending…" : "Send direct invitation"}
      </button>
    </form>
  );
}
