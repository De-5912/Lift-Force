"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Search, MapPin, ArrowUpRight } from "lucide-react";
import { money, type Profile, type SavedSearch } from "@/lib/domain";
import { Badge, Verified, Empty, Field } from "./ui";
import { Avatar } from "./avatar";
import { SavedSearchBar } from "./saved-search-bar";

const PAGE_SIZE = 12;

export function Directory({
  profiles,
  target = "workers",
  savedSearches = [],
  canSaveSearch = false,
  initialFilters = {},
}: {
  profiles: Profile[];
  target?: "workers" | "vendors";
  savedSearches?: SavedSearch[];
  canSaveSearch?: boolean;
  initialFilters?: Record<string, string>;
}) {
  const [q, setQ] = useState(initialFilters.q ?? "");
  const [city, setCity] = useState(initialFilters.city ?? "");
  const [state, setState] = useState(initialFilters.state ?? "");
  const [skill, setSkill] = useState(initialFilters.skill ?? "");
  const [minExperience, setMinExperience] = useState(
    initialFilters.minExperience ?? "",
  );
  const [maxExperience, setMaxExperience] = useState(
    initialFilters.maxExperience ?? "",
  );
  const [maxRate, setMaxRate] = useState(initialFilters.maxRate ?? "");
  const [verifiedOnly, setVerifiedOnly] = useState(
    initialFilters.verified === "1",
  );
  const [travelOnly, setTravelOnly] = useState(initialFilters.travel === "1");
  const [sort, setSort] = useState(initialFilters.sort ?? "experience");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (city) params.set("city", city);
    if (state) params.set("state", state);
    if (skill) params.set("skill", skill);
    if (minExperience) params.set("minExperience", minExperience);
    if (maxExperience) params.set("maxExperience", maxExperience);
    if (maxRate) params.set("maxRate", maxRate);
    if (verifiedOnly) params.set("verified", "1");
    if (travelOnly) params.set("travel", "1");
    if (sort && sort !== "experience") params.set("sort", sort);
    const qs = params.toString();
    const next = qs
      ? `${window.location.pathname}?${qs}`
      : window.location.pathname;
    window.history.replaceState(null, "", next);
  }, [
    q,
    city,
    state,
    skill,
    minExperience,
    maxExperience,
    maxRate,
    verifiedOnly,
    travelOnly,
    sort,
  ]);

  const states = [...new Set(profiles.map((p) => p.state).filter(Boolean))].sort();
  const cities = [
    ...new Set(
      profiles
        .filter((p) => !state || p.state === state)
        .map((p) => p.city)
        .filter(Boolean),
    ),
  ].sort();
  const skills = [
    ...new Map(
      profiles.flatMap((p) => (p.skills ?? []).map((s) => [s.id, s])),
    ).values(),
  ].sort((a, b) => a.name.localeCompare(b.name));

  const filtered = profiles
    .filter(
      (p) =>
        `${p.name} ${p.city} ${p.state} ${p.primary_role} ${p.bio} ${p.brands ?? ""} ${p.skills?.map((s) => s.name).join(" ")} ${p.supplied_roles?.map((r) => r.name).join(" ")}`
          .toLowerCase()
          .includes(q.toLowerCase()) &&
        (!city || p.city === city) &&
        (!state || p.state === state) &&
        (!skill || p.skills?.some((s) => s.id === skill)) &&
        (!minExperience || p.experience >= Number(minExperience)) &&
        (!maxExperience || p.experience <= Number(maxExperience)) &&
        (!maxRate || p.expected_rate <= Number(maxRate)) &&
        (!verifiedOnly || p.verified) &&
        (!travelOnly || p.travel),
    )
    .sort((a, b) =>
      sort === "rating"
        ? b.rating - a.rating || b.completed_count - a.completed_count
        : sort === "rate_low"
          ? a.expected_rate - b.expected_rate
          : sort === "team"
            ? (b.team_size ?? 0) - (a.team_size ?? 0)
            : b.experience - a.experience,
    );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );
  const compared = profiles.filter((p) => compareIds.includes(p.id));

  const reset = () => {
    setQ("");
    setCity("");
    setState("");
    setSkill("");
    setMinExperience("");
    setMaxExperience("");
    setMaxRate("");
    setVerifiedOnly(false);
    setTravelOnly(false);
    setSort("experience");
    setPage(1);
  };

  return (
    <>
      <SavedSearchBar
        target={target}
        savedSearches={savedSearches}
        currentFilters={{
          q,
          city,
          state,
          skill,
          minExperience,
          maxExperience,
          maxRate,
          verifiedOnly,
          travelOnly,
          sort,
        }}
        onApply={(f) => {
          setQ(String(f.q ?? ""));
          setCity(String(f.city ?? ""));
          setState(String(f.state ?? ""));
          setSkill(String(f.skill ?? ""));
          setMinExperience(String(f.minExperience ?? ""));
          setMaxExperience(String(f.maxExperience ?? ""));
          setMaxRate(String(f.maxRate ?? ""));
          setVerifiedOnly(Boolean(f.verifiedOnly));
          setTravelOnly(Boolean(f.travelOnly));
          setSort(String(f.sort ?? "experience"));
          setPage(1);
        }}
        canSave={canSaveSearch}
      />

      {compared.length > 0 && (
        <section className="panel" style={{ marginBottom: 22 }}>
          <div className="submission-top">
            <h2>
              Compare {compared.length}{" "}
              {target === "vendors" ? "manpower vendors" : "professionals"}
            </h2>
            <button
              type="button"
              className="text-button"
              onClick={() => setCompareIds([])}
            >
              Clear comparison
            </button>
          </div>
          <p>
            Factual side-by-side comparison. Missing fields are displayed as Not
            provided.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Profile</th>
                  <th>Location & travel</th>
                  <th>Experience</th>
                  <th>Expected rate</th>
                  <th>Availability</th>
                  {target === "vendors" && <th>Declared team</th>}
                  <th>Verification & track record</th>
                  <th>Skills</th>
                </tr>
              </thead>
              <tbody>
                {compared.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/profiles/${p.id}`}>
                        <strong>{p.name}</strong>
                      </Link>
                      <small style={{ display: "block" }}>
                        {p.primary_role || "Not provided"}
                      </small>
                    </td>
                    <td>
                      {p.city}, {p.state}
                      <small style={{ display: "block" }}>
                        {p.travel ? "Willing to travel" : "Ask about travel"}
                      </small>
                    </td>
                    <td>{p.experience} years</td>
                    <td>
                      {p.expected_rate > 0
                        ? `${money(p.expected_rate)} / day`
                        : "Not provided"}
                    </td>
                    <td>{p.availability || "Not provided"}</td>
                    {target === "vendors" && (
                      <td>
                        {p.team_size ? `${p.team_size} people` : "Not provided"}
                      </td>
                    )}
                    <td>
                      {p.verified ? "Verified" : "Unverified"} ·{" "}
                      {p.completed_count} completed
                      {p.rating ? ` · ${p.rating}/5` : ""}
                    </td>
                    <td>
                      {p.skills?.length
                        ? p.skills
                            .slice(0, 4)
                            .map((s) => s.name)
                            .join(", ")
                        : "Not provided"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="search-bar">
        <div className="search-wrap">
          <Search size={18} />
          <input
            className="search-input"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            aria-label="Search profiles"
            placeholder="Search by name, skill, brand, specialization or location…"
          />
        </div>
      </div>

      <div className="form-grid" style={{ marginBottom: 14 }}>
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
            {states.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <Field label="City">
          <select
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All cities</option>
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Skill">
          <select
            value={skill}
            onChange={(e) => {
              setSkill(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Any skill</option>
            {skills.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Min experience (years)">
          <input
            type="number"
            min="0"
            max="60"
            value={minExperience}
            onChange={(e) => {
              setMinExperience(e.target.value);
              setPage(1);
            }}
            placeholder="Any"
          />
        </Field>
        <Field label="Max experience (years)">
          <input
            type="number"
            min="0"
            max="60"
            value={maxExperience}
            onChange={(e) => {
              setMaxExperience(e.target.value);
              setPage(1);
            }}
            placeholder="Any"
          />
        </Field>
        <Field label="Max expected rate (₹/day)">
          <input
            type="number"
            min="0"
            value={maxRate}
            onChange={(e) => {
              setMaxRate(e.target.value);
              setPage(1);
            }}
            placeholder="No max"
          />
        </Field>
      </div>

      <div className="results-toolbar" style={{ flexWrap: "wrap", gap: 12 }}>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
          <label className="check" style={{ marginBottom: 0 }}>
            <input
              type="checkbox"
              checked={verifiedOnly}
              onChange={(e) => {
                setVerifiedOnly(e.target.checked);
                setPage(1);
              }}
            />
            Verified only
          </label>
          <label className="check" style={{ marginBottom: 0 }}>
            <input
              type="checkbox"
              checked={travelOnly}
              onChange={(e) => {
                setTravelOnly(e.target.checked);
                setPage(1);
              }}
            />
            Willing to travel
          </label>
          <button type="button" className="text-button" onClick={reset}>
            Reset filters
          </button>
        </div>
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <span>
            <strong>{filtered.length}</strong> profiles
          </span>
          <label>
            Sort:{" "}
            <select
              aria-label="Sort profiles"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="experience">Most experienced</option>
              <option value="rating">Highest rated</option>
              <option value="rate_low">Lowest expected rate</option>
              {target === "vendors" && (
                <option value="team">Largest team size</option>
              )}
            </select>
          </label>
        </div>
      </div>

      <div className="job-grid">
        {pageItems.map((p) => (
          <article className="job-card profile-card" key={p.id}>
            <div className="submission-top" style={{ marginBottom: 10 }}>
              <div className="company-row" style={{ marginBottom: 0 }}>
                <Avatar profile={p} />
                <div>
                  <h3>{p.name}</h3>
                  <small>{p.primary_role}</small>
                  {p.verified && (
                    <div>
                      <Verified />
                    </div>
                  )}
                </div>
              </div>
              <label className="check" style={{ marginBottom: 0, fontSize: "0.78rem" }}>
                <input
                  type="checkbox"
                  checked={compareIds.includes(p.id)}
                  onChange={(e) =>
                    setCompareIds((prev) =>
                      e.target.checked
                        ? [...prev, p.id]
                        : prev.filter((id) => id !== p.id),
                    )
                  }
                />
                Compare
              </label>
            </div>
            <div className="meta-row">
              <MapPin size={15} />
              {p.city}, {p.state}
            </div>
            <p>{p.bio}</p>
            <div className="badges">
              <Badge>{p.experience} years’ experience</Badge>
              <Badge tone="green">
                {p.availability || "Ask about availability"}
              </Badge>
              {p.kind === "VENDOR" && (
                <Badge>{p.team_size ?? 0} team members</Badge>
              )}
            </div>
            <div className="card-footer">
              <div className="rate">
                {money(p.expected_rate)}
                <small>expected / day</small>
              </div>
              <Link href={`/profiles/${p.id}`}>
                View profile <ArrowUpRight size={16} />
              </Link>
            </div>
          </article>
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

      {!filtered.length && (
        <Empty
          title="No profiles match your search"
          body="Try a different city, skill, experience range or reset your filters."
        />
      )}
    </>
  );
}
