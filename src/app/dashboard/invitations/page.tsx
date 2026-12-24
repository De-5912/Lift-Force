import Link from "next/link";
import {
  getVendorInvitations,
  getWorkerInvitations,
  requireUser,
} from "@/lib/data";
import { date, label } from "@/lib/domain";
import { CommandButton } from "@/components/action-form";
import { Badge, Empty, PageTitle } from "@/components/ui";

export default async function InvitationsPage() {
  const user = await requireUser();
  const [vendorInvitations, workerInvitations] = await Promise.all([
    ["COMPANY", "VENDOR"].includes(user.role)
      ? getVendorInvitations()
      : Promise.resolve([]),
    ["COMPANY", "WORKER"].includes(user.role)
      ? getWorkerInvitations()
      : Promise.resolve([]),
  ]);

  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <PageTitle
        title={
          user.role === "COMPANY"
            ? "Manpower invitations"
            : "Requirement invitations"
        }
        description={
          user.role === "COMPANY"
            ? "Track direct worker invitations and manpower vendor invitations across your open requirements."
            : user.role === "WORKER"
              ? "Review direct role invitations from companies and continue through the normal application workflow."
              : "Review company requirements and continue through the normal proposal workflow."
        }
      >
        {user.role === "COMPANY" && (
          <>
            <Link className="button secondary" href="/workers">
              Invite workers
            </Link>
            <Link className="button secondary" href="/manpower">
              Invite vendors
            </Link>
          </>
        )}
      </PageTitle>

      {["COMPANY", "WORKER"].includes(user.role) && (
        <section style={{ marginBottom: 32 }}>
          <h2>
            {user.role === "WORKER"
              ? "Direct invitations to you"
              : "Direct worker invitations"}
          </h2>
          {!workerInvitations.length ? (
            <Empty
              title={
                user.role === "WORKER"
                  ? "No direct invitations yet"
                  : "No workers invited directly yet"
              }
              body={
                user.role === "WORKER"
                  ? "Keep your profile and availability calendar up to date so companies can invite you directly to matching roles."
                  : "Visit any worker profile or your Preferred Manpower Network to invite technicians directly to specific roles."
              }
              href={user.role === "WORKER" ? "/dashboard/availability" : "/workers"}
              action={
                user.role === "WORKER" ? "Manage availability" : "Browse workers"
              }
            />
          ) : (
            workerInvitations.map((inv) => {
              const expired =
                inv.status === "PENDING" &&
                Boolean(inv.expires_at && inv.expires_at < today);
              const displayStatus = expired ? "EXPIRED" : inv.status;
              return (
                <article className="submission-card" key={inv.id}>
                  <div className="submission-top">
                    <div>
                      <div className="badges" style={{ margin: "0 0 6px" }}>
                        <Badge>Direct worker invitation</Badge>
                        <Badge tone="green">
                          {inv.job_roles.worker_roles.name}
                        </Badge>
                      </div>
                      <h3>{inv.jobs.title}</h3>
                      <p>
                        {user.role === "WORKER"
                          ? inv.company.name
                          : inv.worker.name}{" "}
                        · {inv.jobs.city} · Starts {date(inv.jobs.start_date)}
                      </p>
                    </div>
                    <Badge
                      tone={
                        ["PENDING", "ACCEPTED"].includes(displayStatus)
                          ? "green"
                          : "neutral"
                      }
                    >
                      {label(displayStatus)}
                    </Badge>
                  </div>
                  {inv.message && <p>{inv.message}</p>}
                  <p>
                    <small>
                      Sent {date(inv.created_at)}
                      {inv.expires_at
                        ? ` · Deadline ${date(inv.expires_at)}`
                        : ""}
                    </small>
                  </p>
                  <div className="actions">
                    <Link
                      className="button secondary small"
                      href={`/requirements/${inv.requirement_id}`}
                    >
                      View requirement
                    </Link>
                    <Link
                      className="button secondary small"
                      href={`/dashboard/messages?job=${inv.requirement_id}&applicant=${inv.worker_id}`}
                    >
                      Message
                    </Link>
                    {user.role === "WORKER" &&
                      displayStatus === "PENDING" && (
                        <>
                          <Link
                            className="button small"
                            href={`/requirements/${inv.requirement_id}/apply?role=${inv.job_role_id}`}
                          >
                            Apply for role
                          </Link>
                          <CommandButton
                            op="worker_invitation_status"
                            values={{ id: inv.id, status: "ACCEPTED" }}
                            label="Accept invite"
                          />
                          <CommandButton
                            op="worker_invitation_status"
                            values={{ id: inv.id, status: "DECLINED" }}
                            label="Decline"
                            confirm="Decline this direct invitation?"
                          />
                        </>
                      )}
                    {user.role === "WORKER" &&
                      displayStatus === "ACCEPTED" && (
                        <Link
                          className="button small"
                          href={`/requirements/${inv.requirement_id}/apply?role=${inv.job_role_id}`}
                        >
                          Submit application
                        </Link>
                      )}
                    {user.role === "COMPANY" &&
                      displayStatus === "PENDING" && (
                        <CommandButton
                          op="worker_invitation_status"
                          values={{ id: inv.id, status: "WITHDRAWN" }}
                          label="Withdraw invitation"
                          confirm="Withdraw this pending worker invitation?"
                        />
                      )}
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}

      {["COMPANY", "VENDOR"].includes(user.role) && (
        <section>
          <h2>
            {user.role === "VENDOR"
              ? "Company invitations from your manpower listings"
              : "Vendor manpower invitations"}
          </h2>
          {!vendorInvitations.length ? (
            <Empty
              title={
                user.role === "VENDOR"
                  ? "No vendor invitations received"
                  : "No vendors invited yet"
              }
              body={
                user.role === "VENDOR"
                  ? "Companies can invite you after discovering an active manpower listing."
                  : "Browse available manpower and invite a vendor to one of your open requirements."
              }
              href={user.role === "VENDOR" ? "/dashboard/manpower" : "/manpower"}
              action={
                user.role === "VENDOR"
                  ? "Manage manpower listings"
                  : "Browse manpower"
              }
            />
          ) : (
            vendorInvitations.map((invitation) => (
              <article className="submission-card" key={invitation.id}>
                <div className="submission-top">
                  <div>
                    <h3>{invitation.jobs.title}</h3>
                    <p>
                      {user.role === "VENDOR"
                        ? invitation.company.name
                        : invitation.vendor.name}{" "}
                      · {invitation.vendor_manpower_listings.title}
                    </p>
                  </div>
                  <Badge
                    tone={
                      ["PENDING", "VIEWED"].includes(invitation.status)
                        ? "green"
                        : "neutral"
                    }
                  >
                    {label(invitation.status)}
                  </Badge>
                </div>
                <p>
                  <small>Invited {date(invitation.created_at)}</small>
                </p>
                <div className="actions">
                  <Link
                    className="button small"
                    href={`/requirements/${invitation.requirement_id}`}
                  >
                    View requirement
                  </Link>
                  <Link
                    className="button secondary small"
                    href={`/manpower/${invitation.manpower_listing_id}`}
                  >
                    View manpower listing
                  </Link>
                  <Link
                    className="button secondary small"
                    href={`/dashboard/messages?job=${invitation.requirement_id}&applicant=${invitation.vendor_id}`}
                  >
                    Message
                  </Link>
                  {user.role === "VENDOR" &&
                    ["PENDING", "VIEWED"].includes(invitation.status) && (
                      <>
                        {invitation.status === "PENDING" && (
                          <CommandButton
                            op="invitation_status"
                            values={{ id: invitation.id, status: "VIEWED" }}
                            label="Mark viewed"
                          />
                        )}
                        <Link
                          className="button small"
                          href={`/requirements/${invitation.requirement_id}/apply`}
                        >
                          Submit proposal
                        </Link>
                        <CommandButton
                          op="invitation_status"
                          values={{ id: invitation.id, status: "DECLINED" }}
                          label="Decline"
                          confirm="Decline this invitation?"
                        />
                      </>
                    )}
                  {user.role === "COMPANY" &&
                    ["PENDING", "VIEWED"].includes(invitation.status) && (
                      <CommandButton
                        op="invitation_status"
                        values={{ id: invitation.id, status: "CANCELLED" }}
                        label="Cancel invitation"
                        confirm="Cancel this invitation?"
                      />
                    )}
                </div>
              </article>
            ))
          )}
        </section>
      )}
    </>
  );
}
