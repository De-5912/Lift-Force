"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Handshake, RefreshCw, X } from "lucide-react";
import { type ActionResult } from "@/app/actions";
import { useCommandRetry } from "@/lib/use-command-retry";
import {
  date,
  label,
  money,
  rateBases,
  type AccountRole,
  type CommercialOffer,
  type Submission,
} from "@/lib/domain";
import { Badge, Empty, Field } from "./ui";
import { Feedback } from "./action-form";

type OfferThread = {
  key: string;
  kind: "application" | "proposal";
  submissionId: string;
  jobId: string;
  jobTitle: string;
  companyName: string;
  counterpartyName: string;
  revisions: CommercialOffer[];
  activeOffer?: CommercialOffer;
  acceptedOffer?: CommercialOffer;
};

export function OffersClient({
  userId,
  userRole,
  offers,
  submissions,
  initialSubmissionId,
}: {
  userId: string;
  userRole: AccountRole;
  offers: CommercialOffer[];
  submissions: Submission[];
  initialSubmissionId?: string;
}) {
  const router = useRouter();
  const { busy, submit } = useCommandRetry();
  const [result, setResult] = useState<ActionResult>({});
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [counterTarget, setCounterTarget] = useState<CommercialOffer | null>(
    null,
  );

  // Eligible pre-selection submissions for starting a brand-new offer thread
  const activeSubs = submissions.filter(
    (s) =>
      ![
        "SELECTED",
        "ACCEPTED",
        "DEPLOYMENT_CONFIRMED",
        "REJECTED",
        "WITHDRAWN",
        "COMPLETED",
      ].includes(s.status),
  );
  const [selectedSubKey, setSelectedSubKey] = useState(() => {
    if (initialSubmissionId) {
      const found = activeSubs.find((s) => s.id === initialSubmissionId);
      if (found) return `${found.kind}:${found.id}`;
    }
    return activeSubs[0] ? `${activeSubs[0].kind}:${activeSubs[0].id}` : "";
  });

  // Group offers by submission
  const threadMap = new Map<string, OfferThread>();
  for (const o of offers) {
    const key = o.application_id
      ? `application:${o.application_id}`
      : `proposal:${o.proposal_id}`;
    const existing = threadMap.get(key);
    if (existing) {
      existing.revisions.push(o);
    } else {
      threadMap.set(key, {
        key,
        kind: o.application_id ? "application" : "proposal",
        submissionId: (o.application_id ?? o.proposal_id)!,
        jobId: o.job_id,
        jobTitle: o.jobs.title,
        companyName: o.company.name,
        counterpartyName: o.counterparty.name,
        revisions: [o],
      });
    }
  }
  const threads = [...threadMap.values()].map((t) => {
    const sorted = [...t.revisions].sort((a, b) => b.revision - a.revision);
    return {
      ...t,
      revisions: sorted,
      activeOffer: sorted.find((r) => r.status === "OPEN"),
      acceptedOffer: sorted.find((r) => r.status === "ACCEPTED"),
    };
  });

  const selectedSub = activeSubs.find(
    (s) => `${s.kind}:${s.id}` === selectedSubKey,
  );
  const selectedSubHasOpenOrAccepted =
    selectedSub &&
    offers.some(
      (o) =>
        (o.application_id === selectedSub.id ||
          o.proposal_id === selectedSub.id) &&
        (o.status === "OPEN" || o.status === "ACCEPTED"),
    );

  const comparedOffers = offers.filter((o) => compareIds.includes(o.id));

  const submitOfferForm = async (
    e: React.FormEvent<HTMLFormElement>,
    target:
      | { mode: "new"; sub: Submission }
      | { mode: "counter"; offer: CommercialOffer },
  ) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    let rolesPayload: { job_role_id: string; quantity: number }[] | undefined;

    if (target.mode === "new" && target.sub.kind === "proposal") {
      rolesPayload = (target.sub.proposal_items ?? []).map((item) => ({
        job_role_id: item.job_role_id,
        quantity: Number(fd.get(`role_${item.job_role_id}`) ?? item.quantity),
      }));
    } else if (target.mode === "counter" && target.offer.proposal_id) {
      rolesPayload = (target.offer.roles_snapshot ?? []).map((item) => ({
        job_role_id: item.job_role_id,
        quantity: Number(fd.get(`role_${item.job_role_id}`) ?? item.quantity),
      }));
    }

    const res = await submit("submit_offer", {
      application_id:
        target.mode === "new"
          ? target.sub.kind === "application"
            ? target.sub.id
            : undefined
          : target.offer.application_id ?? undefined,
      proposal_id:
        target.mode === "new"
          ? target.sub.kind === "proposal"
            ? target.sub.id
            : undefined
          : target.offer.proposal_id ?? undefined,
      roles: rolesPayload,
      rate: Number(fd.get("rate") ?? 0),
      rate_basis: String(fd.get("rate_basis") ?? "DAY"),
      mobilization_date: String(fd.get("mobilization_date") ?? ""),
      engagement_duration: String(fd.get("engagement_duration") ?? ""),
      overtime_terms: String(fd.get("overtime_terms") ?? ""),
      accommodation: String(fd.get("accommodation") ?? "NEGOTIABLE"),
      transportation: String(fd.get("transportation") ?? "NEGOTIABLE"),
      food: String(fd.get("food") ?? "NEGOTIABLE"),
      other_facilities: String(fd.get("other_facilities") ?? ""),
      payment_terms: String(fd.get("payment_terms") ?? ""),
      additional_conditions: String(fd.get("additional_conditions") ?? ""),
    });
    if (!res) return;
    setResult(res);
    if (res.success) {
      setCounterTarget(null);
      router.refresh();
    }
  };

  return (
    <>
      <div className="notice" style={{ marginBottom: 20 }}>
        Structured offers record commercial terms and revision history cleanly
        before manpower selection. Accepted terms are locked and carried into
        selection and deployment records. Liftwork does not process payments,
        escrow or legally binding contracts.
      </div>

      {/* Side-by-side Offer Comparison Table */}
      {comparedOffers.length > 0 && (
        <section className="panel" style={{ marginBottom: 22 }}>
          <div className="submission-top">
            <h2>Compare {comparedOffers.length} commercial offer(s)</h2>
            <button
              type="button"
              className="text-button"
              onClick={() => setCompareIds([])}
            >
              Clear comparison
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Requirement & party</th>
                  <th>Revision & status</th>
                  <th>Rate</th>
                  <th>Mobilization & duration</th>
                  <th>Roles / qty</th>
                  <th>Facilities</th>
                  <th>Payment & overtime</th>
                </tr>
              </thead>
              <tbody>
                {comparedOffers.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <strong>{o.jobs.title}</strong>
                      <small style={{ display: "block" }}>
                        {o.counterparty.name}
                      </small>
                    </td>
                    <td>
                      Rev {o.revision} · <Badge>{label(o.status)}</Badge>
                    </td>
                    <td>
                      {money(o.rate)} / {label(o.rate_basis).toLowerCase()}
                    </td>
                    <td>
                      {date(o.mobilization_date)} · {o.engagement_duration}
                    </td>
                    <td>
                      {o.roles_snapshot.length
                        ? o.roles_snapshot
                            .map((r) => `${r.quantity} × ${r.role_name}`)
                            .join(", ")
                        : "—"}
                    </td>
                    <td>
                      Stay: {label(o.accommodation)}, Travel:{" "}
                      {label(o.transportation)}, Food: {label(o.food)}
                    </td>
                    <td>
                      {o.payment_terms}
                      {o.overtime_terms ? ` · OT: ${o.overtime_terms}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* New Structured Offer Form */}
      {activeSubs.length > 0 && (
        <section className="panel" style={{ marginBottom: 24 }}>
          <h2>Submit a structured commercial offer</h2>
          <Field label="Select active application or proposal">
            <select
              value={selectedSubKey}
              onChange={(e) => setSelectedSubKey(e.target.value)}
            >
              {activeSubs.map((s) => (
                <option key={`${s.kind}:${s.id}`} value={`${s.kind}:${s.id}`}>
                  {s.jobs.title} — {s.profiles.name} ({label(s.kind)} ·{" "}
                  {label(s.status)})
                </option>
              ))}
            </select>
          </Field>

          {selectedSub && selectedSubHasOpenOrAccepted ? (
            <p className="notice" style={{ marginTop: 12 }}>
              An open or accepted commercial offer already exists for this
              submission. Review or counter it in the active threads below.
            </p>
          ) : (
            selectedSub && (
              <form
                style={{ marginTop: 14 }}
                onSubmit={(e) =>
                  submitOfferForm(e, { mode: "new", sub: selectedSub })
                }
              >
                {selectedSub.kind === "proposal" &&
                  selectedSub.proposal_items &&
                  selectedSub.proposal_items.length > 0 && (
                    <div className="form-grid" style={{ marginBottom: 12 }}>
                      {selectedSub.proposal_items.map((item) => (
                        <Field
                          key={item.job_role_id}
                          label={`Quantity: ${item.job_roles.worker_roles.name}`}
                        >
                          <input
                            name={`role_${item.job_role_id}`}
                            type="number"
                            min="1"
                            max="1000"
                            defaultValue={item.quantity}
                            required
                          />
                        </Field>
                      ))}
                    </div>
                  )}
                <OfferTermFields
                  defaults={{
                    rate: selectedSub.rate,
                    rate_basis: selectedSub.rate_basis,
                    mobilization_date: selectedSub.start_date,
                    engagement_duration: "30 days",
                    payment_terms: "Weekly / Net 15 after site sign-off",
                  }}
                />
                <button className="button" disabled={busy}>
                  <Handshake size={16} />{" "}
                  {busy ? "Sending offer…" : "Send structured offer"}
                </button>
              </form>
            )
          )}
        </section>
      )}

      <Feedback result={result} />

      {/* Active & Historical Negotiation Threads */}
      {!threads.length ? (
        <Empty
          title="No structured commercial offers yet"
          body="Start a structured offer from any active application or manpower proposal to formalize rates, mobilization dates, facilities and payment terms."
          href="/dashboard/applications"
          action="Open applications & proposals"
        />
      ) : (
        threads.map((thread) => {
          const current = thread.acceptedOffer ?? thread.activeOffer ?? thread.revisions[0];
          const isRecipient =
            thread.activeOffer && thread.activeOffer.proposed_by !== userId;
          const isProposer =
            thread.activeOffer && thread.activeOffer.proposed_by === userId;

          return (
            <article className="submission-card" key={thread.key}>
              <div className="submission-top">
                <div>
                  <div className="badges" style={{ margin: "0 0 6px" }}>
                    <Badge>{label(thread.kind)}</Badge>
                    <Badge
                      tone={
                        thread.acceptedOffer
                          ? "green"
                          : thread.activeOffer
                            ? "orange"
                            : "neutral"
                      }
                    >
                      {thread.acceptedOffer
                        ? `Agreed & locked (Rev ${thread.acceptedOffer.revision})`
                        : thread.activeOffer
                          ? `Active Rev ${thread.activeOffer.revision} · ${
                              isRecipient
                                ? "Awaiting your decision"
                                : "Awaiting counterparty"
                            }`
                          : label(current.status)}
                    </Badge>
                  </div>
                  <h2>
                    <Link href={`/requirements/${thread.jobId}`}>
                      {thread.jobTitle}
                    </Link>
                  </h2>
                  <p>
                    Company: <strong>{thread.companyName}</strong> · Counterparty:{" "}
                    <strong>{thread.counterpartyName}</strong>
                  </p>
                </div>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={compareIds.includes(current.id)}
                    onChange={(e) =>
                      setCompareIds((prev) =>
                        e.target.checked
                          ? [...prev, current.id]
                          : prev.filter((id) => id !== current.id),
                      )
                    }
                  />
                  Compare
                </label>
              </div>

              {/* Current / Final Terms Summary */}
              <dl className="definition-grid" style={{ marginTop: 12 }}>
                <div>
                  <dt>Rate</dt>
                  <dd>
                    <strong>{money(current.rate)}</strong> /{" "}
                    {label(current.rate_basis).toLowerCase()}
                  </dd>
                </div>
                <div>
                  <dt>Mobilization date</dt>
                  <dd>{date(current.mobilization_date)}</dd>
                </div>
                <div>
                  <dt>Duration</dt>
                  <dd>{current.engagement_duration}</dd>
                </div>
                <div>
                  <dt>Manpower</dt>
                  <dd>
                    {current.roles_snapshot.length
                      ? current.roles_snapshot
                          .map((r) => `${r.quantity} × ${r.role_name}`)
                          .join(", ")
                      : "Standard submission"}
                  </dd>
                </div>
                <div>
                  <dt>Facilities</dt>
                  <dd>
                    Stay {label(current.accommodation)} · Transport{" "}
                    {label(current.transportation)} · Food {label(current.food)}
                    {current.other_facilities
                      ? ` · ${current.other_facilities}`
                      : ""}
                  </dd>
                </div>
                <div>
                  <dt>Payment & overtime</dt>
                  <dd>
                    {current.payment_terms}
                    {current.overtime_terms
                      ? ` · OT: ${current.overtime_terms}`
                      : ""}
                  </dd>
                </div>
              </dl>
              {current.additional_conditions && (
                <p>
                  <small>
                    <strong>Additional conditions:</strong>{" "}
                    {current.additional_conditions}
                  </small>
                </p>
              )}

              <div className="actions" style={{ marginTop: 12 }}>
                {isRecipient && thread.activeOffer && (
                  <>
                    <button
                      type="button"
                      className="button small"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          !confirm(
                            "Accept and lock these commercial terms? Accepted terms cannot be modified later.",
                          )
                        )
                          return;
                        const res = await submit("respond_offer", {
                          id: thread.activeOffer!.id,
                          decision: "ACCEPTED",
                        });
                        if (res) {
                          setResult(res);
                          if (res.success) router.refresh();
                        }
                      }}
                    >
                      <Check size={15} /> Accept terms
                    </button>
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={() =>
                        setCounterTarget(
                          counterTarget?.id === thread.activeOffer!.id
                            ? null
                            : thread.activeOffer!,
                        )
                      }
                    >
                      <RefreshCw size={14} /> Counteroffer
                    </button>
                    <button
                      type="button"
                      className="button secondary small"
                      disabled={busy}
                      onClick={async () => {
                        if (!confirm("Decline this commercial offer?")) return;
                        const res = await submit("respond_offer", {
                          id: thread.activeOffer!.id,
                          decision: "REJECTED",
                        });
                        if (res) {
                          setResult(res);
                          if (res.success) router.refresh();
                        }
                      }}
                    >
                      <X size={14} /> Reject
                    </button>
                  </>
                )}
                {isProposer && thread.activeOffer && (
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={busy}
                    onClick={async () => {
                      if (!confirm("Withdraw this active offer revision?"))
                        return;
                      const res = await submit("respond_offer", {
                        id: thread.activeOffer!.id,
                        decision: "WITHDRAWN",
                      });
                      if (res) {
                        setResult(res);
                        if (res.success) router.refresh();
                      }
                    }}
                  >
                    Withdraw offer
                  </button>
                )}
                {thread.acceptedOffer && userRole === "COMPANY" && (
                  <Link
                    className="button small"
                    href={`/dashboard/applications?job=${thread.jobId}`}
                  >
                    Proceed to selection & allocation →
                  </Link>
                )}
                <Link
                  className="button secondary small"
                  href={`/requirements/${thread.jobId}/summary`}
                >
                  Printable summary
                </Link>
              </div>

              {/* Counteroffer Composer */}
              {counterTarget &&
                thread.activeOffer &&
                counterTarget.id === thread.activeOffer.id && (
                  <form
                    style={{
                      marginTop: 16,
                      paddingTop: 14,
                      borderTop: "1px solid var(--line)",
                    }}
                    onSubmit={(e) =>
                      submitOfferForm(e, {
                        mode: "counter",
                        offer: counterTarget,
                      })
                    }
                  >
                    <h3>Send counteroffer (Revision {counterTarget.revision + 1})</h3>
                    {counterTarget.proposal_id &&
                      counterTarget.roles_snapshot.length > 0 && (
                        <div className="form-grid" style={{ marginBottom: 12 }}>
                          {counterTarget.roles_snapshot.map((r) => (
                            <Field
                              key={r.job_role_id}
                              label={`Quantity: ${r.role_name}`}
                            >
                              <input
                                name={`role_${r.job_role_id}`}
                                type="number"
                                min="1"
                                max="1000"
                                defaultValue={r.quantity}
                                required
                              />
                            </Field>
                          ))}
                        </div>
                      )}
                    <OfferTermFields defaults={counterTarget} />
                    <button className="button small" disabled={busy}>
                      {busy
                        ? "Submitting counteroffer…"
                        : `Send counteroffer (Rev ${counterTarget.revision + 1})`}
                    </button>
                  </form>
                )}

              {/* Revision History */}
              {thread.revisions.length > 1 && (
                <details style={{ marginTop: 14 }}>
                  <summary>
                    Revision history ({thread.revisions.length} revisions)
                  </summary>
                  <div className="table-wrap" style={{ marginTop: 10 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Rev</th>
                          <th>Proposed by</th>
                          <th>Rate</th>
                          <th>Mobilization</th>
                          <th>Status</th>
                          <th>Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {thread.revisions.map((rev) => (
                          <tr key={rev.id}>
                            <td>Rev {rev.revision}</td>
                            <td>{rev.proposer.name}</td>
                            <td>
                              {money(rev.rate)} /{" "}
                              {label(rev.rate_basis).toLowerCase()}
                            </td>
                            <td>{date(rev.mobilization_date)}</td>
                            <td>
                              <Badge>{label(rev.status)}</Badge>
                            </td>
                            <td>{date(rev.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </article>
          );
        })
      )}
    </>
  );
}

function OfferTermFields({
  defaults,
}: {
  defaults: Partial<CommercialOffer>;
}) {
  return (
    <>
      <div className="form-grid">
        <Field label="Compensation rate (INR)">
          <input
            name="rate"
            type="number"
            min="0"
            defaultValue={defaults.rate ?? 0}
            required
          />
        </Field>
        <Field label="Rate unit">
          <select name="rate_basis" defaultValue={defaults.rate_basis ?? "DAY"}>
            {rateBases.map((r) => (
              <option key={r} value={r}>
                {label(r)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Mobilization date">
          <input
            name="mobilization_date"
            type="date"
            defaultValue={defaults.mobilization_date ?? ""}
            required
          />
        </Field>
        <Field label="Engagement duration">
          <input
            name="engagement_duration"
            defaultValue={defaults.engagement_duration ?? "30 days"}
            required
          />
        </Field>
        <Field label="Accommodation">
          <select
            name="accommodation"
            defaultValue={defaults.accommodation ?? "NEGOTIABLE"}
          >
            <option value="YES">Provided</option>
            <option value="NO">Not provided</option>
            <option value="NEGOTIABLE">Negotiable</option>
          </select>
        </Field>
        <Field label="Transportation">
          <select
            name="transportation"
            defaultValue={defaults.transportation ?? "NEGOTIABLE"}
          >
            <option value="YES">Provided</option>
            <option value="NO">Not provided</option>
            <option value="NEGOTIABLE">Negotiable</option>
          </select>
        </Field>
        <Field label="Food">
          <select name="food" defaultValue={defaults.food ?? "NEGOTIABLE"}>
            <option value="YES">Provided</option>
            <option value="NO">Not provided</option>
            <option value="NEGOTIABLE">Negotiable</option>
          </select>
        </Field>
        <Field label="Overtime conditions">
          <input
            name="overtime_terms"
            defaultValue={defaults.overtime_terms ?? ""}
            placeholder="e.g. 1.5x hourly after 8 hours"
          />
        </Field>
      </div>
      <div className="form-grid">
        <Field label="Other facilities (PPE, tools, uniform)">
          <input
            name="other_facilities"
            defaultValue={defaults.other_facilities ?? ""}
            placeholder="e.g. Full PPE and shaft tools on site"
          />
        </Field>
        <Field label="Payment terms">
          <input
            name="payment_terms"
            defaultValue={defaults.payment_terms ?? ""}
            required
            placeholder="e.g. Weekly bank transfer / Net 15"
          />
        </Field>
      </div>
      <Field label="Additional commercial conditions (optional)">
        <textarea
          name="additional_conditions"
          rows={2}
          defaultValue={defaults.additional_conditions ?? ""}
          placeholder="Shift expectations, safety induction, site access notes…"
        />
      </Field>
    </>
  );
}
