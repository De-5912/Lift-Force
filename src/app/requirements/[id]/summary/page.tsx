import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getCommercialOffers,
  getCommittedDeployments,
  getSubmissions,
  getVisibleJob,
  requireUser,
} from "@/lib/data";
import { date, label, money } from "@/lib/domain";
import { computeRoleFulfillment, isUrgencyActive } from "@/lib/matching";
import { Badge } from "@/components/ui";
import { PrintSummaryControls } from "@/components/print-button";

export default async function RequirementSummaryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();
  const job = await getVisibleJob(id);
  if (!job) notFound();

  const isOwnerOrAdmin = user.id === job.owner_id || user.role === "ADMIN";
  const [deployments, submissions, offers] = await Promise.all([
    getCommittedDeployments(job.id),
    getSubmissions(job.id),
    getCommercialOffers(job.id),
  ]);
  const breakdown = computeRoleFulfillment(job, deployments, submissions);
  const agreedOffers = offers.filter((o) => o.status === "ACCEPTED");
  const generatedAt = new Date().toISOString();

  const plainLines = [
    `LIFTWORK OPERATIONAL SUMMARY`,
    `Reference: ${job.id}`,
    `Generated: ${generatedAt}`,
    `Requirement: ${job.title}`,
    `Company: ${job.profiles.name}`,
    `Status: ${label(job.status)}${isUrgencyActive(job) ? " (URGENT MOBILIZATION)" : ""}`,
    `Location: ${job.city}, ${job.state} (${job.site_name || "Site TBA"})`,
    `Schedule: ${job.start_date} to ${job.end_date} | Deadline: ${job.deadline} | Duration: ${job.duration}`,
    `Compensation: ${money(job.min_rate)} - ${money(job.max_rate)} (${label(job.rate_basis)})`,
    `Payment terms: ${job.payment_terms}`,
    ``,
    `MANPOWER ROLE FULFILLMENT`,
    ...breakdown.map(
      (r) =>
        `- ${r.roleName}: Required ${r.required} | Selected ${r.selectedUnconfirmed} | Confirmed ${r.confirmed} | Completed ${r.completed} | Outstanding ${r.outstanding}`,
    ),
    ``,
    ...(agreedOffers.length
      ? [
          `AGREED COMMERCIAL TERMS`,
          ...agreedOffers.map(
            (o) =>
              `- ${o.counterparty.name} (Rev ${o.revision}): ${money(o.rate)} / ${label(o.rate_basis)}, Mobilization ${o.mobilization_date}, Duration ${o.engagement_duration}, Payment: ${o.payment_terms}`,
          ),
          ``,
        ]
      : []),
    `NOTICE: Operational summary generated from Liftwork marketplace records. Not a legal contract, tax invoice, or payment confirmation.`,
  ].join("\n");

  return (
    <div className="container section print-sheet">
      <div className="submission-top no-print" style={{ marginBottom: 20 }}>
        <Link className="text-button" href={`/requirements/${job.id}`}>
          ← Back to requirement
        </Link>
        <PrintSummaryControls
          filename={`liftwork-requirement-${job.id.slice(0, 8)}.txt`}
          summaryText={plainLines}
        />
      </div>

      <article className="panel">
        <div className="submission-top">
          <div>
            <p className="eyebrow">LIFTWORK PROJECT SUMMARY</p>
            <h1>{job.title}</h1>
            <p>
              Organization: <strong>{job.profiles.name}</strong> · Ref:{" "}
              <code>{job.id.slice(0, 8).toUpperCase()}</code> · Generated{" "}
              {date(generatedAt)}
            </p>
          </div>
          <div className="badges" style={{ margin: 0 }}>
            <Badge tone="green">{label(job.status)}</Badge>
            {isUrgencyActive(job) && <Badge tone="orange">Urgent</Badge>}
          </div>
        </div>

        <dl className="definition-grid" style={{ marginTop: 18 }}>
          <div>
            <dt>Location & site</dt>
            <dd>
              {job.city}, {job.state}
              {job.site_name ? ` — ${job.site_name}` : ""}
            </dd>
          </div>
          <div>
            <dt>Project schedule</dt>
            <dd>
              {date(job.start_date)} – {date(job.end_date)} ({job.duration})
            </dd>
          </div>
          <div>
            <dt>Application deadline</dt>
            <dd>{date(job.deadline)}</dd>
          </div>
          <div>
            <dt>Compensation range</dt>
            <dd>
              {money(job.min_rate)} – {money(job.max_rate)} /{" "}
              {label(job.rate_basis).toLowerCase()}
            </dd>
          </div>
          <div>
            <dt>Shift & hours</dt>
            <dd>
              {job.shift} ({job.hours} hrs/shift)
            </dd>
          </div>
          <div>
            <dt>Payment terms</dt>
            <dd>{job.payment_terms}</dd>
          </div>
        </dl>

        <h2>Role-level manpower fulfillment</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Role</th>
                <th>Required</th>
                <th>Selected</th>
                <th>Confirmed</th>
                <th>Completed</th>
                <th>Outstanding</th>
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
                  <td>{r.outstanding}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {isOwnerOrAdmin && deployments.length > 0 && (
          <>
            <h2 style={{ marginTop: 22 }}>Deployments & mobilization</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Participant</th>
                    <th>Status</th>
                    <th>Allocated roles</th>
                    <th>Recorded</th>
                  </tr>
                </thead>
                <tbody>
                  {deployments.map((d) => (
                    <tr key={d.id}>
                      <td>{d.profiles?.name ?? d.applicant_id}</td>
                      <td>
                        <Badge>{label(d.status)}</Badge>
                      </td>
                      <td>
                        {d.deployment_items
                          .map(
                            (i) =>
                              `${i.quantity} × ${i.job_roles?.worker_roles?.name ?? "Role"}`,
                          )
                          .join(", ")}
                      </td>
                      <td>{date(d.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {agreedOffers.length > 0 && (
          <>
            <h2 style={{ marginTop: 22 }}>Agreed commercial terms</h2>
            {agreedOffers.map((o) => (
              <div
                key={o.id}
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 6,
                  padding: 14,
                  marginBottom: 12,
                }}
              >
                <strong>
                  {o.counterparty.name} · Revision {o.revision} (Accepted{" "}
                  {o.decided_at ? date(o.decided_at) : ""})
                </strong>
                <p style={{ margin: "6px 0" }}>
                  Rate: {money(o.rate)} / {label(o.rate_basis)} · Mobilization:{" "}
                  {date(o.mobilization_date)} · Duration:{" "}
                  {o.engagement_duration}
                </p>
                <p style={{ margin: 0 }}>
                  Facilities: Stay {label(o.accommodation)}, Transport{" "}
                  {label(o.transportation)}, Food {label(o.food)}
                  {o.overtime_terms ? ` · Overtime: ${o.overtime_terms}` : ""}
                </p>
                <p style={{ margin: "4px 0 0" }}>
                  Payment terms: {o.payment_terms}
                  {o.additional_conditions
                    ? ` · Conditions: ${o.additional_conditions}`
                    : ""}
                </p>
              </div>
            ))}
          </>
        )}

        <p className="notice" style={{ marginTop: 22, marginBottom: 0 }}>
          <small>
            <strong>Operational record only:</strong> This summary reflects
            Liftwork marketplace records as of {date(generatedAt)}. It is not a
            legally binding contract, tax invoice, or payment confirmation.
          </small>
        </p>
      </article>
    </div>
  );
}
