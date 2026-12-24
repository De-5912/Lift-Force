import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { id, demoJobs } from "../src/lib/demo";

test("PostgreSQL end-to-end workflows and adversarial authorization", async (t) => {
  const pg = new PGlite();
  try {
    await pg.exec(readFileSync("tests/fixtures/supabase.sql", "utf8"));
    const migrations = readdirSync("supabase/migrations")
      .filter((file) => file.endsWith(".sql"))
      .sort();
    for (const file of migrations)
      await pg.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
    await pg.exec(
      "grant usage on schema storage to authenticated;grant select,insert on storage.objects to authenticated;",
    );
    for (const [n, role] of [
      [1, "COMPANY"],
      [2, "COMPANY"],
      [3, "VENDOR"],
      [4, "WORKER"],
      [5, "WORKER"],
      [6, "VENDOR"],
      [9, "WORKER"],
    ] as const)
      await pg.query("insert into auth.users values($1,$2)", [
        id(n),
        JSON.stringify({ name: `Test ${role} ${n}`, role }),
      ]);
    await pg.exec(
      `update public.accounts set role='ADMIN' where id='${id(9)}';update public.profiles set experience=7;`,
    );
    const asUser = async (n: number, fn: () => Promise<unknown>) => {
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
        const r = await pg.query<{ result: { id?: string } }>(
          "select public.run_command($1::jsonb) as result",
          [JSON.stringify(command)],
        );
        return r.rows[0].result;
      }) as Promise<{ id?: string }>;
    const base = {
      ...demoJobs[0],
      op: "create_job",
      address: "Private test address",
      skills: [id(300)],
      lines: [
        { role_id: id(202), quantity: 6, min_experience: 3 },
        { role_id: id(213), quantity: 8, min_experience: 0 },
      ],
      publish: true,
      start_date: "2099-10-15",
      end_date: "2100-01-15",
      deadline: "2099-10-10",
    };
    const created = await run(1, base),
      jobId = created.id!;
    const lines = (
      await pg.query<{ id: string; role_id: string }>(
        "select id,role_id from public.job_roles where job_id=$1 order by role_id",
        [jobId],
      )
    ).rows;
    const technician = lines.find((l) => l.role_id === id(202))!.id,
      helper = lines.find((l) => l.role_id === id(213))!.id;
    const manpowerPayload = {
      op: "manpower_listing",
      title: "Installation team available in Bengaluru",
      description:
        "Installation technicians, helpers and a site supervisor are available for elevator projects.",
      city: "Bengaluru",
      state: "Karnataka",
      available_from: "2099-10-12",
      mobilization_days: 3,
      willing_to_travel: true,
      minimum_engagement_days: 30,
      rate_type: "NEGOTIATED",
      minimum_rate: null,
      maximum_rate: null,
      currency: "INR",
      categories: [id(100)],
      skills: [id(300), id(301)],
      items: [
        {
          worker_role_id: id(202),
          quantity_available: 6,
          minimum_experience_years: 3,
          maximum_experience_years: 10,
        },
        {
          worker_role_id: id(213),
          quantity_available: 8,
          minimum_experience_years: 0,
          maximum_experience_years: 5,
        },
      ],
      publish: true,
    };
    const manpower = await run(3, manpowerPayload);
    const invitation = await run(1, {
      op: "invite_vendor",
      listing_id: manpower.id,
      requirement_id: jobId,
    });
    const app = {
      op: "submit",
      kind: "application",
      job_id: jobId,
      job_role_id: technician,
      rate: 1500,
      rate_basis: "DAY",
      start_date: "2099-10-15",
      message: "Ready to work on this project.",
      experience: "Seven years elevator installation.",
      confirmed: true,
    };
    const proposal = {
      ...app,
      kind: "proposal",
      mobilization_days: 5,
      terms: "Monthly invoicing",
      items: [
        { job_role_id: technician, quantity: 4 },
        { job_role_id: helper, quantity: 6 },
      ],
    };
    const applied = await run(4, app),
      proposed = await run(3, proposal);
    const removeFixtureJob = async (job: string) => {
      for (const table of ["job_private", "job_skills", "job_roles"])
        await pg.query(`delete from public.${table} where job_id=$1`, [job]);
      await pg.query("delete from public.jobs where id=$1", [job]);
    };
    await t.test(
      "Requirement RLS isolates anonymous and competing companies including roles and skills",
      async () => {
        const other = await run(2, {
          ...base,
          title: "Company B confidential installation",
        });
        for (const [table, column] of [
          ["jobs", "id"],
          ["job_roles", "job_id"],
          ["job_skills", "job_id"],
        ]) {
          await pg.query("select set_config('request.jwt.claim.sub','',false)");
          await pg.exec("set role anon");
          try {
            assert.equal(
              (await pg.query(`select * from public.${table}`)).rows.length,
              0,
            );
          } finally {
            await pg.exec("reset role");
          }
          await asUser(1, async () => {
            assert.ok(
              (
                await pg.query(
                  `select * from public.${table} where ${column}=$1`,
                  [jobId],
                )
              ).rows.length > 0,
            );
            assert.equal(
              (
                await pg.query(
                  `select * from public.${table} where ${column}=$1`,
                  [other.id],
                )
              ).rows.length,
              0,
            );
          });
          for (const actor of [3, 4, 9])
            await asUser(actor, async () =>
              assert.ok(
                (
                  await pg.query(
                    `select * from public.${table} where ${column}=$1`,
                    [other.id],
                  )
                ).rows.length > 0,
              ),
            );
        }
        await asUser(1, async () =>
          assert.equal(
            (
              await pg.query(
                "select j.id,r.quantity,s.skill_id from public.jobs j join public.job_roles r on r.job_id=j.id join public.job_skills s on s.job_id=j.id where j.id=$1",
                [other.id],
              )
            ).rows.length,
            0,
          ),
        );
        await assert.rejects(
          run(1, { op: "job_status", id: other.id, status: "CLOSED" }),
          /owner|own|denied|company/i,
        );
        await asUser(1, async () => {
          assert.ok(
            (
              await pg.query(
                "select id from public.vendor_manpower_listings where id=$1",
                [manpower.id],
              )
            ).rows.length,
          );
          assert.equal(
            (
              await pg.query(
                "select id from public.profiles where kind in ('WORKER','VENDOR')",
              )
            ).rows.length,
            4,
          );
        });
        await removeFixtureJob(other.id!);
      },
    );
    await t.test(
      "Submission history survives closure while unrelated users and expired discovery are denied",
      async () => {
        await pg.query("update public.jobs set status='CLOSED' where id=$1", [
          jobId,
        ]);
        for (const actor of [1, 3, 4, 9])
          await asUser(actor, async () =>
            assert.equal(
              (
                await pg.query("select id from public.jobs where id=$1", [
                  jobId,
                ])
              ).rows.length,
              1,
            ),
          );
        for (const actor of [2, 5, 6])
          await asUser(actor, async () =>
            assert.equal(
              (
                await pg.query("select id from public.jobs where id=$1", [
                  jobId,
                ])
              ).rows.length,
              0,
            ),
          );
        await pg.query("update public.jobs set status='OPEN' where id=$1", [
          jobId,
        ]);
        const expiredInput = {
          ...base,
          title: "Expired private requirement",
          deadline: "2020-01-01",
        };
        await assert.rejects(
          run(1, expiredInput),
          /current application deadline/,
        );
        const expired = await run(1, { ...expiredInput, publish: false });
        // Simulate a previously open row whose deadline elapsed.
        await pg.query("select set_config('request.jwt.claim.sub','',false)");
        await pg.query("update public.jobs set status='OPEN' where id=$1", [
          expired.id,
        ]);
        for (const actor of [3, 4])
          await asUser(actor, async () =>
            assert.equal(
              (
                await pg.query("select id from public.jobs where id=$1", [
                  expired.id,
                ])
              ).rows.length,
              0,
            ),
          );
        await asUser(9, async () =>
          assert.equal(
            (
              await pg.query("select id from public.jobs where id=$1", [
                expired.id,
              ])
            ).rows.length,
            1,
          ),
        );
        await removeFixtureJob(expired.id!);
      },
    );
    await t.test(
      "Vendor manpower listings enforce normalized validation and role authorization",
      async () => {
        const items = await pg.query<{ quantity_available: number }>(
          "select quantity_available from public.vendor_manpower_listing_items where listing_id=$1 order by quantity_available",
          [manpower.id],
        );
        assert.deepEqual(
          items.rows.map((item) => item.quantity_available),
          [6, 8],
        );
        await assert.rejects(run(4, manpowerPayload), /only vendors/i);
        await assert.rejects(
          run(3, {
            ...manpowerPayload,
            title: "Invalid quantity listing",
            items: [{ ...manpowerPayload.items[0], quantity_available: 0 }],
          }),
          /quantity_available|check constraint/i,
        );
        await assert.rejects(
          run(3, {
            ...manpowerPayload,
            title: "Invalid experience listing",
            items: [
              {
                ...manpowerPayload.items[0],
                minimum_experience_years: 8,
                maximum_experience_years: 2,
              },
            ],
          }),
          /experience|check constraint/i,
        );
      },
    );
    await t.test(
      "Listing ownership and status control marketplace visibility",
      async () => {
        await assert.rejects(
          run(6, { op: "manpower_status", id: manpower.id, status: "PAUSED" }),
          /access denied/i,
        );
        await run(3, {
          op: "manpower_status",
          id: manpower.id,
          status: "PAUSED",
        });
        await pg.query("select set_config('request.jwt.claim.sub','',false)");
        await pg.exec("set role anon");
        try {
          assert.equal(
            (
              await pg.query(
                "select id from public.vendor_manpower_listings where id=$1",
                [manpower.id],
              )
            ).rows.length,
            0,
          );
        } finally {
          await pg.exec("reset role");
        }
        await run(3, {
          op: "manpower_status",
          id: manpower.id,
          status: "ACTIVE",
        });
        const duplicated = await run(3, {
          op: "duplicate_manpower",
          id: manpower.id,
        });
        assert.equal(
          (
            await pg.query<{ status: string }>(
              "select status from public.vendor_manpower_listings where id=$1",
              [duplicated.id],
            )
          ).rows[0].status,
          "PAUSED",
        );
      },
    );
    await t.test(
      "Company invitations enforce requirement ownership and prevent duplicates",
      async () => {
        await assert.rejects(
          run(2, {
            op: "invite_vendor",
            listing_id: manpower.id,
            requirement_id: jobId,
          }),
          /open vendor requirements/i,
        );
        await assert.rejects(
          run(4, {
            op: "invite_vendor",
            listing_id: manpower.id,
            requirement_id: jobId,
          }),
          /only companies/i,
        );
        await assert.rejects(
          run(1, {
            op: "invite_vendor",
            listing_id: manpower.id,
            requirement_id: jobId,
          }),
          /duplicate|unique/i,
        );
        await asUser(2, async () =>
          assert.equal(
            (
              await pg.query(
                "select id from public.vendor_requirement_invitations where id=$1",
                [invitation.id],
              )
            ).rows.length,
            0,
          ),
        );
        const stored = await pg.query<{ status: string }>(
          "select status from public.vendor_requirement_invitations where id=$1",
          [invitation.id],
        );
        assert.equal(stored.rows[0].status, "PROPOSAL_SUBMITTED");
        const notification = await pg.query<{ title: string }>(
          "select title from public.notifications where user_id=$1 and title ilike '%invited requirement%' limit 1",
          [id(1)],
        );
        assert.match(notification.rows[0].title, /invited requirement/i);
      },
    );
    await t.test(
      "Reject duplicate applications and role spoofing",
      async () => {
        await assert.rejects(run(4, app), /duplicate/i);
        await assert.rejects(run(2, app), /eligible/i);
        await assert.rejects(
          pg.query("insert into auth.users values($1,$2)", [
            id(20),
            JSON.stringify({ name: "Admin attacker", role: "ADMIN" }),
          ]),
          /account type/i,
        );
      },
    );
    await t.test(
      "Company IDOR and direct table mutations are denied",
      async () => {
        await asUser(2, async () =>
          assert.equal(
            (await pg.query("select * from public.applications")).rows.length,
            0,
          ),
        );
        await assert.rejects(
          run(2, {
            op: "submission_status",
            id: applied.id,
            kind: "application",
            status: "SELECTED",
          }),
          /access denied/i,
        );
        await assert.rejects(
          asUser(4, () => pg.exec("update public.profiles set verified=true")),
          /permission denied/i,
        );
      },
    );
    await t.test(
      "Shortlist, message and partial vendor selection persist",
      async () => {
        await run(1, {
          op: "submission_status",
          id: proposed.id,
          kind: "proposal",
          status: "SHORTLISTED",
        });
        const conv = (
          await pg.query<{ id: string }>(
            "select id from public.conversations where applicant_id=$1",
            [id(3)],
          )
        ).rows[0].id;
        await run(1, {
          op: "message",
          conversation_id: conv,
          body: "Can your team mobilize within five days?",
        });
        await run(3, {
          op: "message",
          conversation_id: conv,
          body: "Yes, four technicians and six helpers are available.",
        });
        await assert.rejects(
          run(2, {
            op: "message",
            conversation_id: conv,
            body: "Unsolicited message",
          }),
          /access denied/i,
        );
        await run(1, {
          op: "submission_status",
          id: proposed.id,
          kind: "proposal",
          status: "ACCEPTED",
        });
        await run(1, {
          op: "submission_status",
          id: applied.id,
          kind: "application",
          status: "SELECTED",
        });
        assert.equal(
          (
            await pg.query<{ filled: number }>(
              "select filled from public.job_roles where id=$1",
              [technician],
            )
          ).rows[0].filled,
          5,
        );
      },
    );
    await t.test(
      "Over-allocation and repeat selection roll back completely",
      async () => {
        const other = await run(6, {
          ...proposal,
          items: [{ job_role_id: technician, quantity: 2 }],
        });
        await assert.rejects(
          run(1, {
            op: "submission_status",
            id: other.id,
            kind: "proposal",
            status: "ACCEPTED",
          }),
          /exceeds remaining/i,
        );
        assert.equal(
          (
            await pg.query(
              "select * from public.deployments where proposal_id=$1",
              [other.id],
            )
          ).rows.length,
          0,
        );
        await assert.rejects(
          run(1, {
            op: "submission_status",
            id: applied.id,
            kind: "application",
            status: "SELECTED",
          }),
          /no longer available/i,
        );
      },
    );
    await t.test(
      "Private addresses and conversations have participant-scoped reads",
      async () => {
        await asUser(2, async () => {
          assert.equal(
            (await pg.query("select * from public.job_private")).rows.length,
            0,
          );
          assert.equal(
            (await pg.query("select * from public.messages")).rows.length,
            0,
          );
        });
        await asUser(4, async () =>
          assert.equal(
            (await pg.query("select * from public.job_private")).rows.length,
            1,
          ),
        );
      },
    );
    await t.test(
      "Complete deployment and allow exactly one review per participant",
      async () => {
        const dep = (
          await pg.query<{ id: string }>(
            "select id from public.deployments where application_id=$1",
            [applied.id],
          )
        ).rows[0].id;
        await assert.rejects(
          run(4, {
            op: "review",
            id: dep,
            rating: 5,
            body: "Great engagement.",
          }),
          /completed engagement/i,
        );
        await run(1, { op: "deployment", id: dep, status: "CONFIRMED" });
        await run(1, { op: "deployment", id: dep, status: "COMPLETED" });
        await run(4, {
          op: "review",
          id: dep,
          rating: 5,
          body: "Clear scope and safe working arrangements.",
        });
        await run(1, {
          op: "review",
          id: dep,
          rating: 5,
          body: "Skilled, reliable technician.",
        });
        await assert.rejects(
          run(4, {
            op: "review",
            id: dep,
            rating: 4,
            body: "Duplicate review.",
          }),
          /duplicate/i,
        );
        await assert.rejects(
          run(2, {
            op: "review",
            id: dep,
            rating: 1,
            body: "Unrelated company.",
          }),
          /participants/i,
        );
      },
    );
    await t.test(
      "Verification, reports, admin moderation and suspension",
      async () => {
        await run(3, {
          op: "verification",
          notes: "Business documents ready for review.",
        });
        const verification = (
          await pg.query<{ id: string }>(
            "select id from public.verification_requests",
          )
        ).rows[0].id;
        await assert.rejects(
          run(4, {
            op: "moderate",
            id: verification,
            action: "verify",
            approve: true,
            notes: "Spoofed",
          }),
          /administrator/i,
        );
        await run(9, {
          op: "moderate",
          id: verification,
          action: "verify",
          approve: true,
          notes: "Reviewed",
        });
        await run(4, {
          op: "report",
          job_id: jobId,
          reason: "Safety concern",
          details: "Please review the project safety arrangements.",
        });
        await run(9, {
          op: "moderate",
          id: id(6),
          action: "suspend",
          suspended: true,
        });
        await assert.rejects(run(6, { op: "save", id: jobId }), /suspended/i);
      },
    );
    await t.test(
      "Closed jobs reject new applications and public access excludes drafts",
      async () => {
        await run(1, { op: "job_status", id: jobId, status: "CLOSED" }).catch(
          (e) => {
            if (!String(e).includes("transition")) throw e;
          },
        );
        const closed = await run(1, {
          ...base,
          title: "Closed requirement for authorization testing",
        });
        await run(1, { op: "job_status", id: closed.id, status: "CLOSED" });
        await assert.rejects(
          run(5, { ...app, job_id: closed.id }),
          /not accepting/i,
        );
        const draft = await run(1, { ...base, publish: false });
        await pg.query("select set_config('request.jwt.claim.sub','',false)");
        await pg.exec("set role anon");
        try {
          assert.equal(
            (
              await pg.query("select * from public.jobs where id=$1", [
                draft.id,
              ])
            ).rows.length,
            0,
          );
          await assert.rejects(
            pg.query("select public.run_command($1)", [
              JSON.stringify({ op: "save", id: jobId }),
            ]),
            /permission denied/i,
          );
        } finally {
          await pg.exec("reset role");
        }
      },
    );
    await t.test(
      "Professional history ownership, team limits and private attachment isolation",
      async () => {
        await run(4, {
          op: "profile",
          name: "Arjun Kumar",
          city: "Bengaluru",
          state: "Karnataka",
          bio: "Experienced elevator installation technician.",
          experience: 7,
          primary_role: "Installation Technician",
          availability: "Available",
          expected_rate: 1600,
          skills: [id(300)],
          roles: [id(202)],
          role: "ADMIN",
          verified: true,
        });
        assert.equal(
          (
            await pg.query<{ role: string }>(
              "select role from public.accounts where id=$1",
              [id(4)],
            )
          ).rows[0].role,
          "WORKER",
        );
        assert.equal(
          (
            await pg.query<{ verified: boolean }>(
              "select verified from public.profiles where id=$1",
              [id(4)],
            )
          ).rows[0].verified,
          false,
        );
        assert.equal(
          (
            await pg.query(
              "select * from public.profile_roles where profile_id=$1",
              [id(4)],
            )
          ).rows.length,
          1,
        );
        await run(4, {
          op: "history",
          kind: "CERTIFICATION",
          title: "Working at height safety training",
          organization: "Training provider",
          description: "Fall prevention and safe access procedures.",
          year: 2026,
        });
        const history = (
          await pg.query<{ id: string }>(
            "select id from public.profile_history where profile_id=$1",
            [id(4)],
          )
        ).rows[0].id;
        await run(5, { op: "remove_history", id: history });
        assert.equal(
          (
            await pg.query(
              "select id from public.profile_history where id=$1",
              [history],
            )
          ).rows.length,
          1,
        );
        const limited = await run(1, {
          ...base,
          min_team_size: 10,
          max_team_size: 14,
        });
        const limitedRole = (
          await pg.query<{ id: string }>(
            "select id from public.job_roles where job_id=$1 limit 1",
            [limited.id],
          )
        ).rows[0].id;
        await assert.rejects(
          run(3, {
            ...proposal,
            job_id: limited.id,
            items: [{ job_role_id: limitedRole, quantity: 2 }],
          }),
          /team size/i,
        );
        await run(4, {
          op: "attachment",
          job_id: jobId,
          object_path: `${id(4)}/test.pdf`,
          name: "Resume.pdf",
          mime_type: "application/pdf",
          size_bytes: 200,
        });
        await pg.query(
          "insert into storage.objects(bucket_id,name) values($1,$2)",
          ["documents", `${id(4)}/test.pdf`],
        );
        await asUser(1, async () =>
          assert.equal(
            (await pg.query("select * from storage.objects")).rows.length,
            1,
          ),
        );
        await asUser(3, async () =>
          assert.equal(
            (await pg.query("select * from storage.objects")).rows.length,
            0,
          ),
        );
        await asUser(1, async () =>
          assert.equal(
            (await pg.query("select * from public.attachments")).rows.length,
            1,
          ),
        );
        await asUser(3, async () =>
          assert.equal(
            (await pg.query("select * from public.attachments")).rows.length,
            0,
          ),
        );
        await assert.rejects(
          run(5, {
            op: "attachment",
            job_id: jobId,
            object_path: `${id(5)}/test.pdf`,
            name: "Unrelated.pdf",
            mime_type: "application/pdf",
            size_bytes: 200,
          }),
          /participants/i,
        );
        await assert.rejects(run(4, { op: "admin_stats" }), /administrator/i);
        await run(9, { op: "admin_stats" });
        const policyAudit = await pg.query<{ relname: string }>(
          "select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity",
        );
        assert.deepEqual(
          policyAudit.rows,
          [],
          "Every exposed application table has RLS",
        );
      },
    );
    await pg.exec(
      "insert into private.web_auth(firebase_project,supabase_issuer) values ('demo-liftwork','https://legacy/auth/v1')",
    );
    const token = {
      role: "authenticated",
      iss: "https://securetoken.google.com/demo-liftwork",
      aud: "demo-liftwork",
      sub: "a-non-uuid",
      email: "web@example.test",
      email_verified: true,
      exp: 4102444800,
      firebase: { sign_in_provider: "password" },
    };
    async function asWeb<T>(
      changes: Record<string, unknown>,
      fn: () => Promise<T>,
    ) {
      await pg.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({ ...token, ...changes }),
      ]);
      await pg.exec("set role authenticated");
      try {
        return await fn();
      } finally {
        await pg.exec("reset role; reset request.jwt.claims");
      }
    }
    const provision = async (
      role: string | null = null,
      proof: string | null = null,
    ) =>
      (
        await pg.query<{ value: { state: string; id: string } }>(
          "select public.firebase_account($1,'New account',$2) as value",
          [role, proof],
        )
      ).rows[0].value;
    const account = async () =>
      (
        await pg.query<{ id: string | null }>(
          "select public.current_account_id() as id",
        )
      ).rows[0].id;
    await t.test(
      "Firebase issuance, expiry and verification gate provisioning even for UUID-shaped subjects",
      async () => {
        for (const invalid of [
          { iss: "https://securetoken.google.com/other" },
          { aud: "other" },
          { email_verified: false },
          { exp: 1 },
          { role: "anon" },
          { firebase: { sign_in_provider: "anonymous" } },
        ]) {
          await asWeb({ sub: id(9), ...invalid }, async () => {
            assert.equal(await account(), null);
            await assert.rejects(provision("WORKER"), /Verified Firebase/);
          });
        }
      },
    );
    await t.test(
      "First sign-in creates exactly one company, ignores metadata and repeats safely",
      async () => {
        await asWeb({ user_metadata: { role: "ADMIN" } }, async () => {
          assert.equal((await provision()).state, "onboard");
          await assert.rejects(provision("ADMIN"), /valid account/);
          const created = await provision("COMPANY");
          assert.equal(created.state, "created");
          assert.equal(await account(), created.id);
          assert.equal((await provision("WORKER")).id, created.id);
          assert.deepEqual(
            (await pg.query("select role from public.accounts")).rows,
            [{ role: "COMPANY" }],
          );
          assert.equal(
            (await pg.query("select * from public.organization_members")).rows
              .length,
            1,
          );
          await assert.rejects(
            pg.query("select * from private.identities"),
            /permission denied/,
          );
          await assert.rejects(
            pg.query('select public.run_command(\'{"op":"admin_stats"}\')'),
            /administrator/i,
          );
          await assert.rejects(
            pg.query("select public.prepare_link('other')"),
            /original account/,
          );
          await pg.query(
            "insert into storage.objects(bucket_id,name) values('documents',$1)",
            [created.id + "/file.pdf"],
          );
          await assert.rejects(
            pg.query(
              "insert into storage.objects(bucket_id,name) values('documents',$1)",
              [id(4) + "/bad.pdf"],
            ),
            /row-level security/,
          );
        });
        await asWeb({ sub: "someone-else" }, async () => {
          assert.equal((await provision("VENDOR")).state, "conflict");
          assert.equal(await account(), null);
          assert.equal(
            (await pg.query("select * from storage.objects")).rows.length,
            0,
          );
        });
        await assert.rejects(
          pg.query(
            "insert into auth.users(id,raw_user_meta_data,email) values($1,$2,$3)",
            [id(89), { role: "WORKER" }, token.email],
          ),
          /duplicate key/,
        );
      },
    );
    await t.test(
      "Verified email alone cannot link. Both identities keep the legacy UUID, role and private documents",
      async () => {
        const legacy = {
          email: "legacy@example.test",
          sub: "google-linked",
          firebase: { sign_in_provider: "google.com" },
        };
        await pg.query("update auth.users set email=$1 where id=$2", [
          legacy.email,
          id(4),
        ]);
        await asWeb(legacy, async () =>
          assert.equal((await provision("VENDOR")).state, "conflict"),
        );
        await pg.query(
          "update auth.users set email_confirmed_at=now() where id=$1",
          [id(4)],
        );
        await asWeb(legacy, async () => {
          assert.equal((await provision("VENDOR")).state, "link");
          await assert.rejects(
            provision("VENDOR", id(4)),
            /Invalid link proof/,
          );
        });
        const proof = (await asUser(
          4,
          async () =>
            (
              await pg.query<{ proof: string }>(
                "select public.prepare_link($1) proof",
                [legacy.sub],
              )
            ).rows[0].proof,
        )) as string;
        await asWeb({ ...legacy, sub: "different" }, async () =>
          assert.rejects(provision(null, proof), /Invalid link proof/),
        );
        await asWeb(legacy, async () => {
          assert.equal((await provision("VENDOR", proof)).id, id(4));
          assert.equal(await account(), id(4));
          assert.deepEqual((await pg.query("select role from accounts")).rows, [
            { role: "WORKER" },
          ]);
          assert.equal(
            (await pg.query("select * from storage.objects")).rows.length,
            1,
          );
          await pg.query("select public.run_command($1)", [
            { op: "read_notifications" },
          ]);
        });
        await asUser(4, async () => assert.equal(await account(), id(4)));
        await pg.query("update accounts set suspended=true where id=$1", [
          id(4),
        ]);
        await asWeb(legacy, async () => {
          assert.equal(await account(), null);
          await assert.rejects(provision(), /suspended/);
          assert.equal(
            (await pg.query("select * from storage.objects")).rows.length,
            0,
          );
        });
      },
    );
    await t.test(
      "Amendment, competing demand, partial fulfilment and cancellation",
      async () => {
        await pg.exec("delete from private.rate_limits");
        await pg.query("update accounts set suspended=false where id=$1", [
          id(4),
        ]);
        const schedule = {
          start_date: "2098-08-01",
          end_date: "2098-09-05",
          deadline: "2098-07-31",
        };
        const one = (
          await run(1, {
            ...base,
            ...schedule,
            title: "Commercial installation package",
            publish: false,
          })
        ).id!;
        const two = (
          await run(2, {
            ...base,
            ...schedule,
            title: "Overlapping vendor requirement",
          })
        ).id!;
        const changed = await pg.query<{ updated_at: string }>(
          "select updated_at::text from jobs where id=$1",
          [one],
        );
        const amend = {
          ...base,
          ...schedule,
          op: "edit_requirement",
          id: one,
          updated_at: changed.rows[0].updated_at,
          title: "Postponed installation package",
          address: "Revised private site",
          lines: [
            { role_id: id(202), quantity: 20, min_experience: 3 },
            { role_id: id(213), quantity: 5, min_experience: 3 },
            { role_id: id(214), quantity: 3, min_experience: 3 },
          ],
        };
        await assert.rejects(run(2, amend), /Requirement access denied/);
        await run(1, amend);
        await assert.rejects(run(1, amend), /changed/);
        assert.equal(
          (
            await pg.query<{ address: string }>(
              "select address from job_private where job_id=$1",
              [one],
            )
          ).rows[0].address,
          "Revised private site",
        );
        await run(1, { op: "job_status", id: one, status: "OPEN" });
        const primary = (
          await pg.query<{ id: string }>(
            "select id from job_roles where job_id=$1 and role_id=$2",
            [one, id(202)],
          )
        ).rows[0].id;
        const other = (
          await pg.query<{ id: string }>(
            "select id from job_roles where job_id=$1 and role_id=$2",
            [two, id(202)],
          )
        ).rows[0].id;
        await pg.query("update profiles set team_size=5 where id=$1", [id(3)]);
        const offer = (job: string, line: string) => ({
          ...proposal,
          job_id: job,
          start_date: schedule.start_date,
          items: [{ job_role_id: line, quantity: 4 }],
        });
        const a = (await run(3, offer(one, primary))).id!;
        const b = (await run(3, offer(two, other))).id!;
        const accept = (id: string) => ({
          op: "submission_status",
          kind: "proposal",
          status: "ACCEPTED",
          id,
        });
        const selection = (await run(1, accept(a))).id!;
        await assert.rejects(run(2, accept(b)), /available capacity/);
        assert.equal(
          (
            await pg.query<{ filled: number }>(
              "select filled from job_roles where id=$1",
              [other],
            )
          ).rows[0].filled,
          0,
        );
        assert.equal(
          (
            await pg.query<{ status: string }>(
              "select status from proposals where id=$1",
              [b],
            )
          ).rows[0].status,
          "SUBMITTED",
        );
        const workerA = (
          await run(4, {
            ...app,
            job_id: one,
            job_role_id: primary,
            start_date: schedule.start_date,
          })
        ).id!;
        const workerB = (
          await run(4, {
            ...app,
            job_id: two,
            job_role_id: other,
            start_date: schedule.start_date,
          })
        ).id!;
        const selectWorker = (id: string) => ({
          op: "submission_status",
          kind: "application",
          status: "SELECTED",
          id,
        });
        const workerDeployment = (await run(1, selectWorker(workerA))).id!;
        await assert.rejects(
          run(2, selectWorker(workerB)),
          /available capacity/,
        );
        await assert.rejects(
          run(2, { op: "release_selection", id: selection }),
          /access denied/,
        );
        await run(3, { op: "release_selection", id: selection });
        await run(3, { op: "release_selection", id: selection });
        const otherSelection = (await run(2, accept(b))).id!;
        await run(2, { op: "release_selection", id: otherSelection });
        await run(2, { op: "job_status", id: two, status: "CANCELLED" });
        assert.equal(
          (
            await pg.query<{ status: string }>(
              "select status from applications where id=$1",
              [workerB],
            )
          ).rows[0].status,
          "REJECTED",
        );
        await run(1, {
          op: "deployment",
          id: workerDeployment,
          status: "CONFIRMED",
        });
        assert.equal(
          (
            await pg.query<{ status: string }>(
              "select status from jobs where id=$1",
              [one],
            )
          ).rows[0].status,
          "OPEN",
        );
        await run(5, {
          ...app,
          job_id: one,
          job_role_id: primary,
          start_date: schedule.start_date,
        });
        await assert.rejects(
          run(4, { op: "release_selection", id: workerDeployment }),
          /unconfirmed/,
        );
        await run(1, {
          op: "deployment",
          id: workerDeployment,
          status: "COMPLETED",
        });
        await run(1, { op: "job_status", id: one, status: "COMPLETED" });
        await asUser(3, async () =>
          assert.equal(
            (await pg.query("select * from job_private where job_id=$1", [one]))
              .rows.length,
            0,
          ),
        );
        // Restore this fixture profile for the older, independent scenarios.
        await pg.query("update profiles set team_size=0 where id=$1", [id(3)]);
      },
    );

    await t.test(
      "Fill 20 technicians, five supervisors and three commissioning slots across three parties",
      async () => {
        await pg.query("update accounts set suspended=false where id=$1", [
          id(6),
        ]);
        await pg.query("update profiles set team_size=30 where id in ($1,$2)", [
          id(3),
          id(6),
        ]);
        const dates = {
          start_date: "2098-11-15",
          end_date: "2099-01-09",
          deadline: "2098-11-14",
        };
        const counts = [20, 5, 3];
        const roles = [id(202), id(215), id(207)];
        const job = (
          await run(1, {
            ...base,
            ...dates,
            title: "Installation and commissioning manpower package",
            lines: roles.map((role_id, i) => ({
              role_id,
              quantity: counts[i],
              min_experience: 0,
            })),
          })
        ).id!;
        const { rows } = await pg.query<{
          id: string;
          role_id: string;
          quantity: number;
        }>("select id,role_id,quantity from job_roles where job_id=$1", [job]);
        const lines = roles.map((role) =>
          rows.find((l) => l.role_id === role)!,
        );
        const quote = async (vendor: number, quantities: number[]) =>
          await run(vendor, {
            ...proposal,
            job_id: job,
            start_date: dates.start_date,
            items: quantities.flatMap((quantity, i) =>
              quantity ? [{ job_role_id: lines[i].id, quantity }] : [],
            ),
          });
        const a = await quote(3, [15, 5, 3]);
        const b = await quote(6, [4, 0, 0]);
        const c = await run(5, {
          ...app,
          job_id: job,
          job_role_id: lines[0].id,
          start_date: dates.start_date,
        });
        const overflow = await run(4, {
          ...app,
          job_id: job,
          job_role_id: lines[0].id,
          start_date: dates.start_date,
        });
        for (const offer of [a, b])
          await run(1, {
            op: "submission_status",
            kind: "proposal",
            status: "ACCEPTED",
            id: offer.id,
          });
        await run(1, {
          op: "submission_status",
          kind: "application",
          status: "SELECTED",
          id: c.id,
        });
        await assert.rejects(
          run(1, {
            op: "submission_status",
            kind: "application",
            status: "SELECTED",
            id: overflow.id,
          }),
          /unavailable|remaining/,
        );
        const fulfilled = await pg.query<{ filled: number; quantity: number }>(
          "select filled,quantity from job_roles where job_id=$1",
          [job],
        );
        assert.equal(fulfilled.rows.length, 3);
        assert.equal(
          fulfilled.rows.reduce((sum, row) => sum + row.filled, 0),
          28,
        );
        assert.ok(fulfilled.rows.every((row) => row.filled === row.quantity));
        assert.equal(
          (
            await pg.query<{ status: string }>(
              "select status from jobs where id=$1",
              [job],
            )
          ).rows[0].status,
          "FILLED",
        );
      },
    );

    await t.test(
      "A released selection does not block automatic completion or inflate counters",
      async () => {
        const schedule = {
          start_date: "2099-02-01",
          end_date: "2099-02-25",
          deadline: "2099-01-31",
        };
        const job = (
          await run(1, {
            ...base,
            ...schedule,
            title: "Replacement installation assignment",
            lines: [{ role_id: id(202), quantity: 1, min_experience: 0 }],
          })
        ).id;
        const line = (
          await pg.query<{ id: string }>(
            "select id from job_roles where job_id=$1",
            [job],
          )
        ).rows[0].id;
        const submissions = [];
        for (const worker of [4, 5])
          submissions.push(
            (
              await run(worker, {
                ...app,
                job_id: job,
                job_role_id: line,
                start_date: schedule.start_date,
              })
            ).id,
          );
        const select = (id: string | undefined) =>
          run(1, {
            op: "submission_status",
            kind: "application",
            id,
            status: "SELECTED",
          });
        const old = await select(submissions[0]);
        await run(4, { op: "release_selection", id: old.id });
        await run(1, { op: "job_status", id: job, status: "OPEN" });
        const replacement = await select(submissions[1]);
        const countCompleted = async () =>
          (
            await pg.query<{ completed_count: number }>(
              "select completed_count from profiles where id=$1",
              [id(1)],
            )
          ).rows[0].completed_count;
        const before = await countCompleted();
        await run(1, {
          op: "deployment",
          id: replacement.id,
          status: "CONFIRMED",
        });
        await run(1, {
          op: "deployment",
          id: replacement.id,
          status: "COMPLETED",
        });
        assert.equal(
          (
            await pg.query<{ status: string }>(
              "select status from jobs where id=$1",
              [job],
            )
          ).rows[0].status,
          "COMPLETED",
        );
        assert.equal(await countCompleted(), before + 1);
        assert.deepEqual(
          (
            await pg.query<{ status: string }>(
              "select status from deployments where job_id=$1 order by status",
              [job],
            )
          ).rows.map((row) => row.status),
          ["CANCELLED", "COMPLETED"],
        );
      },
    );

    await t.test(
      "Request retries and moderation holds cannot duplicate or bypass actions",
      async () => {
        const request_id = randomUUID();
        const input = { ...base, title: "Requirement to moderate", request_id };
        const first = (await run(2, input)).id!;
        assert.equal((await run(2, input)).id, first);
        await assert.rejects(
          run(2, { ...input, title: "Changed operation" }),
          /different operation/,
        );
        await run(9, { op: "moderate", action: "close_job", id: first });
        await assert.rejects(
          run(2, { op: "job_status", id: first, status: "OPEN" }),
          /moderator/,
        );
        await assert.rejects(
          run(2, { op: "restore_requirement", id: first }),
          /Unknown operation/,
        );
        await run(9, { op: "restore_requirement", id: first });
        await run(2, { op: "job_status", id: first, status: "OPEN" });
        await asUser(2, async () =>
          assert.equal(
            (
              await pg.query(
                "select * from moderation_history where target_id=$1",
                [first],
              )
            ).rows.length,
            0,
          ),
        );
        await asUser(9, async () =>
          assert.equal(
            (
              await pg.query(
                "select * from moderation_history where target_id=$1",
                [first],
              )
            ).rows.length,
            2,
          ),
        );
        await removeFixtureJob(first);
      },
    );
  } finally {
    await pg.close();
  }
});
