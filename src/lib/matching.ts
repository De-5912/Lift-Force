import type {
  AvailabilityBlock,
  Job,
  ManpowerListing,
  Profile,
  Submission,
} from "./domain";

export type MatchExplanation = {
  eligible: boolean;
  score: number;
  mandatoryGaps: string[];
  reasons: string[];
};

export type RoleFulfillmentBreakdown = {
  jobRoleId: string;
  roleId: string;
  roleName: string;
  required: number;
  selectedUnconfirmed: number;
  confirmed: number;
  completed: number;
  outstanding: number;
  pendingApplications: number;
  pendingProposals: number;
};

export type CommittedDeployment = {
  id: string;
  job_id: string;
  applicant_id: string;
  status: "SELECTED" | "CONFIRMED" | "COMPLETED" | "CANCELLED";
  agreed_offer_id?: string | null;
  created_at: string;
  updated_at?: string;
  jobs: {
    id: string;
    title: string;
    city: string;
    start_date: string;
    end_date: string;
    owner_id: string;
    status: string;
  };
  profiles?: { id: string; name: string; kind?: string; team_size?: number };
  deployment_items: {
    job_role_id: string;
    quantity: number;
    job_roles?: { worker_roles?: { name: string } };
  }[];
};

const todayIso = () => new Date().toISOString().slice(0, 10);

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isUrgencyActive(
  job: Pick<Job, "is_urgent" | "mobilization_deadline" | "deadline" | "status">,
  today = todayIso(),
): boolean {
  if (!job.is_urgent) return false;
  if (!["OPEN", "IN_PROGRESS"].includes(job.status)) return false;
  if (job.deadline < today) return false;
  if (job.mobilization_deadline && job.mobilization_deadline < today)
    return false;
  return true;
}

const normalize = (v?: string | null) => (v ?? "").trim().toLowerCase();

/**
 * Deterministic, explainable matching between a worker/vendor profile and a requirement.
 * Distinguishes mandatory eligibility checks from optional preference signals.
 */
