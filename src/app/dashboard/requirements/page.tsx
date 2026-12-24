import Link from "next/link";
import {
  getCommittedDeployments,
  getOwnedJobs,
  getSubmissions,
  getVendorInvitations,
  getWorkerInvitations,
  requireUser,
} from "@/lib/data";
import { PageTitle, Badge, Empty } from "@/components/ui";
import { date, label } from "@/lib/domain";
import { computeRoleFulfillment, isUrgencyActive } from "@/lib/matching";
import { CommandButton } from "@/components/action-form";

export default async function MyJobs() {
  await requireUser("COMPANY");
  const [jobs, deployments, submissions, vendorInvs, workerInvs] =
    await Promise.all([
      getOwnedJobs(),
      getCommittedDeployments(),
      getSubmissions(),
      getVendorInvitations(),
      getWorkerInvitations(),
    ]);
  const today = new Date().toISOString().slice(0, 10);
  const in7Days = new Date(Date.now() + 7 * 86400000)
    .toISOString()
    .slice(0, 10);

  return (
    <>
      <PageTitle
        eyebrow="Manpower fulfillment dashboard"
        title="My requirements"
        description="Track role-level allocations, pending submissions, invitations, urgent mobilization and reusable templates."
      >
        <Link className="button secondary" href="/dashboard/templates">
          Templates
        </Link>
        <Link className="button" href="/dashboard/requirements/new">
          + Post requirement
        </Link>
      </PageTitle>
      {jobs.length ? (
        jobs.map((j) => {
          const breakdown = computeRoleFulfillment(j, deployments, submissions);
          const totalReq = breakdown.reduce((n, r) => n + r.required, 0);
          const totalOut = breakdown.reduce((n, r) => n + r.outstanding, 0);
          const totalAlloc = totalReq - totalOut;
          const pct = totalReq ? Math.round((totalAlloc / totalReq) * 100) : 0;
          const openInvCount =
            vendorInvs.filter(
              (i) =>
                i.requirement_id === j.id &&
                ["PENDING", "VIEWED"].includes(i.status),
            ).length +
            workerInvs.filter(
              (i) => i.requirement_id === j.id && i.status === "PENDING",
            ).length;
          const urgent = isUrgencyActive(j, today);
          const partialWarning =
            totalOut > 0 &&
            ["OPEN", "IN_PROGRESS"].includes(j.status) &&
            j.start_date <= in7Days;

          return (
            <article className="submission-card" key={j.id}>
              <div className="submission-top">
                <div>
                  <div className="badges" style={{ margin: "0 0 6px" }}>
                    <Badge>{label(j.status)}</Badge>
                    {urgent && (
                      <Badge tone="orange">
                        Urgent
                        {j.mobilization_deadline
                          ? ` · mobilize by ${date(j.mobilization_deadline)}`
                          : ""}
                      </Badge>
                    )}
                    {partialWarning && (
                      <Badge tone="orange">
                        Partial fulfillment warning ({totalOut} unfilled)
                      </Badge>
                    )}
                    {openInvCount > 0 && (
                      <Badge tone="green">
                        {openInvCount} open invitation
                        {openInvCount === 1 ? "" : "s"}
                      </Badge>
                    )}
                  </div>
                  <h2>
                    <Link href={`/requirements/${j.id}`}>{j.title}</Link>
                  </h2>
                  <p>
                    {j.city} · {j.duration} · Starts {date(j.start_date)} ·
                    Overall {pct}% allocated ({totalAlloc}/{totalReq})
                  </p>
                </div>
              </div>

              <div className="progress" style={{ marginBottom: 12 }}>
                <span style={{ width: `${pct}%` }} />
              </div>

              <ul aria-label="Manpower fulfilment" style={{ marginBottom: 12 }}>
                {j.job_roles.map((role) => (
                  <li key={role.id}>
                    {role.worker_roles.name} · {role.filled} of {role.quantity}{" "}
                    allocated · {role.quantity - role.filled} remaining
                  </li>
                ))}
              </ul>

              <div className="table-wrap" style={{ marginBottom: 14 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Role</th>
                      <th>Required</th>
                      <th>Selected (unconfirmed)</th>
                      <th>Confirmed</th>
                      <th>Completed</th>
                      <th>Outstanding</th>
                      <th>Pending responses</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdown.map((r) => (
                      <tr key={r.jobRoleId}>
                        <td>
                          <strong>{r.roleName}</strong>
                        </td>
                        <td>{r.required}</td>
                        <td>{r.selectedUnconfirmed}</td>
                        <td>{r.confirmed}</td>
                        <td>{r.completed}</td>
                        <td>
                          <strong>{r.outstanding}</strong>
                        </td>
                        <td>
                          {r.pendingApplications} app / {r.pendingProposals}{" "}
                          prop
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {j.moderated_at && (
                <p className="notice">A moderator has closed this requirement.</p>
              )}
              <div className="actions">
                {!j.moderated_at &&
                  ["DRAFT", "OPEN", "PAUSED", "CLOSED", "EXPIRED"].includes(
                    j.status,
                  ) && (
                    <Link
                      className="button secondary small"
                      href={`/dashboard/requirements/${j.id}/edit`}
                    >
                      Edit requirement
                    </Link>
                  )}
                <Link
                  className="button small"
                  href={`/dashboard/applications?job=${j.id}`}
                >
                  Review applicants
                </Link>
                <Link
                  className="button secondary small"
                  href={`/requirements/${j.id}/summary`}
                >
                  Printable summary
                </Link>
                <CommandButton
                  op="save_job_as_template"
                  values={{
                    job_id: j.id,
                    name: `${j.title.slice(0, 110)} template`,
                    category_label: j.categories.name || "Standard",
                  }}
                  label="Save as template"
                />
                <Link
                  className="button secondary small"
                  href={`/dashboard/requirements/new?duplicate=${j.id}`}
                >
                  Duplicate
                </Link>
                {["OPEN", "CLOSED", "FILLED", "IN_PROGRESS"].includes(
                  j.status,
                ) && (
                  <CommandButton
                    op="job_status"
                    values={{ id: j.id, status: "COMPLETED" }}
                    label="Complete requirement"
                    confirm="Close this requirement as completed? All deployments must already be complete; remaining unfilled roles will stop accepting applications."
                  />
                )}
                {!j.moderated_at &&
                  ["DRAFT", "PAUSED", "CLOSED", "EXPIRED"].includes(
                    j.status,
                  ) && (
                    <CommandButton
                      op="job_status"
                      values={{ id: j.id, status: "OPEN" }}
                      label="Publish"
                    />
                  )}
                {j.status === "OPEN" && (
                  <>
                    <CommandButton
                      op="job_status"
                      values={{ id: j.id, status: "PAUSED" }}
                      label="Pause"
                    />
                    <CommandButton
                      op="job_status"
                      values={{ id: j.id, status: "CLOSED" }}
                      label="Close applications"
                    />
                  </>
                )}
                {["DRAFT", "OPEN", "PAUSED", "CLOSED", "EXPIRED"].includes(
                  j.status,
                ) && (
                  <CommandButton
                    op="job_status"
                    values={{ id: j.id, status: "CANCELLED" }}
                    label="Cancel requirement"
                    confirm="Cancel this requirement and notify applicants?"
                  />
                )}
              </div>
            </article>
          );
        })
      ) : (
        <Empty
          title="No requirements yet"
          body="Describe your next elevator project and the manpower you need."
          href="/dashboard/requirements/new"
          action="Post requirement"
        />
      )}
    </>
  );
}
