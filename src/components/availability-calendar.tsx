"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarPlus, Trash2, AlertTriangle } from "lucide-react";
import { type ActionResult } from "@/app/actions";
import { useCommandRetry } from "@/lib/use-command-retry";
import {
  date,
  label,
  type AccountRole,
  type AvailabilityBlock,
  type Job,
} from "@/lib/domain";
import {
  computePeakAllocatedCapacity,
  type CommittedDeployment,
} from "@/lib/matching";
import { Badge, Empty, Field } from "./ui";
import { Feedback } from "./action-form";

export function AvailabilityCalendarClient({
  userId,
  userRole,
  teamSize,
  blocks,
  deployments,
  jobs,
}: {
  userId: string;
  userRole: AccountRole;
  teamSize: number;
  blocks: AvailabilityBlock[];
  deployments: CommittedDeployment[];
  jobs: Job[];
}) {
  const router = useRouter();
  const { busy, submit } = useCommandRetry();
  const [result, setResult] = useState<ActionResult>({});

  const today = new Date().toISOString().slice(0, 10);
  const activeCommitments = deployments.filter(
    (d) =>
      (d.status === "SELECTED" || d.status === "CONFIRMED") &&
      d.jobs.end_date >= today,
  );

  // Build upcoming 4 fortnightly capacity windows for Vendors & Workers
  const windows = [0, 14, 28, 42].map((offset) => {
    const s = new Date(Date.now() + offset * 86400000)
      .toISOString()
      .slice(0, 10);
    const e = new Date(Date.now() + (offset + 13) * 86400000)
      .toISOString()
      .slice(0, 10);
    const allocated = computePeakAllocatedCapacity(userId, deployments, s, e);
    const overlappingDeclared = blocks.filter(
      (b) => b.start_date <= e && b.end_date >= s,
    );
    return { start: s, end: e, allocated, overlappingDeclared };
  });

  // For Companies: detect overlapping project mobilizations & unfilled roles starting soon
  const activeCompanyJobs = jobs.filter((j) =>
    ["OPEN", "IN_PROGRESS", "FILLED"].includes(j.status),
  );
  const companyConflicts: string[] = [];
  if (userRole === "COMPANY") {
    for (let i = 0; i < activeCompanyJobs.length; i++) {
      const a = activeCompanyJobs[i];
      const unfilled = a.job_roles.reduce(
        (n, r) => n + Math.max(0, r.quantity - r.filled),
        0,
      );
      if (unfilled > 0 && a.start_date <= windows[0].end) {
        companyConflicts.push(
          `${a.title} starts ${date(a.start_date)} with ${unfilled} unfilled role slot(s).`,
        );
      }
      for (let k = i + 1; k < activeCompanyJobs.length; k++) {
        const b = activeCompanyJobs[k];
        if (
          a.start_date === b.start_date &&
          a.city.toLowerCase() === b.city.toLowerCase()
        ) {
          companyConflicts.push(
            `Simultaneous mobilization on ${date(a.start_date)} in ${a.city}: "${a.title}" & "${b.title}".`,
          );
        }
      }
    }
  }

  return (
    <>
      {userRole !== "COMPANY" && (
        <>
          <div className="notice" style={{ marginBottom: 20 }}>
            <strong>Declared availability vs. verified commitments:</strong>{" "}
            Your availability periods below communicate open or unavailable
            dates to companies. Verified commitments come from active{" "}
            <code>SELECTED</code> and <code>CONFIRMED</code> deployments and are
            enforced automatically by database capacity checks.
            {userRole === "VENDOR" &&
              " Vendor capacity reflects aggregate declared team headcount rather than individually scheduled personnel."}
          </div>

          {/* Upcoming 8-week timeline summary */}
          <section className="panel" style={{ marginBottom: 22 }}>
            <h2>
              {userRole === "VENDOR"
                ? `Upcoming 8-week capacity outlook (Declared team size: ${teamSize || "Not set"})`
                : "Upcoming 8-week availability & commitment timeline"}
            </h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>2-week window</th>
                    <th>Declared availability</th>
                    <th>Verified commitments</th>
                    {userRole === "VENDOR" && (
                      <th>Estimated remaining aggregate headcount</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {windows.map((w) => {
                    const remaining =
                      teamSize > 0 ? Math.max(0, teamSize - w.allocated) : null;
                    return (
                      <tr key={w.start}>
                        <td>
                          <strong>
                            {date(w.start)} – {date(w.end)}
                          </strong>
                        </td>
                        <td>
                          {w.overlappingDeclared.length ? (
                            w.overlappingDeclared.map((b) => (
                              <Badge
                                key={b.id}
                                tone={
                                  b.status === "AVAILABLE"
                                    ? "green"
                                    : b.status === "PARTIAL"
                                      ? "orange"
                                      : "neutral"
                                }
                              >
                                {label(b.status)}
                                {b.available_headcount !== null
                                  ? ` (${b.available_headcount})`
                                  : ""}
                              </Badge>
                            ))
                          ) : (
                            <small>Not declared</small>
                          )}
                        </td>
                        <td>
                          {w.allocated > 0 ? (
                            <Badge tone="orange">
                              {w.allocated} committed
                            </Badge>
                          ) : (
                            <Badge tone="green">0 committed</Badge>
                          )}
                        </td>
                        {userRole === "VENDOR" && (
                          <td>
                            {remaining !== null
                              ? `${remaining} of ${teamSize} remaining`
                              : "Set team size in profile"}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Add Availability Block Form */}
          <section className="panel" style={{ marginBottom: 22 }}>
            <h2>Add declared availability period</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                const res = await submit("save_availability_block", {
                  start_date: String(fd.get("start_date") ?? ""),
                  end_date: String(fd.get("end_date") ?? ""),
                  status: String(fd.get("status") ?? "AVAILABLE"),
                  available_headcount:
                    userRole === "VENDOR"
                      ? fd.get("available_headcount") || null
                      : null,
                  title: String(fd.get("title") ?? ""),
                });
                if (!res) return;
                setResult(res);
                if (res.success) {
                  e.currentTarget.reset();
                  router.refresh();
                }
              }}
            >
              <div className="form-grid">
                <Field label="Start date">
                  <input
                    name="start_date"
                    type="date"
                    defaultValue={today}
                    required
                  />
                </Field>
                <Field label="End date">
                  <input
                    name="end_date"
                    type="date"
                    defaultValue={windows[0].end}
                    required
                  />
                </Field>
                <Field label="Availability status">
                  <select name="status" defaultValue="AVAILABLE">
                    <option value="AVAILABLE">Available for deployment</option>
                    <option value="PARTIAL">
                      Partially available / ask first
                    </option>
                    <option value="UNAVAILABLE">Unavailable / booked</option>
                  </select>
                </Field>
                {userRole === "VENDOR" && (
                  <Field label="Declared available headcount (optional)">
                    <input
                      name="available_headcount"
                      type="number"
                      min="0"
                      max="10000"
                      placeholder={
                        teamSize ? `Up to ${teamSize}` : "Headcount"
                      }
                    />
                  </Field>
                )}
              </div>
              <Field label="Short schedule note (visible on profile)">
                <input
                  name="title"
                  maxLength={180}
                  placeholder="e.g. Ready for Mumbai / Pune modernization sites"
                />
              </Field>
              <button className="button small" disabled={busy}>
                <CalendarPlus size={15} />{" "}
                {busy ? "Saving…" : "Save availability period"}
              </button>
              <Feedback result={result} />
            </form>
          </section>

          {/* Existing Declared Blocks */}
          <section className="panel" style={{ marginBottom: 22 }}>
            <h2>Your declared availability periods</h2>
            {!blocks.length ? (
              <p>
                <small>
                  No declared periods saved yet. Add available or unavailable
                  date ranges above to improve matching accuracy.
                </small>
              </p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Dates</th>
                      <th>Status</th>
                      {userRole === "VENDOR" && <th>Headcount</th>}
                      <th>Note</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {blocks.map((b) => (
                      <tr key={b.id}>
                        <td>
                          {date(b.start_date)} – {date(b.end_date)}
                        </td>
                        <td>
                          <Badge
                            tone={
                              b.status === "AVAILABLE"
                                ? "green"
                                : b.status === "PARTIAL"
                                  ? "orange"
                                  : "neutral"
                            }
                          >
                            {label(b.status)}
                          </Badge>
                        </td>
                        {userRole === "VENDOR" && (
                          <td>
                            {b.available_headcount !== null
                              ? `${b.available_headcount}`
                              : "—"}
                          </td>
                        )}
                        <td>{b.title || "—"}</td>
                        <td>
                          <button
                            type="button"
                            className="text-button"
                            disabled={busy}
                            onClick={async () => {
                              const res = await submit(
                                "delete_availability_block",
                                { id: b.id },
                              );
                              if (res) {
                                setResult(res);
                                if (res.success) router.refresh();
                              }
                            }}
                          >
                            <Trash2 size={14} /> Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* Company Schedule Warnings */}
      {userRole === "COMPANY" && companyConflicts.length > 0 && (
        <section
          className="panel"
          style={{ marginBottom: 22, borderLeft: "4px solid var(--orange)" }}
        >
          <h2 style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <AlertTriangle size={18} color="var(--orange)" /> Potential schedule
            & fulfillment alerts
          </h2>
          <ul>
            {companyConflicts.map((msg) => (
              <li key={msg}>{msg}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Company Project Schedules */}
      {userRole === "COMPANY" && (
        <section className="panel" style={{ marginBottom: 22 }}>
          <h2>Active requirement schedules & mobilization dates</h2>
          {!activeCompanyJobs.length ? (
            <Empty
              title="No active project schedules"
              body="Publish a manpower requirement to track mobilization dates and fulfillment."
              href="/dashboard/requirements/new"
              action="Post requirement"
            />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Requirement</th>
                    <th>Project window</th>
                    <th>Deadline</th>
                    <th>Fulfilment</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {activeCompanyJobs.map((j) => {
                    const req = j.job_roles.reduce((n, r) => n + r.quantity, 0);
                    const fill = j.job_roles.reduce((n, r) => n + r.filled, 0);
                    return (
                      <tr key={j.id}>
                        <td>
                          <Link href={`/requirements/${j.id}`}>
                            <strong>{j.title}</strong>
                          </Link>
                          <small style={{ display: "block" }}>{j.city}</small>
                        </td>
                        <td>
                          {date(j.start_date)} – {date(j.end_date)}
                        </td>
                        <td>
                          {date(j.deadline)}
                          {j.mobilization_deadline && (
                            <small style={{ display: "block" }}>
                              Mobilize: {date(j.mobilization_deadline)}
                            </small>
                          )}
                        </td>
                        <td>
                          {fill} / {req}
                        </td>
                        <td>
                          <Badge>{label(j.status)}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Verified Active Commitments (All 3 Roles) */}
      <section className="panel">
        <h2>
          {userRole === "COMPANY"
            ? "Upcoming & active deployments"
            : "Verified project commitments (active deployments)"}
        </h2>
        {!activeCommitments.length ? (
          <p>
            <small>No active selected or confirmed deployments right now.</small>
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Project</th>
                  {userRole === "COMPANY" && <th>Participant</th>}
                  <th>Dates</th>
                  <th>Allocated manpower</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {activeCommitments.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <Link href={`/requirements/${d.job_id}`}>
                        <strong>{d.jobs.title}</strong>
                      </Link>
                      <small style={{ display: "block" }}>{d.jobs.city}</small>
                    </td>
                    {userRole === "COMPANY" && (
                      <td>{d.profiles?.name ?? d.applicant_id}</td>
                    )}
                    <td>
                      {date(d.jobs.start_date)} – {date(d.jobs.end_date)}
                    </td>
                    <td>
                      {d.deployment_items
                        .map(
                          (i) =>
                            `${i.quantity} × ${i.job_roles?.worker_roles?.name ?? "Role"}`,
                        )
                        .join(", ")}
                    </td>
                    <td>
                      <Badge
                        tone={d.status === "CONFIRMED" ? "green" : "orange"}
                      >
                        {label(d.status)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