export function matchProfileToJob(
  profile: Profile,
  job: Job,
  availabilityBlocks: AvailabilityBlock[] = [],
  today = todayIso(),
): MatchExplanation {
  const mandatoryGaps: string[] = [];
  const reasons: string[] = [];
  let score = 0;

  // Mandatory: account type eligibility
  if (profile.kind === "WORKER" && !job.individuals) {
    mandatoryGaps.push("Requirement only accepts manpower vendors");
  } else if (profile.kind === "VENDOR" && !job.vendors) {
    mandatoryGaps.push("Requirement only accepts individual workers");
  } else {
    score += 10;
  }

  // Mandatory: role match for workers/vendors with open unfilled slots
  const unfilledRoles = job.job_roles.filter((r) => r.filled < r.quantity);
  const profileRoleNames = new Set(
    [
      normalize(profile.primary_role),
      ...(profile.supplied_roles?.map((r) => normalize(r.name)) ?? []),
    ].filter(Boolean),
  );
  const profileRoleIds = new Set(
    profile.supplied_roles?.map((r) => r.id) ?? [],
  );

  const matchedRoles = unfilledRoles.filter(
    (r) =>
      profileRoleIds.has(r.role_id) ||
      profileRoleNames.has(normalize(r.worker_roles.name)) ||
      (profile.primary_role &&
        normalize(r.worker_roles.name).includes(
          normalize(profile.primary_role),
        )),
  );
  if (matchedRoles.length > 0) {
    score += 25;
    reasons.push(
      `Matches open role: ${matchedRoles.map((r) => r.worker_roles.name).join(", ")}`,
    );
  } else if (unfilledRoles.length > 0) {
    mandatoryGaps.push("Primary/supplied roles do not directly match open roles");
  }

  // Mandatory: minimum experience check against matched (or lowest unfilled) role
  const minReqExp = (matchedRoles.length ? matchedRoles : unfilledRoles).reduce(
    (min, r) => Math.min(min, r.min_experience),
    Infinity,
  );
  if (Number.isFinite(minReqExp)) {
    if (profile.experience >= minReqExp) {
      score += 15;
      reasons.push(
        `Meets experience requirement (${profile.experience} yrs vs ${minReqExp}+ yrs)`,
      );
    } else {
      mandatoryGaps.push(
        `Below minimum experience (${profile.experience} yrs < ${minReqExp} yrs required)`,
      );
    }
  }

  // Mandatory: vendor declared team size vs minimum team size
  if (profile.kind === "VENDOR") {
    const team = profile.team_size ?? 0;
    const minTeam = job.min_team_size ?? 1;
    if (team > 0 && team >= minTeam) {
      score += 10;
      reasons.push(`Declared vendor team (${team}) covers minimum team size`);
    } else if (team > 0 && team < minTeam) {
      mandatoryGaps.push(
        `Declared team size (${team}) is below minimum (${minTeam})`,
      );
    }
  }

  // Availability overlap check (mandatory if explicitly marked UNAVAILABLE across whole range)
  const blocked = availabilityBlocks.some(
    (b) =>
      b.user_id === profile.id &&
      b.status === "UNAVAILABLE" &&
      b.start_date <= job.start_date &&
      b.end_date >= job.end_date,
  );
  const declaredAvail = availabilityBlocks.some(
    (b) =>
      b.user_id === profile.id &&
      (b.status === "AVAILABLE" || b.status === "PARTIAL") &&
      b.start_date <= job.end_date &&
      b.end_date >= job.start_date,
  );
  if (blocked) {
    mandatoryGaps.push("Marked unavailable across project dates");
  } else if (declaredAvail) {
    score += 12;
    reasons.push("Declared available during project schedule");
  }

  // Optional preferences: location & travel
  if (normalize(profile.city) === normalize(job.city)) {
    score += 18;
    reasons.push(`Based in project city (${job.city})`);
  } else if (normalize(profile.state) === normalize(job.state)) {
    score += 10;
    reasons.push(`Located in ${job.state}`);
  } else if (profile.travel) {
    score += 7;
    reasons.push("Willing to travel for outstation projects");
  }

  // Optional preferences: skills overlap
  const jobSkillIds = new Set(job.job_skills?.map((s) => s.skills.id) ?? []);
  const matchedSkills = (profile.skills ?? []).filter((s) =>
    jobSkillIds.has(s.id),
  );
  if (matchedSkills.length > 0) {
    score += Math.min(18, matchedSkills.length * 6);
    reasons.push(
      `Matching skills: ${matchedSkills.slice(0, 3).map((s) => s.name).join(", ")}`,
    );
  }

  // Optional preferences: compensation compatibility (only for daily/shift comparison)
  if (
    profile.expected_rate > 0 &&
    job.max_rate > 0 &&
    ["DAY", "SHIFT"].includes(job.rate_basis)
  ) {
    if (
      profile.expected_rate >= job.min_rate &&
      profile.expected_rate <= job.max_rate
    ) {
      score += 10;
      reasons.push("Expected rate fits project compensation range");
    } else if (profile.expected_rate < job.min_rate) {
      score += 6;
      reasons.push("Expected rate is within project budget");
    }
  }

  // Optional preferences: verification & completed history
  if (profile.verified) {
    score += 6;
    reasons.push("Verified Liftwork profile");
  }
  if (profile.completed_count > 0) {
    score += Math.min(6, profile.completed_count * 2);
    reasons.push(`${profile.completed_count} completed engagement(s)`);
  }

  // Urgency bonus for immediately available profiles
  if (
    isUrgencyActive(job, today) &&
    normalize(profile.availability).includes("immediate")
  ) {
    score += 5;
    reasons.push("Immediate availability for urgent mobilization");
  }

  return {
    eligible: mandatoryGaps.length === 0,
    score: Math.min(100, score),
    mandatoryGaps,
    reasons,
  };
}

/**
 * Deterministic matching between a Vendor Manpower Listing and an open requirement.
 */
export function matchManpowerListingToJob(
  listing: ManpowerListing,
  job: Job,
): MatchExplanation {
  const mandatoryGaps: string[] = [];
  const reasons: string[] = [];
  let score = 0;

  if (!job.vendors) {
    mandatoryGaps.push("Requirement does not accept manpower vendors");
  }
  const unfilled = job.job_roles.filter((r) => r.filled < r.quantity);
  const matched = unfilled.filter((r) =>
    listing.items.some((item) => item.worker_role_id === r.role_id),
  );
  if (matched.length > 0) {
    score += 30;
    reasons.push(
      `Supplies ${matched.length} needed role(s): ${matched.map((r) => r.worker_roles.name).join(", ")}`,
    );
  } else {
    mandatoryGaps.push("No listed roles match unfilled requirement roles");
  }

  if (listing.available_from <= job.start_date) {
    score += 15;
    reasons.push(`Available from ${listing.available_from} (before start date)`);
  } else {
    mandatoryGaps.push(
      `Available ${listing.available_from} (after ${job.start_date} start)`,
    );
  }

  if (normalize(listing.city) === normalize(job.city)) {
    score += 20;
    reasons.push(`Local crew in ${job.city}`);
  } else if (listing.willing_to_travel) {
    score += 10;
    reasons.push("Willing to mobilize outstation");
  } else {
    mandatoryGaps.push("Different city and not marked willing to travel");
  }

  const jobSkillIds = new Set(job.job_skills?.map((s) => s.skills.id) ?? []);
  const sharedSkills = listing.skills.filter((s) => jobSkillIds.has(s.id));
  if (sharedSkills.length > 0) {
    score += Math.min(15, sharedSkills.length * 5);
    reasons.push(
      `Skills: ${sharedSkills.slice(0, 3).map((s) => s.name).join(", ")}`,
    );
  }

  if (listing.categories.some((c) => c.id === job.category_id)) {
    score += 10;
    reasons.push(`Experienced in ${job.categories.name}`);
  }
  if (listing.profiles.verified) {
    score += 10;
    reasons.push("Verified manpower vendor");
  }

  return {
    eligible: mandatoryGaps.length === 0,
    score: Math.min(100, score),
    mandatoryGaps,
    reasons,
  };
}

