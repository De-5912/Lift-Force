import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { id, demoJobs } from "../src/lib/demo";

test("Operation Liftwork III database features, workflows, and cross-account isolation", async (t) => {
  const pg = new PGlite();
  try {
    await pg.exec(readFileSync("tests/fixtures/supabase.sql", "utf8"));
    const migrations = readdirSync("supabase/migrations")
      .filter((file) => file.endsWith(".sql"))
      .sort();
    for (const file of migrations) {
      await pg.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
    }
    for (const [n, role] of [
      [1, "COMPANY"],
      [2, "COMPANY"],
      [3, "VENDOR"],
      [4, "WORKER"],
      [5, "WORKER"],
      [9, "WORKER"],
    ] as const) {
      await pg.query("insert into auth.users values($1,$2)", [
        id(n),
        JSON.stringify({ name: `Liftwork ${role} ${n}`, role }),
      ]);
    }
    await pg.exec(
      `update public.accounts set role='ADMIN' where id='${id(9)}';
       update public.profiles set experience=8, team_size=6 where id='${id(3)}';
       update public.profiles set experience=6 where id in ('${id(4)}','${id(5)}');`,
    );

    const asUser = async <T = unknown>(
      n: number,
      fn: () => Promise<T>,
    ): Promise<T> => {
      await pg.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id(n),
      ]);
      await pg.exec("set role authenticated");
      try {
        return await fn();
      } finally {
        await pg.exec("reset role");
      }
    };
    const run = async (n: number, command: Record<string, unknown>) =>
      asUser(n, async () => {
        const r = await pg.query<{
          result: { id?: string; revision?: number; ok?: boolean };
        }>("select public.run_command($1::jsonb) as result", [
          JSON.stringify(command),
        ]);
        return r.rows[0].result;
      });

    await t.test(
      "All public tables enforce RLS and private.commercial_command is revoked from authenticated",
      async () => {
        const rls = await pg.query<{
          total: number;
          without_rls: number;
        }>(
          "select count(*)::int as total, count(*) filter (where not rowsecurity)::int as without_rls from pg_tables where schemaname='public'",
        );
        assert.equal(rls.rows[0].without_rls, 0);
        assert.ok(rls.rows[0].total >= 45);

        await assert.rejects(() =>
          asUser(1, () =>
            pg.query("select private.commercial_command('{}'::jsonb)"),
          ),
        );
      },
    );

    // Create a base urgent requirement owned by Company 1
    const baseJob = {
      ...demoJobs[0],
      op: "create_job",
      address: "Confidential Site Tower B, Worli",
      skills: [id(300)],
      lines: [
        { role_id: id(202), quantity: 4, min_experience: 2 },
        { role_id: id(213), quantity: 3, min_experience: 0 },
      ],
      publish: true,
      is_urgent: true,
      mobilization_deadline: "2099-10-12",
      start_date: "2099-10-15",
      end_date: "2099-11-30",
      deadline: "2099-10-10",
    };
    const jobRes = await run(1, baseJob);
    const jobId = jobRes.id!;
    const rolesRows = (
      await pg.query<{ id: string; role_id: string }>(
        "select id,role_id from public.job_roles where job_id=$1",
        [jobId],
      )
    ).rows;
    const techRoleId = rolesRows.find((r) => r.role_id === id(202))!.id;

    await t.test(
      "Urgent requirement fields persist and validate mobilization deadline",
      async () => {
        const row = (
          await pg.query<{ is_urgent: boolean; mobilization_deadline: string }>(
            "select is_urgent, mobilization_deadline::text from public.jobs where id=$1",
            [jobId],
          )
        ).rows[0];
        assert.equal(row.is_urgent, true);
        assert.equal(row.mobilization_deadline, "2099-10-12");

        await assert.rejects(() =>
          run(1, {
            ...baseJob,
            title: "Invalid mobilization deadline check",
            mobilization_deadline: "2100-05-01",
          }),
        );
      },
    );

    await t.test(
      "Preferred manpower network is strictly private per company",
      async () => {
        const reqId = randomUUID();
        const saved = await run(1, {
          op: "save_preferred_contact",
          request_id: reqId,
          contact_id: id(4),
          category: "Modernization",
          labels: ["KONE Specialist", "Night Shift"],
          private_notes: "Reliable commissioning lead — call before peak season",
        });
        assert.ok(saved.id);
        // Replay idempotency check
        const replay = await run(1, {
          op: "save_preferred_contact",
          request_id: reqId,
          contact_id: id(4),
          category: "Modernization",
          labels: ["KONE Specialist", "Night Shift"],
          private_notes: "Reliable commissioning lead — call before peak season",
        });
        assert.equal(replay.id, saved.id);

        await run(1, {
          op: "save_preferred_contact",
          contact_id: id(3),
          category: "Installation",
          labels: ["Mumbai Crew"],
          private_notes: "Strong 6-person team",
        });

        // Company 1 sees both; Company 2 & Worker 4 see zero rows
        const c1Rows = await asUser(1, () =>
          pg.query("select contact_id, private_notes from public.preferred_contacts"),
        );
        assert.equal(c1Rows.rows.length, 2);

        const c2Rows = await asUser(2, () =>
          pg.query("select * from public.preferred_contacts"),
        );
        assert.equal(c2Rows.rows.length, 0);

        const w4Rows = await asUser(4, () =>
          pg.query("select * from public.preferred_contacts"),
        );
        assert.equal(w4Rows.rows.length, 0);

        // Cross-company delete & worker save rejected
        await assert.rejects(() =>
          run(2, { op: "remove_preferred_contact", contact_id: id(4) }),
        );
        await assert.rejects(() =>
          run(4, { op: "save_preferred_contact", contact_id: id(3) }),
        );
      },
    );

    await t.test(
      "Requirement templates isolate companies and exclude participant records",
      async () => {
        const tpl = await run(1, {
          op: "save_job_as_template",
          job_id: jobId,
          name: "Standard High-Rise Modernization",
          category_label: "Modernization",
        });
        assert.ok(tpl.id);
        const dup = await run(1, { op: "duplicate_template", id: tpl.id });
        assert.ok(dup.id && dup.id !== tpl.id);

        const c1Tpls = await asUser(1, () =>
          pg.query<{ payload: Record<string, unknown> }>(
            "select payload from public.requirement_templates where id=$1",
            [tpl.id],
          ),
        );
        assert.equal(c1Tpls.rows.length, 1);
        assert.equal("address" in c1Tpls.rows[0].payload, false);
        assert.equal("applications" in c1Tpls.rows[0].payload, false);

        // Company 2 cannot read or delete Company 1's templates
        const c2Tpls = await asUser(2, () =>
          pg.query("select * from public.requirement_templates"),
        );
        assert.equal(c2Tpls.rows.length, 0);
        await assert.rejects(() =>
          run(2, { op: "delete_template", id: tpl.id }),
        );

        await run(1, { op: "delete_template", id: dup.id });
      },
    );

    await t.test(
      "Direct worker invitations enforce ownership, duplicates, messaging, and application acceptance",
      async () => {
        const inv = await run(1, {
          op: "invite_worker",
          worker_id: id(4),
          requirement_id: jobId,
          job_role_id: techRoleId,
          message: "Please join our Worli shaft modernization crew.",
        });
        assert.ok(inv.id);

        // Duplicate active invite blocked
        await assert.rejects(() =>
          run(1, {
            op: "invite_worker",
            worker_id: id(4),
            requirement_id: jobId,
            job_role_id: techRoleId,
          }),
        );
        // Company 2 cannot invite to Company 1's job or withdraw Company 1's invite
        await assert.rejects(() =>
          run(2, {
            op: "invite_worker",
            worker_id: id(5),
            requirement_id: jobId,
            job_role_id: techRoleId,
          }),
        );
        await assert.rejects(() =>
          run(2, {
            op: "worker_invitation_status",
            id: inv.id,
            status: "WITHDRAWN",
          }),
        );

        // Worker 4 sees invitation and initial message; Worker 5 sees zero invitations
        const w4Invs = await asUser(4, () =>
          pg.query<{ status: string }>(
            "select status from public.worker_invitations",
          ),
        );
        assert.equal(w4Invs.rows.length, 1);
        assert.equal(w4Invs.rows[0].status, "PENDING");
        const w5Invs = await asUser(5, () =>
          pg.query("select * from public.worker_invitations"),
        );
        assert.equal(w5Invs.rows.length, 0);

        // Worker 4 submits application -> invitation automatically transitions to ACCEPTED
        const appRes = await run(4, {
          op: "submit",
          kind: "application",
          job_id: jobId,
          job_role_id: techRoleId,
          rate: 2100,
          rate_basis: "DAY",
          start_date: "2099-10-15",
          message: "Happy to join following your direct invitation.",
          experience: "6 years modernization & commissioning",
          mobilization_days: 0,
          terms: "",
          confirmed: true,
          items: [],
        });
        assert.ok(appRes.id);

        const invAfter = (
          await pg.query<{ status: string }>(
            "select status from public.worker_invitations where id=$1",
            [inv.id],
          )
        ).rows[0];
        assert.equal(invAfter.status, "ACCEPTED");

        // Structured commercial negotiation on Worker 4's application
        const rev1 = await run(1, {
          op: "submit_offer",
          application_id: appRes.id,
          rate: 1950,
          rate_basis: "DAY",
          mobilization_date: "2099-10-15",
          engagement_duration: "45 days",
          overtime_terms: "1.5x after 8 hours",
          accommodation: "YES",
          transportation: "YES",
          food: "NEGOTIABLE",
          other_facilities: "Safety harness & tools",
          payment_terms: "Weekly bank transfer",
          additional_conditions: "Site safety induction required on Day 1",
        });
        assert.equal(rev1.revision, 1);

        // Company cannot accept its own offer or send a second open offer before response
        await assert.rejects(() =>
          run(1, { op: "respond_offer", id: rev1.id, decision: "ACCEPTED" }),
        );
        await assert.rejects(() =>
          run(1, {
            op: "submit_offer",
            application_id: appRes.id,
            rate: 1900,
            rate_basis: "DAY",
            mobilization_date: "2099-10-15",
            engagement_duration: "45 days",
            payment_terms: "Weekly",
          }),
        );

        // Worker 4 counters with Rev 2
        const rev2 = await run(4, {
          op: "submit_offer",
          application_id: appRes.id,
          rate: 2050,
          rate_basis: "DAY",
          mobilization_date: "2099-10-16",
          engagement_duration: "45 days",
          overtime_terms: "1.5x after 8 hours",
          accommodation: "YES",
          transportation: "YES",
          food: "YES",
          other_facilities: "Safety harness & tools",
          payment_terms: "Weekly bank transfer",
          additional_conditions: "Sunday rest day",
        });
        assert.equal(rev2.revision, 2);

        // Company 2 cannot view or act on offers
        const c2Offers = await asUser(2, () =>
          pg.query("select * from public.commercial_offers"),
        );
        assert.equal(c2Offers.rows.length, 0);
        await assert.rejects(() =>
          run(2, { op: "respond_offer", id: rev2.id, decision: "ACCEPTED" }),
        );

        // Old Rev 1 cannot be accepted
        await assert.rejects(() =>
          run(4, { op: "respond_offer", id: rev1.id, decision: "ACCEPTED" }),
        );

        // Company 1 accepts Rev 2 -> updates application rate/start_date & locks offer immutably
        await run(1, { op: "respond_offer", id: rev2.id, decision: "ACCEPTED" });
        const appSynced = (
          await pg.query<{ rate: string; start_date: string }>(
            "select rate::text, start_date::text from public.applications where id=$1",
            [appRes.id],
          )
        ).rows[0];
        assert.equal(Number(appSynced.rate), 2050);
        assert.equal(appSynced.start_date, "2099-10-16");

        // Immutability trigger blocks any update/delete of accepted offer even via direct SQL
        await assert.rejects(() =>
          pg.query("update public.commercial_offers set rate=100 where id=$1", [
            rev2.id,
          ]),
        );

        // Selecting Worker 4 links agreed_offer_id onto the deployment
        await run(1, {
          op: "submission_status",
          id: appRes.id,
          kind: "application",
          status: "SELECTED",
        });
        const depRow = (
          await pg.query<{ agreed_offer_id: string }>(
            "select agreed_offer_id from public.deployments where application_id=$1",
            [appRes.id],
          )
        ).rows[0];
        assert.equal(depRow.agreed_offer_id, rev2.id);

        // Worker 4 now has an overlapping commitment -> Company 2 cannot invite Worker 4 to overlapping job!
        const c2Job = await run(2, {
          ...baseJob,
          title: "Company 2 Overlapping Tower Project",
        });
        const c2Role = (
          await pg.query<{ id: string }>(
            "select id from public.job_roles where job_id=$1 limit 1",
            [c2Job.id],
          )
        ).rows[0].id;
        await assert.rejects(
          () =>
            run(2, {
              op: "invite_worker",
              worker_id: id(4),
              requirement_id: c2Job.id,
              job_role_id: c2Role,
            }),
          /overlapping project commitment/i,
        );
      },
    );

    await t.test(
      "Availability calendars, saved searches, private recent views, activity timelines, and preferences",
      async () => {
        // Availability block for Vendor 3
        const blk = await run(3, {
          op: "save_availability_block",
          start_date: "2099-10-01",
          end_date: "2099-10-20",
          status: "AVAILABLE",
          available_headcount: 5,
          title: "Mumbai installation crew ready",
        });
        assert.ok(blk.id);
        await assert.rejects(() =>
          run(1, { op: "delete_availability_block", id: blk.id }),
        );

        // Saved searches & recent views strictly private per user
        const s1 = await run(1, {
          op: "save_search",
          name: "Mumbai Verified Vendors",
          target: "manpower",
          filters: { city: "Mumbai", verified: true },
        });
        assert.ok(s1.id);
        await run(1, { op: "touch_saved_search", id: s1.id });
        const c2Searches = await asUser(2, () =>
          pg.query("select * from public.saved_searches"),
        );
        assert.equal(c2Searches.rows.length, 0);

        await run(1, {
          op: "record_view",
          entity_type: "worker",
          entity_id: id(4),
        });
        const c1Views = await asUser(1, () =>
          pg.query("select entity_id from public.recent_views"),
        );
        assert.equal(c1Views.rows.length, 1);
        const c2Views = await asUser(2, () =>
          pg.query("select * from public.recent_views"),
        );
        assert.equal(c2Views.rows.length, 0);
        await run(1, { op: "clear_recent_views" });

        // Project events: Company 1 sees owner+participant events, Worker 4 sees only own participant events, Company 2 sees zero
        const c1Events = await asUser(1, () =>
          pg.query<{ event_type: string }>(
            "select event_type from public.project_events where job_id=$1",
            [jobId],
          ),
        );
        assert.ok(
          c1Events.rows.some((e) => e.event_type === "REQUIREMENT_PUBLISHED"),
        );
        assert.ok(c1Events.rows.some((e) => e.event_type === "OFFER_ACCEPTED"));
        assert.ok(c1Events.rows.some((e) => e.event_type === "SELECTION_MADE"));

        const w4Events = await asUser(4, () =>
          pg.query<{ visibility: string }>(
            "select visibility from public.project_events where job_id=$1",
            [jobId],
          ),
        );
        assert.ok(w4Events.rows.length >= 3);
        assert.ok(w4Events.rows.every((e) => e.visibility === "PARTICIPANT"));

        const c2Events = await asUser(2, () =>
          pg.query("select * from public.project_events where job_id=$1", [
            jobId,
          ]),
        );
        assert.equal(c2Events.rows.length, 0);

        // User preferences: VERIFICATION and ADMIN cannot be disabled
        await run(4, {
          op: "update_preferences",
          onboarding_dismissed: true,
          notification_prefs: {
            INVITATION: false,
            VERIFICATION: false,
            ADMIN: false,
          },
        });
        const prefRow = (
          await asUser(4, () =>
            pg.query<{
              onboarding_dismissed: boolean;
              notification_prefs: Record<string, boolean>;
            }>("select onboarding_dismissed, notification_prefs from public.user_preferences"),
          )
        ).rows[0];
        assert.equal(prefRow.onboarding_dismissed, true);
        assert.equal(prefRow.notification_prefs.INVITATION, false);
        assert.equal(prefRow.notification_prefs.VERIFICATION, true);
        assert.equal(prefRow.notification_prefs.ADMIN, true);
      },
    );

    await t.test(
      "Migration #10 invariants: offers cannot alter confirmed deployments, negotiated vendor quantities enforce capacity, role-specific worker invites, and delegated retry idempotency",
      async () => {
        // 1. Create a fresh job with 2 roles (Technician + Helper)
        const invJob = await run(1, {
          ...baseJob,
          title: "Invariant Check Dual Role Project",
          lines: [
            { role_id: id(202), quantity: 4, min_experience: 1 },
            { role_id: id(213), quantity: 4, min_experience: 0 },
          ],
        });
        const jRoles = (
          await pg.query<{ id: string; role_id: string }>(
            "select id,role_id from public.job_roles where job_id=$1",
            [invJob.id],
          )
        ).rows;
        const rTech = jRoles.find((r) => r.role_id === id(202))!.id;
        const rHelp = jRoles.find((r) => r.role_id === id(213))!.id;

        // 2. Invite Worker 5 specifically to rTech; Worker 5 applies to rHelp instead -> invitation must STAY PENDING
        const w5Inv = await run(1, {
          op: "invite_worker",
          worker_id: id(5),
          requirement_id: invJob.id,
          job_role_id: rTech,
        });
        const w5App = await run(5, {
          op: "submit",
          kind: "application",
          job_id: invJob.id,
          job_role_id: rHelp,
          rate: 1700,
          rate_basis: "DAY",
          start_date: "2099-10-15",
          message: "Applying for helper role instead of invited tech role.",
          experience: "5 years helper experience",
          mobilization_days: 0,
          terms: "",
          confirmed: true,
          items: [],
        });
        const w5InvStatus = (
          await pg.query<{ status: string }>(
            "select status from public.worker_invitations where id=$1",
            [w5Inv.id],
          )
        ).rows[0].status;
        assert.equal(w5InvStatus, "PENDING");

        // 3. Select & confirm Worker 5 -> submitting or accepting any new commercial offer MUST fail
        const selReqId = randomUUID();
        await run(1, {
          op: "submission_status",
          request_id: selReqId,
          id: w5App.id,
          kind: "application",
          status: "SELECTED",
        });
        // Replay exact same delegated request_id -> must succeed idempotently without duplicating project_events
        const beforeEvents = (
          await pg.query<{ cnt: number }>(
            "select count(*)::int as cnt from public.project_events where job_id=$1 and event_type='SELECTION_MADE'",
            [invJob.id],
          )
        ).rows[0].cnt;
        await run(1, {
          op: "submission_status",
          request_id: selReqId,
          id: w5App.id,
          kind: "application",
          status: "SELECTED",
        });
        const afterEvents = (
          await pg.query<{ cnt: number }>(
            "select count(*)::int as cnt from public.project_events where job_id=$1 and event_type='SELECTION_MADE'",
            [invJob.id],
          )
        ).rows[0].cnt;
        assert.equal(afterEvents, beforeEvents);

        const w5DepId = (
          await pg.query<{ id: string }>(
            "select id from public.deployments where application_id=$1",
            [w5App.id],
          )
        ).rows[0].id;
        await run(1, { op: "deployment", id: w5DepId, status: "CONFIRMED" });

        await assert.rejects(
          () =>
            run(1, {
              op: "submit_offer",
              application_id: w5App.id,
              rate: 1200,
              rate_basis: "DAY",
              mobilization_date: "2099-10-15",
              engagement_duration: "30 days",
              payment_terms: "Net 15",
            }),
          /Negotiation is closed/i,
        );

        // 4. Vendor 3 (team_size=6) proposes 2 techs, negotiates quantity up to 4 techs, accepts offer -> deployment gets 4 techs;
        //    then overlapping Company 2 job requesting 3 techs MUST fail capacity check (4 + 3 = 7 > 6)!
        const v3Prop = await run(3, {
          op: "submit",
          kind: "proposal",
          job_id: invJob.id,
          rate: 2000,
          rate_basis: "DAY",
          start_date: "2099-10-15",
          message: "Supplying initial 2 technicians.",
          experience: "8 years vendor crew",
          mobilization_days: 2,
          terms: "Net 15",
          confirmed: true,
          items: [{ job_role_id: rTech, quantity: 2 }],
        });
        const v3Offer = await run(1, {
          op: "submit_offer",
          proposal_id: v3Prop.id,
          roles: [{ job_role_id: rTech, quantity: 4 }],
          rate: 1950,
          rate_basis: "DAY",
          mobilization_date: "2099-10-16",
          engagement_duration: "45 days",
          payment_terms: "Weekly",
        });
        await run(3, {
          op: "respond_offer",
          id: v3Offer.id,
          decision: "ACCEPTED",
        });
        await run(1, {
          op: "submission_status",
          id: v3Prop.id,
          kind: "proposal",
          status: "ACCEPTED",
        });
        const v3DepQty = (
          await pg.query<{ quantity: number; agreed_offer_id: string }>(
            "select i.quantity, d.agreed_offer_id from public.deployments d join public.deployment_items i on i.deployment_id=d.id where d.proposal_id=$1",
            [v3Prop.id],
          )
        ).rows[0];
        assert.equal(v3DepQty.quantity, 4);
        assert.equal(v3DepQty.agreed_offer_id, v3Offer.id);

        // Competing overlapping job from Company 2 asking for 3 techs from Vendor 3 (4 + 3 = 7 > team_size 6) MUST be blocked!
        const c2OverlapJob = await run(2, {
          ...baseJob,
          title: "Company 2 Overlapping Vendor Cap Job",
          lines: [{ role_id: id(202), quantity: 4, min_experience: 1 }],
        });
        const c2TechRole = (
          await pg.query<{ id: string }>(
            "select id from public.job_roles where job_id=$1",
            [c2OverlapJob.id],
          )
        ).rows[0].id;
        const v3Prop2 = await run(3, {
          op: "submit",
          kind: "proposal",
          job_id: c2OverlapJob.id,
          rate: 2000,
          rate_basis: "DAY",
          start_date: "2099-10-15",
          message: "Offering 3 technicians on overlapping dates.",
          experience: "8 years vendor crew",
          mobilization_days: 2,
          terms: "Net 15",
          confirmed: true,
          items: [{ job_role_id: c2TechRole, quantity: 3 }],
        });
        await assert.rejects(
          () =>
            run(2, {
              op: "submission_status",
              id: v3Prop2.id,
              kind: "proposal",
              status: "ACCEPTED",
            }),
          /available capacity/i,
        );
      },
    );
  } finally {
    await pg.close();
  }
});
