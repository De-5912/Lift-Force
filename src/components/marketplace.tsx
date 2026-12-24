"use client";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import {
  label,
  rateBases,
  type AvailabilityBlock,
  type Job,
  type Profile,
  type SavedSearch,
  type Taxon,
} from "@/lib/domain";
import { locationOptions } from "@/lib/locations";
import { durationRanges, matchesDuration } from "@/lib/duration";
import { addDays, isUrgencyActive, matchProfileToJob } from "@/lib/matching";
import { JobCard } from "./job-card";
import { Empty, Field } from "./ui";
import { SavedSearchBar } from "./saved-search-bar";

const PAGE_SIZE = 12;

export function Marketplace({
  jobs,
  taxonomy,
  profile,
  availabilityBlocks = [],
  savedSearches = [],
  initialFilters = {},
}: {
  jobs: Job[];
  taxonomy: { roles: Taxon[]; categories: Taxon[] };
  profile?: Profile;
  availabilityBlocks?: AvailabilityBlock[];
  savedSearches?: SavedSearch[];
  initialFilters?: Record<string, string>;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [q, setQ] = useState(initialFilters.q ?? ""),
    [city, setCity] = useState(initialFilters.city ?? ""),
    [state, setState] = useState(initialFilters.state ?? ""),
    [maxBudget, setMaxBudget] = useState(initialFilters.maxBudget ?? ""),
    [category, setCategory] = useState(initialFilters.category ?? ""),
    [kind, setKind] = useState(initialFilters.kind ?? ""),
    [stay, setStay] = useState(initialFilters.stay === "1"),
    [verified, setVerified] = useState(initialFilters.verified === "1"),
    [food, setFood] = useState(initialFilters.food === "1"),
    [travel, setTravel] = useState(initialFilters.travel === "1"),
    [urgentOnly, setUrgentOnly] = useState(initialFilters.urgent === "1"),
    [recentOnly, setRecentOnly] = useState(initialFilters.recent === "1"),
    [sort, setSort] = useState(initialFilters.sort ?? (profile ? "match" : "newest")),
    [roles, setRoles] = useState<string[]>(
      initialFilters.roles
        ? initialFilters.roles.split(",").filter(Boolean)
        : initialFilters.role
          ? [initialFilters.role]
          : [],
    ),
    [experience, setExperience] = useState(initialFilters.experience ?? ""),
    [budget, setBudget] = useState(initialFilters.budget ?? ""),
    [start, setStart] = useState(initialFilters.start ?? ""),
    [duration, setDuration] = useState(initialFilters.duration ?? ""),
    [basis, setBasis] = useState(initialFilters.basis ?? ""),
    [page, setPage] = useState(1);

  // Sync active filters to URL so Back navigation preserves user filters
  useEffect(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (city) params.set("city", city);
    if (state) params.set("state", state);
    if (category) params.set("category", category);
    if (roles.length) params.set("roles", roles.join(","));
    if (kind) params.set("kind", kind);
    if (experience) params.set("experience", experience);
    if (budget) params.set("budget", budget);
    if (maxBudget) params.set("maxBudget", maxBudget);
    if (start) params.set("start", start);
    if (duration) params.set("duration", duration);
    if (basis) params.set("basis", basis);
    if (stay) params.set("stay", "1");
    if (food) params.set("food", "1");
    if (travel) params.set("travel", "1");
    if (verified) params.set("verified", "1");
    if (urgentOnly) params.set("urgent", "1");
    if (recentOnly) params.set("recent", "1");
    if (sort && sort !== "newest") params.set("sort", sort);
    const qs = params.toString();
    const next = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", next);
  }, [
    q,
    city,
    state,
    category,
    roles,
    kind,
    experience,
    budget,
    maxBudget,
    start,
    duration,
    basis,
    stay,
    food,
    travel,
    verified,
    urgentOnly,
    recentOnly,
    sort,
  ]);

  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const sevenDaysAgo = `${addDays(today, -7)}T00:00:00.000Z`;
  const matchMap = new Map(
    profile
      ? jobs.map((j) => [
          j.id,
          matchProfileToJob(profile, j, availabilityBlocks),
        ])
      : [],
  );

  const filtered = jobs
    .filter(
      (j) =>
        `${j.title} ${j.description} ${j.city} ${j.state} ${j.categories.name} ${j.job_skills?.map((s) => s.skills.name).join(" ")}`
          .toLowerCase()
          .includes(q.toLowerCase()) &&
        (!city || j.city === city) &&
        (!state || j.state === state) &&
        (!maxBudget || j.min_rate <= Number(maxBudget)) &&
        (!category || j.category_id === category) &&
        (!kind || (kind === "individual" ? j.individuals : j.vendors)) &&
        (!stay || j.accommodation === "YES") &&
        (!verified || j.profiles.verified) &&
        (!food || j.food === "YES") &&
        (!travel || j.travel === "YES") &&
        (!urgentOnly || isUrgencyActive(j)) &&
        (!recentOnly || j.created_at >= sevenDaysAgo) &&
        (!roles.length || j.job_roles.some((r) => roles.includes(r.role_id))) &&
        (!experience ||
          j.job_roles.some((r) => r.min_experience <= Number(experience))) &&
        (!budget || j.max_rate >= Number(budget)) &&
        (!start || j.start_date >= start) &&
        matchesDuration(j, duration) &&
        (!basis || j.rate_basis === basis),
    )
    .sort((a, b) =>
      sort === "match"
        ? (matchMap.get(b.id)?.score ?? 0) - (matchMap.get(a.id)?.score ?? 0)
        : sort === "urgent"
          ? Number(isUrgencyActive(b)) - Number(isUrgencyActive(a)) ||
            a.start_date.localeCompare(b.start_date)
          : sort === "highest"
            ? b.max_rate - a.max_rate
            : sort === "lowest"
              ? a.min_rate - b.min_rate
              : sort === "start"
                ? a.start_date.localeCompare(b.start_date)
                : sort === "oldest"
                  ? a.created_at.localeCompare(b.created_at)
                  : b.created_at.localeCompare(a.created_at),
    );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );
  const locations = locationOptions(jobs, state);

  const currentFilters = {
    q,
    city,
    state,
    category,
    roles,
    kind,
    experience,
    budget,
    maxBudget,
    start,
    duration,
    basis,
    stay,
    food,
    travel,
    verified,
    urgentOnly,
    recentOnly,
    sort,
  };

  const applySaved = (f: Record<string, unknown>) => {
    setQ(String(f.q ?? ""));
    setCity(String(f.city ?? ""));
    setState(String(f.state ?? ""));
    setCategory(String(f.category ?? ""));
    setRoles(Array.isArray(f.roles) ? f.roles.map(String) : []);
    setKind(String(f.kind ?? ""));
    setExperience(String(f.experience ?? ""));
    setBudget(String(f.budget ?? ""));
    setMaxBudget(String(f.maxBudget ?? ""));
    setStart(String(f.start ?? ""));
    setDuration(String(f.duration ?? ""));
    setBasis(String(f.basis ?? ""));
    setStay(Boolean(f.stay));
    setFood(Boolean(f.food));
    setTravel(Boolean(f.travel));
    setVerified(Boolean(f.verified));
    setUrgentOnly(Boolean(f.urgentOnly));
    setRecentOnly(Boolean(f.recentOnly));
    setSort(String(f.sort ?? "newest"));
    setPage(1);
  };

  const clearAll = () => {
    setQ("");
    setCity("");
    setState("");
    setMaxBudget("");
    setCategory("");
    setKind("");
    setStay(false);
    setVerified(false);
    setFood(false);
    setTravel(false);
    setUrgentOnly(false);
    setRecentOnly(false);
    setRoles([]);
    setExperience("");
    setBudget("");
    setStart("");
    setDuration("");
    setBasis("");
    setPage(1);
  };

  return (
    <>
      <SavedSearchBar
        target="requirements"
        savedSearches={savedSearches}
        currentFilters={currentFilters}
        onApply={applySaved}
        canSave={Boolean(profile)}
      />
      <div className="search-bar">
        <div className="search-wrap">
          <Search size={18} />
          <input
            className="search-input"
            aria-label="Search requirements"
            placeholder="Search by work, skill, city or state…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>
      <button
        className="button secondary mobile-filter-toggle"
        aria-expanded={filtersOpen}
        aria-controls="requirement-filters"
        onClick={() => setFiltersOpen(!filtersOpen)}
      >
        {filtersOpen ? "Hide filters" : "Filter requirements"}
      </button>
      <div className="market-layout">
        <aside
          id="requirement-filters"
          className={`filter-panel ${filtersOpen ? "filters-open" : ""}`}
        >
          <h2>Filter requirements</h2>
          <div className="filter-fields">
            <Field label="City">
              <select
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All cities</option>
                {locations.cities.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </Field>
            <Field label="Work category">
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All work categories</option>
                {taxonomy.categories.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="State">
              <select
                value={state}
                onChange={(e) => {
                  setState(e.target.value);
                  setCity("");
                  setPage(1);
                }}
              >
                <option value="">All states</option>
                {locations.states.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
            <Field label="Worker role">
              <select
                value={roles.length === 1 ? roles[0] : ""}
                onChange={(e) => {
                  const v = e.target.value;
                  setRoles(v ? [v] : []);
                  setPage(1);
                }}
              >
                <option value="">Any role</option>
                {taxonomy.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Multi-role selection">
              <div className="role-chip-list">
                {taxonomy.roles.map((r) => {
                  const active = roles.includes(r.id);
                  return (
                    <label
                      key={r.id}
                      className="check"
                      style={{ marginBottom: 4, fontSize: "0.82rem" }}
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={(e) => {
                          setRoles((prev) =>
                            e.target.checked
                              ? [...prev, r.id]
                              : prev.filter((id) => id !== r.id),
                          );
                          setPage(1);
                        }}
                      />
                      {r.name}
                    </label>
                  );
                })}
              </div>
            </Field>
            <Field label="Applying as">
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Worker or vendor</option>
                <option value="individual">Individual worker</option>
                <option value="vendor">Manpower vendor</option>
              </select>
            </Field>
            <Field label="Your experience (years)">
              <input
                type="number"
                min="0"
                max="60"
                value={experience}
                onChange={(e) => {
                  setExperience(e.target.value);
                  setPage(1);
                }}
                placeholder="Any experience"
              />
            </Field>
            <Field label="Minimum budget (₹)">
              <input
                type="number"
                min="0"
                value={budget}
                onChange={(e) => {
                  setBudget(e.target.value);
                  setPage(1);
                }}
                placeholder="Any budget"
              />
            </Field>
            <Field label="Starting on or after">
              <input
                type="date"
                value={start}
                onChange={(e) => {
                  setStart(e.target.value);
                  setPage(1);
                }}
              />
            </Field>
            <Field label="Maximum budget (₹)">
              <input
                type="number"
                min="0"
                value={maxBudget}
                onChange={(e) => {
                  setMaxBudget(e.target.value);
                  setPage(1);
                }}
                placeholder="No maximum"
              />
            </Field>
            <Field label="Duration">
              <select
                value={duration}
                onChange={(e) => {
                  setDuration(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Any duration</option>
                {durationRanges.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Rate basis">
              <select
                value={basis}
                onChange={(e) => {
                  setBasis(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Any basis</option>
                {rateBases.map((d) => (
                  <option key={d} value={d}>
                    {label(d)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {(
            [
              ["Urgent mobilization only", urgentOnly, setUrgentOnly],
              ["Newly published (last 7 days)", recentOnly, setRecentOnly],
              ["Accommodation provided", stay, setStay],
              ["Food provided", food, setFood],
              ["Travel provided", travel, setTravel],
              ["Reviewed companies only", verified, setVerified],
            ] as const
          ).map(([name, value, set]) => (
            <label key={name} className="check">
              <input
                type="checkbox"
                checked={value}
                onChange={(e) => {
                  set(e.target.checked);
                  setPage(1);
                }}
              />
              {name}
            </label>
          ))}
          <button className="text-button" onClick={clearAll}>
            Clear filters
          </button>
        </aside>
        <div>
          <div className="results-toolbar">
            <span>
              <strong>{filtered.length}</strong> open requirements
              {totalPages > 1 ? ` · Page ${safePage} of ${totalPages}` : ""}
            </span>
            <label>
              Sort:{" "}
              <select
                aria-label="Sort requirements"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                {profile && (
                  <option value="match">Smart match (skills & location)</option>
                )}
                <option value="urgent">Urgent mobilization first</option>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="start">Start date</option>
                <option value="highest">Highest budget</option>
                <option value="lowest">Lowest budget</option>
              </select>
            </label>
          </div>
          {pageItems.length ? (
            <>
              <div className="job-grid">
                {pageItems.map((j) => (
                  <JobCard key={j.id} job={j} match={matchMap.get(j.id)} />
                ))}
              </div>
              {totalPages > 1 && (
                <div className="actions" style={{ marginTop: 22, justifyContent: "center" }}>
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <small>
                    Page {safePage} of {totalPages}
                  </small>
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          ) : (
            <Empty
              title="No open requirements match your filters"
              body="Try another city, a broader category, or clear your filters."
            />
          )}
        </div>
      </div>
    </>
  );
}
