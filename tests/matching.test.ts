import test from "node:test";
import assert from "node:assert/strict";
import {
  computePeakAllocatedCapacity,
  computeRoleFulfillment,
  isUrgencyActive,
  matchManpowerListingToJob,
  matchProfileToJob,
  type CommittedDeployment,
} from "../src/lib/matching";
import { demoJobs, demoManpowerListings, profiles } from "../src/lib/demo";

test("isUrgencyActive expires when mobilization deadline or job deadline passes", () => {
  assert.equal(
    isUrgencyActive(
      {
        is_urgent: true,
        mobilization_deadline: "2099-10-12",
        deadline: "2099-10-15",
        status: "OPEN",
      },
      "2099-10-10",
    ),
    true,
  );
  assert.equal(
    isUrgencyActive(
      {
        is_urgent: true,
        mobilization_deadline: "2099-10-08",
        deadline: "2099-10-15",
        status: "OPEN",
      },
      "2099-10-10",
    ),
    false,
  );
  assert.equal(
    isUrgencyActive(
      {
        is_urgent: true,
        mobilization_deadline: "2099-10-12",
        deadline: "2099-10-15",
        status: "COMPLETED",
      },
      "2099-10-10",
    ),
    false,
  );
});

test("matchProfileToJob separates mandatory eligibility from preference scores", () => {
  const job = demoJobs[0];
  const worker = profiles.find((p) => p.kind === "WORKER")!;
  const eligible = matchProfileToJob(worker, job, [], "2026-09-01");
  assert.ok(eligible.score > 0);
  assert.ok(eligible.reasons.length > 0);

  // Blocked availability creates a mandatory gap
  const blocked = matchProfileToJob(
    worker,
    job,
    [
      {
        id: "b1",
        user_id: worker.id,
        start_date: "2020-01-01",
        end_date: "2100-01-01",
        status: "UNAVAILABLE",
        available_headcount: null,
        title: "Booked",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ],
    "2026-09-01",
  );
  assert.equal(blocked.eligible, false);
  assert.ok(blocked.mandatoryGaps.some((g) => g.includes("unavailable")));

  const listingMatch = matchManpowerListingToJob(demoManpowerListings[0], job);
  assert.ok(listingMatch.reasons.length > 0);
});

test("computeRoleFulfillment never double-counts lifecycle states and ignores CANCELLED", () => {
  const job = demoJobs[0];
  const role0 = job.job_roles[0];
  const deployments: CommittedDeployment[] = [
    {
      id: "d1",
      job_id: job.id,
      applicant_id: "u1",
      status: "SELECTED",
      created_at: "2026-10-01T00:00:00Z",
      jobs: {
        id: job.id,
        title: job.title,
        city: job.city,
        start_date: "2099-10-15",
        end_date: "2099-10-30",
        owner_id: job.owner_id,
        status: "OPEN",
      },
      deployment_items: [{ job_role_id: role0.id, quantity: 1 }],
    },
    {
      id: "d2",
      job_id: job.id,
      applicant_id: "u2",
      status: "CONFIRMED",
      created_at: "2026-10-02T00:00:00Z",
      jobs: {
        id: job.id,
        title: job.title,
        city: job.city,
        start_date: "2099-10-15",
        end_date: "2099-10-30",
        owner_id: job.owner_id,
        status: "OPEN",
      },
      deployment_items: [{ job_role_id: role0.id, quantity: 2 }],
    },
    {
      id: "d3",
      job_id: job.id,
      applicant_id: "u3",
      status: "COMPLETED",
      created_at: "2026-10-03T00:00:00Z",
      jobs: {
        id: job.id,
        title: job.title,
        city: job.city,
        start_date: "2099-10-15",
        end_date: "2099-10-30",
        owner_id: job.owner_id,
        status: "OPEN",
      },
      deployment_items: [{ job_role_id: role0.id, quantity: 1 }],
    },
    {
      id: "d4",
      job_id: job.id,
      applicant_id: "u4",
      status: "CANCELLED",
      created_at: "2026-10-04T00:00:00Z",
      jobs: {
        id: job.id,
        title: job.title,
        city: job.city,
        start_date: "2099-10-15",
        end_date: "2099-10-30",
        owner_id: job.owner_id,
        status: "OPEN",
      },
      deployment_items: [{ job_role_id: role0.id, quantity: 5 }],
    },
  ];
  const breakdown = computeRoleFulfillment(job, deployments, []);
  const row = breakdown[0];
  assert.equal(row.selectedUnconfirmed, 1);
  assert.equal(row.confirmed, 2);
  assert.equal(row.completed, 1);
  assert.equal(row.outstanding, Math.max(0, role0.quantity - 4));

  // Peak overlapping allocated capacity ignores CANCELLED and COMPLETED
  const peak = computePeakAllocatedCapacity(
    "u2",
    deployments,
    "2099-10-10",
    "2099-10-20",
  );
  assert.equal(peak, 2);
});
