import Link from "next/link";
import {
  getManpowerListings,
  getMarketplaceJobs,
  getProfiles,
  getRecentViews,
  getSavedSearches,
  getVisibleJob,
  requireUser,
} from "@/lib/data";
import { db } from "@/lib/supabase/server";
import { date, label, type SavedSearch } from "@/lib/domain";
import { PageTitle, Empty, Badge } from "@/components/ui";
import { JobCard } from "@/components/job-card";
import { CommandButton } from "@/components/action-form";

function buildSearchUrl(search: SavedSearch): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(search.filters ?? {})) {
    if (v === undefined || v === null || v === "" || v === false) continue;
    if (Array.isArray(v)) {
      if (v.length) params.set(k, v.map(String).join(","));
    } else if (v === true) {
      const keyMap: Record<string, string> = {
        urgentOnly: "urgent",
        recentOnly: "recent",
        verifiedOnly: "verified",
        travelOnly: "travel",
      };
      params.set(keyMap[k] ?? k, "1");
    } else {
      params.set(k, String(v));
    }
  }
  const base =
    search.target === "requirements"
      ? "/requirements"
      : search.target === "manpower"
        ? "/manpower"
        : search.target === "workers"
          ? "/workers"
          : "/vendors";
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export default async function SavedPage() {
  const user = await requireUser();
  const client = await db();

  const [savedJobsRes, savedSearches, recentViews, allProfiles, allListings, openJobs] =
    await Promise.all([
      ["WORKER", "VENDOR"].includes(user.role)
        ? client.from("saved_jobs").select("job_id")
        : Promise.resolve({ data: [] as { job_id: string }[], error: null }),
      getSavedSearches(),
      getRecentViews(),
      getProfiles(),
      getManpowerListings(),
      user.role !== "COMPANY" ? getMarketplaceJobs() : Promise.resolve([]),
    ]);
  if (savedJobsRes.error) throw new Error(savedJobsRes.error.message);

  const savedJobs = (
    await Promise.all(
      (savedJobsRes.data ?? []).map((r) => getVisibleJob(r.job_id)),
    )
  ).filter((j) => j !== null);

  const profileMap = new Map(allProfiles.map((p) => [p.id, p]));
  const listingMap = new Map(allListings.map((l) => [l.id, l]));
  const jobMap = new Map(openJobs.map((j) => [j.id, j]));

  // Resolve recently viewed titles & hrefs safely
  const resolvedViews = (
    await Promise.all(
      recentViews.map(async (v) => {
        if (v.entity_type === "worker" || v.entity_type === "vendor") {
          const p = profileMap.get(v.entity_id);
          if (!p) return null;
          return {
            ...v,
            title: p.name,
            subtitle: `${p.primary_role} · ${p.city}`,
            href: `/profiles/${p.id}`,
          };
        }
        if (v.entity_type === "manpower") {
          const l = listingMap.get(v.entity_id);
          if (!l) return null;
          return {
            ...v,
            title: l.title,
            subtitle: `${l.profiles.name} · ${l.city}`,
            href: `/manpower/${l.id}`,
          };
        }
        const j = jobMap.get(v.entity_id) ?? (await getVisibleJob(v.entity_id));
        if (!j) return null;
        return {
          ...v,
          title: j.title,
          subtitle: `${j.city} · ${label(j.status)}`,
          href: `/requirements/${j.id}`,
        };
      }),
    )
  ).filter((x) => x !== null);

  // Count new records published since each saved search's last_checked_at
  const newCountFor = (s: SavedSearch) => {
    if (s.target === "requirements") {
      return openJobs.filter((j) => j.created_at > s.last_checked_at).length;
    }
    if (s.target === "manpower") {
      return allListings.filter((l) => l.created_at > s.last_checked_at).length;
    }
    return 0;
  };

  return (
    <>
      <PageTitle
        eyebrow="Personal discovery hub"
        title="Saved searches, history & bookmarks"
        description="Reopen saved searches with new-listing alerts, revisit recently viewed records privately, and manage saved requirements."
      />

      {/* Saved Searches */}
      <section className="panel" style={{ marginBottom: 24 }}>
        <div className="section-heading">
          <div>
            <h2>Saved searches</h2>
            <p>Save filter sets from any marketplace page to reopen them quickly.</p>
          </div>
        </div>
        {!savedSearches.length ? (
          <p>
            <small>
              No saved searches yet. Use &ldquo;Save current search&rdquo; on{" "}
              <Link href="/manpower">Browse manpower</Link>,{" "}
              <Link href="/workers">Workers</Link>,{" "}
              <Link href="/vendors">Vendors</Link>
              {user.role !== "COMPANY" && (
                <>
                  {" "}
                  or <Link href="/requirements">Find work</Link>
                </>
              )}
              .
            </small>
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Directory</th>
                  <th>New since last check</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {savedSearches.map((s) => {
                  const newCount = newCountFor(s);
                  return (
                    <tr key={s.id}>
                      <td>
                        <strong>{s.name}</strong>
                        <small style={{ display: "block" }}>
                          Checked {date(s.last_checked_at)}
                        </small>
                      </td>
                      <td>
                        <Badge>{label(s.target)}</Badge>
                      </td>
                      <td>
                        {newCount > 0 ? (
                          <Badge tone="orange">{newCount} new</Badge>
                        ) : (
                          <small>Up to date</small>
                        )}
                      </td>
                      <td>
                        <div className="actions">
                          <Link
                            className="button small"
                            href={buildSearchUrl(s)}
                          >
                            Open search
                          </Link>
                          <CommandButton
                            op="delete_saved_search"
                            values={{ id: s.id }}
                            label="Delete"
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recently Viewed (Strictly Private) */}
      <section className="panel" style={{ marginBottom: 24 }}>
        <div className="section-heading">
          <div>
            <h2>Recently viewed (private to you)</h2>
            <p>
              Your browsing history is strictly private and never shared with
              other marketplace participants.
            </p>
          </div>
          {resolvedViews.length > 0 && (
            <CommandButton
              op="clear_recent_views"
              values={{}}
              label="Clear history"
              confirm="Clear your private recently viewed history?"
            />
          )}
        </div>
        {!resolvedViews.length ? (
          <p>
            <small>
              Profiles, requirements and manpower listings you inspect will
              appear here automatically.
            </small>
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Record</th>
                  <th>Type</th>
                  <th>Viewed</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {resolvedViews.slice(0, 20).map((v) => (
                  <tr key={v.id}>
                    <td>
                      <Link href={v.href}>
                        <strong>{v.title}</strong>
                      </Link>
                      <small style={{ display: "block" }}>{v.subtitle}</small>
                    </td>
                    <td>
                      <Badge>{label(v.entity_type)}</Badge>
                    </td>
                    <td>{date(v.viewed_at)}</td>
                    <td>
                      <Link className="button secondary small" href={v.href}>
                        Revisit
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Bookmarked Requirements (Workers & Vendors) */}
      {["WORKER", "VENDOR"].includes(user.role) && (
        <section>
          <h2>Saved requirements</h2>
          {savedJobs.length ? (
            <div className="job-grid">
              {savedJobs.map((j) => (
                <div key={j.id}>
                  <JobCard job={j} />
                  <CommandButton
                    op="save"
                    values={{ id: j.id, remove: true }}
                    label="Remove bookmark"
                  />
                </div>
              ))}
            </div>
          ) : (
            <Empty
              title="No saved requirements"
              body="Save a requirement from its detail page to find it here later."
              href="/requirements"
              action="Browse requirements"
            />
          )}
        </section>
      )}
    </>
  );
}