/**
 * Non-double-counted role-level manpower fulfillment breakdown for a requirement.
 * Every active deployment item belongs to exactly one mutually exclusive bucket:
 * SELECTED (unconfirmed) | CONFIRMED | COMPLETED. Cancelled deployments are excluded.
 */
export function computeRoleFulfillment(
  job: Job,
  deployments: CommittedDeployment[],
  submissions: Submission[],
): RoleFulfillmentBreakdown[] {
  const jobDeps = deployments.filter(
    (d) => d.job_id === job.id && d.status !== "CANCELLED",
  );
  const jobSubs = submissions.filter((s) => s.job_id === job.id);

  return job.job_roles.map((role) => {
    let selectedUnconfirmed = 0;
    let confirmed = 0;
    let completed = 0;

    for (const dep of jobDeps) {
      const qty = dep.deployment_items
        .filter((i) => i.job_role_id === role.id)
        .reduce((sum, i) => sum + i.quantity, 0);
      if (!qty) continue;
      if (dep.status === "SELECTED") selectedUnconfirmed += qty;
      else if (dep.status === "CONFIRMED") confirmed += qty;
      else if (dep.status === "COMPLETED") completed += qty;
    }

    const allocated = selectedUnconfirmed + confirmed + completed;
    const outstanding = Math.max(0, role.quantity - allocated);

    const pendingApplications = jobSubs.filter(
      (s) =>
        s.kind === "application" &&
        s.job_role_id === role.id &&
        ["APPLIED", "UNDER_REVIEW", "SHORTLISTED", "INTERVIEW_REQUESTED"].includes(
          s.status,
        ),
    ).length;

    const pendingProposals = jobSubs.filter(
      (s) =>
        s.kind === "proposal" &&
        ["SUBMITTED", "UNDER_REVIEW", "SHORTLISTED", "NEGOTIATION"].includes(
          s.status,
        ) &&
        s.proposal_items?.some((pi) => pi.job_role_id === role.id),
    ).length;

    return {
      jobRoleId: role.id,
      roleId: role.role_id,
      roleName: role.worker_roles.name,
      required: role.quantity,
      selectedUnconfirmed,
      confirmed,
      completed,
      outstanding,
      pendingApplications,
      pendingProposals,
    };
  });
}

/**
 * Compute aggregate vendor headcount allocated on a specific date range
 * from verified commitments (SELECTED + CONFIRMED deployments).
 * Never implies individually tracked personnel.
 */
export function computePeakAllocatedCapacity(
  applicantId: string,
  deployments: CommittedDeployment[],
  rangeStart: string,
  rangeEnd: string,
): number {
  const active = deployments.filter(
    (d) =>
      d.applicant_id === applicantId &&
      (d.status === "SELECTED" || d.status === "CONFIRMED") &&
      d.jobs.end_date >= rangeStart &&
      d.jobs.start_date <= rangeEnd,
  );
  if (!active.length) return 0;

  const events: { date: string; delta: number }[] = [];
  for (const dep of active) {
    const qty = dep.deployment_items.reduce((s, i) => s + i.quantity, 0);
    if (!qty) continue;
    const begins =
      dep.jobs.start_date > rangeStart ? dep.jobs.start_date : rangeStart;
    const ends = dep.jobs.end_date < rangeEnd ? dep.jobs.end_date : rangeEnd;
    events.push({ date: begins, delta: qty });
    const nextDay = new Date(ends + "T00:00:00Z");
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    events.push({ date: nextDay.toISOString().slice(0, 10), delta: -qty });
  }
  events.sort((a, b) =>
    a.date === b.date ? a.delta - b.delta : a.date.localeCompare(b.date),
  );
  let running = 0;
  let peak = 0;
  for (const ev of events) {
    running += ev.delta;
    if (running > peak) peak = running;
  }
  return peak;
}
