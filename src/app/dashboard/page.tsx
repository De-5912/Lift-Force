import Link from "next/link";
import {
  requireUser,
  getMarketplaceJobs,
  getOwnedJobs,
  getManpowerListings,
  getSubmissions,
  getVendorInvitations,
  getWorkerInvitations,
  getCommercialOffers,
  getPreferredContacts,
  getAvailabilityBlocks,
  getCommittedDeployments,
  getUserPreferences,
  getProfiles,
} from "@/lib/data";
import { db } from "@/lib/supabase/server";
import { PageTitle, Stat, Empty, Badge } from "@/components/ui";
import { date, label, money, totalManpower } from "@/lib/domain";
import {
  computePeakAllocatedCapacity,
  isUrgencyActive,
  matchProfileToJob,
} from "@/lib/matching";
import {
  OnboardingCard,
  type OnboardingStep,
} from "@/components/onboarding-card";

export default async function Dashboard() {
  const user = await requireUser();
  const [
    jobs,
    submissions,
    client,
    manpowerListings,
    vendorInvitations,
    workerInvitations,
    offers,
    preferredContacts,
    availabilityBlocks,
    deployments,
    prefs,
    allProfiles,
  ] = await Promise.all([
    user.role === "COMPANY" ? getOwnedJobs() : getMarketplaceJobs(),
    getSubmissions(),
    db(),
    user.role === "VENDOR"
      ? getManpowerListings({ owned: true })
      : Promise.resolve([]),
    ["COMPANY", "VENDOR"].includes(user.role)
      ? getVendorInvitations()
      : Promise.resolve([]),
    ["COMPANY", "WORKER"].includes(user.role)
      ? getWorkerInvitations()
      : Promise.resolve([]),
    user.role !== "ADMIN" ? getCommercialOffers() : Promise.resolve([]),
    user.role === "COMPANY" ? getPreferredContacts() : Promise.resolve([]),
    user.role !== "ADMIN"
      ? getAvailabilityBlocks(
          user.role === "COMPANY" ? undefined : user.id,
        )
      : Promise.resolve([]),
    getCommittedDeployments(),
    getUserPreferences(),
    user.role === "WORKER" || user.role === "VENDOR"
      ? getProfiles(user.role)
      : Promise.resolve([]),
  ]);

  const [{ data: profile, error }, unreadRes, adminAlerts] = await Promise.all([
    client
      .from("profiles")
      .select(
        "id,name,bio,city,state,primary_role,availability,brands,languages,team_size,experience,expected_rate,travel,verified,completed_count,rating",
      )
      .eq("id", user.id)
      .single(),
    client.rpc("unread_conversation_counts"),
    user.role === "ADMIN"
      ? Promise.all([
          client
            .from("verification_requests")
            .select("id")
            .eq("status", "PENDING"),
          client.from("reports").select("id").eq("status", "OPEN"),
          client.from("accounts").select("id").eq("suspended", true),
          client
            .from("moderation_history")
            .select("id,operation,decision,created_at")
            .order("created_at", { ascending: false })
            .limit(5),
        ])
      : Promise.resolve(null),
  ]);
  if (error) throw new Error(error.message);

  const unreadMessages = (
    (unreadRes.data as Array<{ unread: number }> | null) ?? []
  ).reduce((sum, r) => sum + Number(r.unread ?? 0), 0);

  const completion = Math.round(
    ([
      profile.name,
      profile.bio,
      profile.city,
      profile.primary_role,
      profile.availability,
      profile.brands,
      profile.languages,
    ].filter(Boolean).length /
      7) *
      100,
  );

  const today = new Date().toISOString().slice(0, 10);
  const in7Days = new Date(Date.now() + 7 * 86400000)
    .toISOString()
    .slice(0, 10);
  const in30Days = new Date(Date.now() + 30 * 86400000)
    .toISOString()
    .slice(0, 10);

  const requested = jobs.reduce(
    (n, j) => n + j.job_roles.reduce((a, r) => a + r.quantity, 0),
    0,
  );
  const filled = jobs.reduce(
    (n, j) => n + j.job_roles.reduce((a, r) => a + r.filled, 0),
    0,
  );

  // Actionable operational counts
  const pendingApplications = submissions.filter(
    (s) =>
      s.kind === "application" &&
      ["APPLIED", "UNDER_REVIEW", "SHORTLISTED", "INTERVIEW_REQUESTED"].includes(
        s.status,
      ),
  );
  const pendingProposals = submissions.filter(
    (s) =>
      s.kind === "proposal" &&
      ["SUBMITTED", "UNDER_REVIEW", "SHORTLISTED", "NEGOTIATION"].includes(
        s.status,
      ),
  );
  const offersNeedingDecision = offers.filter(
    (o) => o.status === "OPEN" && o.proposed_by !== user.id,
  );
  const pendingVendorInvs = vendorInvitations.filter((i) =>
    ["PENDING", "VIEWED"].includes(i.status),
  );
  const pendingWorkerInvs = workerInvitations.filter(
    (i) => i.status === "PENDING" && (!i.expires_at || i.expires_at >= today),
  );
  const unfilledJobs = jobs.filter(
    (j) =>
      ["OPEN", "IN_PROGRESS"].includes(j.status) &&
      j.job_roles.some((r) => r.filled < r.quantity),
  );
  const urgentJobs = unfilledJobs.filter((j) => isUrgencyActive(j, today));
  const expiringJobs = jobs.filter(
    (j) => j.status === "OPEN" && j.deadline >= today && j.deadline <= in7Days,
  );
  const upcomingDeployments = deployments.filter(
    (d) =>
      (d.status === "SELECTED" || d.status === "CONFIRMED") &&
      d.jobs.end_date >= today,
  );
  const activeConfirmed = deployments.filter((d) => d.status === "CONFIRMED");

  // Preferred network members currently marked available
  const preferredAvailableCount = preferredContacts.filter((c) => {
    const hasBlocked = availabilityBlocks.some(
      (b) =>
        b.user_id === c.contact_id &&
        b.status === "UNAVAILABLE" &&
        b.start_date <= today &&
        b.end_date >= today,
    );
    return !hasBlocked;
  }).length;

  // Vendor 30-day peak allocated vs declared team
  const vendorAllocated30d =
    user.role === "VENDOR"
      ? computePeakAllocatedCapacity(user.id, deployments, today, in30Days)
      : 0;
  const vendorDeclaredTeam = profile.team_size ?? 0;

  // Worker matched opportunities (top 4 deterministic matches)
  const fullSelfProfile = allProfiles.find((p) => p.id === user.id);
  const recommendedJobs =
    user.role === "WORKER" && fullSelfProfile
      ? jobs
          .map((j) => ({
            job: j,
            match: matchProfileToJob(
              fullSelfProfile,
              j,
              availabilityBlocks,
              today,
            ),
          }))
          .filter((x) => x.match.score >= 25)
          .sort((a, b) => b.match.score - a.match.score)
          .slice(0, 4)
      : [];

  // Role-specific onboarding steps
  const onboardingSteps: OnboardingStep[] =
    user.role === "COMPANY"
      ? [
          {
            label: "Complete company profile & location",
            done: Boolean(profile.bio && profile.city),
            href: "/dashboard/profile",
            cta: "Update profile",
          },
          {
            label: "Publish your first manpower requirement",
            done: jobs.length > 0,
            href: "/dashboard/requirements/new",
            cta: "Post requirement",
          },
          {
            label: "Save a trusted worker or vendor to your network",
            done: preferredContacts.length > 0,
            href: "/workers",
            cta: "Browse workers",
          },
        ]
      : user.role === "VENDOR"
        ? [
            {
              label: "Set profile details & declared team size",
              done: Boolean(profile.bio && (profile.team_size ?? 0) > 0),
              href: "/dashboard/profile",
              cta: "Complete profile",
            },
            {
              label: "Publish an Available Manpower listing",
              done: manpowerListings.length > 0,
              href: "/dashboard/manpower/new",
              cta: "List manpower",
            },
            {
              label: "Add your crew availability schedule",
              done: availabilityBlocks.length > 0,
              href: "/dashboard/availability",
              cta: "Set schedule",
            },
          ]
        : [
            {
              label: "Complete your skills, brands & rate",
              done: completion >= 70,
              href: "/dashboard/profile",
              cta: "Complete profile",
            },
            {
              label: "Set your availability calendar",
              done: availabilityBlocks.length > 0,
              href: "/dashboard/availability",
              cta: "Set availability",
            },
            {
              label: "Apply to an open elevator requirement",
              done: submissions.length > 0,
              href: "/requirements",
              cta: "Find work",
            },
          ];

  return (
    <>
      <PageTitle
        eyebrow={`${label(user.role)} action centre`}
        title={`Welcome, ${profile.name.split(" ")[0]}`}
        description={
          user.role === "COMPANY"
            ? "Track unfilled roles, pending applicants, negotiations, invitations and upcoming mobilizations."
            : user.role === "VENDOR"
              ? "Manage crew capacity, company invitations, commercial offers and project commitments."
              : user.role === "ADMIN"
                ? "Monitor verification queues, open safety reports, suspensions and moderation logs."
                : "Respond to direct invitations, commercial offers and matching elevator project work."
        }
      >
        <Link
          className="button"
          href={
            user.role === "COMPANY"
              ? "/dashboard/requirements/new"
              : user.role === "VENDOR"
                ? "/dashboard/manpower/new"
                : user.role === "ADMIN"
                  ? "/dashboard/admin"
                  : "/requirements"
          }
        >
          {user.role === "COMPANY"
            ? "+ Post requirement"
            : user.role === "VENDOR"
              ? "+ List manpower"
              : user.role === "ADMIN"
                ? "Open administration"
                : "Browse opportunities ↗"}
        </Link>
      </PageTitle>

      {user.role !== "ADMIN" && !prefs.onboarding_dismissed && (
        <OnboardingCard
          role={user.role}
          completion={completion}
          steps={onboardingSteps}
        />
      )}

      {/* Action Queue Panel — prioritized tasks needing immediate attention */}
      {user.role !== "ADMIN" && (
        <section className="panel" style={{ marginBottom: 22 }}>
          <div className="section-heading" style={{ marginBottom: 14 }}>
            <div>
              <h2>Actions needing your attention</h2>
              <p>Direct shortcuts to pending commercial decisions.</p>
            </div>
            {unreadMessages > 0 && (
              <Link className="button secondary small" href="/dashboard/messages">
                {unreadMessages} unread message{unreadMessages === 1 ? "" : "s"}
              </Link>
            )}
          </div>
          <div className="action-queue-grid">
            {offersNeedingDecision.length > 0 && (
              <Link className="action-tile urgent" href="/dashboard/offers">
                <strong>{offersNeedingDecision.length}</strong>
                <span>Commercial offer(s) awaiting your decision</span>
                <small>Review terms, accept or counteroffer →</small>
              </Link>
            )}
            {user.role === "COMPANY" && pendingApplications.length > 0 && (
              <Link className="action-tile" href="/dashboard/applications">
                <strong>{pendingApplications.length}</strong>
                <span>Pending worker applications</span>
                <small>Review, negotiate or select →</small>
              </Link>
            )}
            {user.role === "COMPANY" && pendingProposals.length > 0 && (
              <Link className="action-tile" href="/dashboard/applications">
                <strong>{pendingProposals.length}</strong>
                <span>Pending vendor proposals</span>
                <small>Compare manpower & rates →</small>
              </Link>
            )}
            {user.role === "COMPANY" && urgentJobs.length > 0 && (
              <Link className="action-tile urgent" href="/dashboard/requirements">
                <strong>{urgentJobs.length}</strong>
                <span>Urgent unfilled requirement(s)</span>
                <small>Check mobilization deadlines →</small>
              </Link>
            )}
            {user.role === "COMPANY" && expiringJobs.length > 0 && (
              <Link className="action-tile" href="/dashboard/requirements">
                <strong>{expiringJobs.length}</strong>
                <span>Requirement(s) expiring within 7 days</span>
                <small>Review or extend deadlines →</small>
              </Link>
            )}
            {user.role === "WORKER" && pendingWorkerInvs.length > 0 && (
              <Link className="action-tile urgent" href="/dashboard/invitations">
                <strong>{pendingWorkerInvs.length}</strong>
                <span>Direct company invitation(s)</span>
                <small>Inspect role details and apply →</small>
              </Link>
            )}
            {user.role === "VENDOR" && pendingVendorInvs.length > 0 && (
              <Link className="action-tile urgent" href="/dashboard/invitations">
                <strong>{pendingVendorInvs.length}</strong>
                <span>Pending company invitation(s)</span>
                <small>Review requirement & submit proposal →</small>
              </Link>
            )}
            {upcomingDeployments.length > 0 && (
              <Link className="action-tile" href="/dashboard/deployments">
                <strong>{upcomingDeployments.length}</strong>
                <span>Upcoming / active deployment(s)</span>
                <small>Confirm mobilization & track completion →</small>
              </Link>
            )}
            {unreadMessages > 0 && (
              <Link className="action-tile" href="/dashboard/messages">
                <strong>{unreadMessages}</strong>
                <span>Unread conversation messages</span>
                <small>Open messages →</small>
              </Link>
            )}
            {offersNeedingDecision.length === 0 &&
              upcomingDeployments.length === 0 &&
              unreadMessages === 0 &&
              (user.role === "COMPANY"
                ? pendingApplications.length === 0 &&
                  pendingProposals.length === 0
                : user.role === "WORKER"
                  ? pendingWorkerInvs.length === 0
                  : pendingVendorInvs.length === 0) && (
                <div className="action-tile">
                  <strong>All caught up</strong>
                  <span>No urgent commercial decisions pending right now.</span>
                  <Link
                    href={
                      user.role === "COMPANY"
                        ? "/dashboard/network"
                        : user.role === "VENDOR"
                          ? "/requirements"
                          : "/requirements"
                    }
                  >
                    <small>
                      {user.role === "COMPANY"
                        ? "Open preferred manpower network →"
                        : "Discover open requirements →"}
                    </small>
                  </Link>
                </div>
              )}
          </div>
        </section>
      )}

      {/* Admin Action Centre */}
      {user.role === "ADMIN" && adminAlerts && (
        <section className="panel" style={{ marginBottom: 22 }}>
          <h2>Platform operational alerts</h2>
          <div className="stats" style={{ marginTop: 14 }}>
            <Stat
              label="Pending verifications"
              value={adminAlerts[0].data?.length ?? 0}
            />
            <Stat
              label="Unresolved reports"
              value={adminAlerts[1].data?.length ?? 0}
            />
            <Stat
              label="Suspended accounts"
              value={adminAlerts[2].data?.length ?? 0}
            />
            <Stat
              label="Recent moderation logs"
              value={adminAlerts[3].data?.length ?? 0}
            />
          </div>
          <div className="actions">
            <Link className="button" href="/dashboard/admin">
              Go to moderation & verification queue →
            </Link>
          </div>
        </section>
      )}

      {/* Key Operational Metrics */}
      {user.role !== "ADMIN" && (
        <div className="stats">
          <Stat
            label={
              user.role === "COMPANY"
                ? "Unfilled requirements"
                : user.role === "VENDOR"
                  ? "Active manpower listings"
                  : "Open requirements"
            }
            value={
              user.role === "COMPANY"
                ? unfilledJobs.length
                : user.role === "VENDOR"
                  ? manpowerListings.filter((i) => i.status === "ACTIVE").length
                  : jobs.length
            }
          />
          <Stat
            label={
              user.role === "COMPANY"
                ? "Manpower filled"
                : user.role === "VENDOR"
                  ? "30-day capacity (allocated / team)"
                  : "Active submissions"
            }
            value={
              user.role === "COMPANY"
                ? `${filled} / ${requested}`
                : user.role === "VENDOR"
                  ? `${vendorAllocated30d} / ${vendorDeclaredTeam || "—"}`
                  : submissions.filter(
                      (s) =>
                        !["REJECTED", "WITHDRAWN", "COMPLETED"].includes(
                          s.status,
                        ),
                    ).length
            }
            detail={
              user.role === "COMPANY"
                ? `${requested ? Math.round((filled / requested) * 100) : 0}% fill rate`
                : user.role === "VENDOR"
                  ? `${manpowerListings
                      .filter((i) => i.status === "ACTIVE")
                      .reduce((t, i) => t + totalManpower(i), 0)} listed headcount`
                  : `Profile ${completion}% complete`
            }
          />
          <Stat
            label={
              user.role === "COMPANY"
                ? "Unanswered invitations"
                : "Pending invitations"
            }
            value={pendingVendorInvs.length + pendingWorkerInvs.length}
          />
          <Stat
            label={
              user.role === "COMPANY"
                ? "Preferred network ready"
                : "Confirmed deployments"
            }
            value={
              user.role === "COMPANY"
                ? `${preferredAvailableCount} / ${preferredContacts.length}`
                : activeConfirmed.length
            }
            detail={
              user.role === "COMPANY"
                ? `${activeConfirmed.length} active deployments`
                : `${deployments.filter((d) => d.status === "COMPLETED").length} completed`
            }
          />
        </div>
      )}

      {/* Worker Smart Matched Opportunities */}
      {user.role === "WORKER" && recommendedJobs.length > 0 && (
        <section className="panel" style={{ marginBottom: 22 }}>
          <div className="section-heading">
            <div>
              <h2>Recommended opportunities for your profile</h2>
              <p>
                Deterministic match based on your role, experience, skills,
                location and availability.
              </p>
            </div>
            <Link href="/requirements">Explore all →</Link>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Requirement</th>
                  <th>Location & start</th>
                  <th>Match explanation</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {recommendedJobs.map(({ job, match }) => (
                  <tr key={job.id}>
                    <td>
                      <Link href={`/requirements/${job.id}`}>
                        <strong>{job.title}</strong>
                      </Link>
                      {isUrgencyActive(job, today) && (
                        <div>
                          <Badge tone="orange">Urgent</Badge>
                        </div>
                      )}
                    </td>
                    <td>
                      {job.city} · {date(job.start_date)}
                      <small style={{ display: "block" }}>
                        {money(job.min_rate)}–{money(job.max_rate)} /{" "}
                        {label(job.rate_basis).toLowerCase()}
                      </small>
                    </td>
                    <td>
                      <Badge tone={match.eligible ? "green" : "neutral"}>
                        {match.score}% match
                      </Badge>
                      <small style={{ display: "block", marginTop: 4 }}>
                        {match.reasons.slice(0, 2).join(" · ")}
                      </small>
                    </td>
                    <td>
                      <Link
                        className="button secondary small"
                        href={`/requirements/${job.id}`}
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Primary Workspace Summary Table */}
      <section className="panel">
        <div className="section-heading">
          <h2>
            {user.role === "COMPANY"
              ? "Active requirements & fulfillment"
              : "Recent applications & proposals"}
          </h2>
          <Link
            href={
              user.role === "COMPANY"
                ? "/dashboard/requirements"
                : "/dashboard/applications"
            }
          >
            View all →
          </Link>
        </div>
        {user.role === "COMPANY" ? (
          jobs.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Requirement</th>
                    <th>Schedule</th>
                    <th>Status</th>
                    <th>Fulfilment</th>
                    <th>Quick actions</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.slice(0, 6).map((j) => {
                    const reqQty = j.job_roles.reduce(
                      (n, r) => n + r.quantity,
                      0,
                    );
                    const fillQty = j.job_roles.reduce(
                      (n, r) => n + r.filled,
                      0,
                    );
                    return (
                      <tr key={j.id}>
                        <td>
                          <Link href={`/requirements/${j.id}`}>
                            <strong>{j.title}</strong>
                          </Link>
                          <small style={{ display: "block" }}>{j.city}</small>
                        </td>
                        <td>
                          {date(j.start_date)}
                          {isUrgencyActive(j, today) && (
                            <div>
                              <Badge tone="orange">Urgent</Badge>
                            </div>
                          )}
                        </td>
                        <td>
                          <Badge>{label(j.status)}</Badge>
                        </td>
                        <td>
                          {fillQty} / {reqQty}
                        </td>
                        <td>
                          <Link
                            className="text-button"
                            href={`/dashboard/applications?job=${j.id}`}
                          >
                            Applicants
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="Your first project starts here"
              body="Post the manpower roles, schedule and facilities for your project, or start from a reusable template."
              href="/dashboard/requirements/new"
              action="Post a requirement"
            />
          )
        ) : submissions.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Requirement</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Rate</th>
                </tr>
              </thead>
              <tbody>
                {submissions.slice(0, 6).map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/requirements/${s.job_id}`}>
                        <strong>{s.jobs.title}</strong>
                      </Link>
                    </td>
                    <td>{label(s.kind)}</td>
                    <td>
                      <Badge>{label(s.status)}</Badge>
                    </td>
                    <td>
                      {money(s.rate)} / {label(s.rate_basis).toLowerCase()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No submissions yet"
            body="Find a project that matches your skills and availability."
            href="/requirements"
            action="Find work"
          />
        )}
      </section>
    </>
  );
}
