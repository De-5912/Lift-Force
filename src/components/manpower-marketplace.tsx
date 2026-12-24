"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import {
  filterManpowerListings,
  label,
  manpowerRateTypes,
  type ManpowerListing,
  type SavedSearch,
  type Taxon,
} from "@/lib/domain";
import { locationOptions } from "@/lib/locations";
import { Empty, Field } from "./ui";
import { ManpowerCard } from "./manpower-card";
import { SavedSearchBar } from "./saved-search-bar";

const PAGE_SIZE = 12;

export function ManpowerMarketplace({
  listings,
  taxonomy,
  savedSearches = [],
  canSaveSearch = false,
  initialFilters = {},
}: {
  listings: ManpowerListing[];
  taxonomy: { roles: Taxon[]; categories: Taxon[]; skills: Taxon[] };
  savedSearches?: SavedSearch[];
  canSaveSearch?: boolean;
  initialFilters?: Record<string, string>;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [keyword, setKeyword] = useState(initialFilters.keyword ?? "");
  const [city, setCity] = useState(initialFilters.city ?? "");
  const [state, setState] = useState(initialFilters.state ?? "");
  const [role, setRole] = useState(initialFilters.role ?? "");
  const [category, setCategory] = useState(initialFilters.category ?? "");
  const [skill, setSkill] = useState(initialFilters.skill ?? "");
  const [minimumQuantity, setMinimumQuantity] = useState(
    initialFilters.minimumQuantity ?? "",
  );
  const [availableBy, setAvailableBy] = useState(
    initialFilters.availableBy ?? "",
  );
  const [willingToTravel, setWillingToTravel] = useState(
    initialFilters.willingToTravel === "1",
  );
  const [rateType, setRateType] = useState(initialFilters.rateType ?? "");
  const [verified, setVerified] = useState(initialFilters.verified === "1");
  const [sort, setSort] = useState<"newest" | "availability" | "capacity">(
    (initialFilters.sort as "newest" | "availability" | "capacity") || "newest",
  );
  const [page, setPage] = useState(1);

  useEffect(() => {
    const params = new URLSearchParams();
    if (keyword) params.set("keyword", keyword);
    if (city) params.set("city", city);
    if (state) params.set("state", state);
    if (role) params.set("role", role);
    if (category) params.set("category", category);
    if (skill) params.set("skill", skill);
    if (minimumQuantity) params.set("minimumQuantity", minimumQuantity);
    if (availableBy) params.set("availableBy", availableBy);
    if (willingToTravel) params.set("willingToTravel", "1");
    if (rateType) params.set("rateType", rateType);
    if (verified) params.set("verified", "1");
    if (sort && sort !== "newest") params.set("sort", sort);
    const qs = params.toString();
    const next = qs
      ? `${window.location.pathname}?${qs}`
      : window.location.pathname;
    window.history.replaceState(null, "", next);
  }, [
    keyword,
    city,
    state,
    role,
    category,
    skill,
    minimumQuantity,
    availableBy,
    willingToTravel,
    rateType,
    verified,
    sort,
  ]);

  const locations = locationOptions(listings, state);
  const filtered = filterManpowerListings(listings, {
    keyword,
    city,
    state,
    role,
    category,
    skill,
    minimumQuantity: minimumQuantity ? Number(minimumQuantity) : undefined,
    availableBy,
    willingToTravel,
    rateType,
    verified,
    sort,
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const clear = () => {
    setKeyword("");
    setCity("");
    setState("");
    setRole("");
    setCategory("");
    setSkill("");
    setMinimumQuantity("");
    setAvailableBy("");
    setWillingToTravel(false);
    setRateType("");
    setVerified(false);
    setPage(1);
  };

  return (
    <>
      <SavedSearchBar
        target="manpower"
        savedSearches={savedSearches}
        currentFilters={{
          keyword,
          city,
          state,
          role,
          category,
          skill,
          minimumQuantity,
          availableBy,
          willingToTravel,
          rateType,
          verified,
          sort,
        }}
        onApply={(f) => {
          setKeyword(String(f.keyword ?? ""));
          setCity(String(f.city ?? ""));
          setState(String(f.state ?? ""));
          setRole(String(f.role ?? ""));
          setCategory(String(f.category ?? ""));
          setSkill(String(f.skill ?? ""));
          setMinimumQuantity(String(f.minimumQuantity ?? ""));
          setAvailableBy(String(f.availableBy ?? ""));
          setWillingToTravel(Boolean(f.willingToTravel));
          setRateType(String(f.rateType ?? ""));
          setVerified(Boolean(f.verified));
          setSort(
            (f.sort as "newest" | "availability" | "capacity") || "newest",
          );
          setPage(1);
        }}
        canSave={canSaveSearch}
      />
      <div className="search-bar">
        <div className="search-wrap">
          <Search size={18} />
          <input
            className="search-input"
            aria-label="Search available manpower"
            placeholder="Search roles, skills, vendors or location…"
            value={keyword}
            onChange={(event) => {
              setKeyword(event.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>
      <button
        className="button secondary mobile-filter-toggle"
        aria-expanded={filtersOpen}
        aria-controls="manpower-filters"
        onClick={() => setFiltersOpen((open) => !open)}
      >
        {filtersOpen ? "Hide filters" : "Filter manpower"}
      </button>
      <div className="market-layout">
        <aside
          id="manpower-filters"
          className={`filter-panel ${filtersOpen ? "filters-open" : ""}`}
        >
          <h2>Filter manpower</h2>
          <div className="filter-fields">
            <Field label="City">
              <select
                value={city}
                onChange={(event) => {
                  setCity(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All cities</option>
                {locations.cities.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </Field>
            <Field label="State">
              <select
                value={state}
                onChange={(event) => {
                  setState(event.target.value);
                  setCity("");
                  setPage(1);
                }}
              >
                <option value="">All states</option>
                {locations.states.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </Field>
            <Field label="Worker role">
              <select
                value={role}
                onChange={(event) => {
                  setRole(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">Any role</option>
                {taxonomy.roles.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Work category">
              <select
                value={category}
                onChange={(event) => {
                  setCategory(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">Any category</option>
                {taxonomy.categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Skill">
              <select
                value={skill}
                onChange={(event) => {
                  setSkill(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">Any skill</option>
                {taxonomy.skills.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Minimum team size">
              <input
                type="number"
                min="1"
                value={minimumQuantity}
                onChange={(event) => {
                  setMinimumQuantity(event.target.value);
                  setPage(1);
                }}
                placeholder="Any size"
              />
            </Field>
            <Field label="Available by">
              <input
                type="date"
                value={availableBy}
                onChange={(event) => {
                  setAvailableBy(event.target.value);
                  setPage(1);
                }}
              />
            </Field>
            <Field label="Rate type">
              <select
                value={rateType}
                onChange={(event) => {
                  setRateType(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">Any rate type</option>
                {manpowerRateTypes.map((value) => (
                  <option key={value} value={value}>
                    {value === "NEGOTIATED" ? "Negotiable" : label(value)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={willingToTravel}
              onChange={(event) => {
                setWillingToTravel(event.target.checked);
                setPage(1);
              }}
            />
            Willing to travel
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={verified}
              onChange={(event) => {
                setVerified(event.target.checked);
                setPage(1);
              }}
            />
            Reviewed vendors only
          </label>
          <button className="text-button" onClick={clear}>
            Clear filters
          </button>
        </aside>
        <div>
          <div className="results-toolbar">
            <span>
              <strong>{filtered.length}</strong> active manpower listings
              {totalPages > 1 ? ` · Page ${safePage} of ${totalPages}` : ""}
            </span>
            <label>
              Sort:{" "}
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as typeof sort)}
              >
                <option value="newest">Newest first</option>
                <option value="availability">Earliest availability</option>
                <option value="capacity">Largest capacity</option>
              </select>
            </label>
          </div>
          {pageItems.length ? (
            <>
              <div className="job-grid">
                {pageItems.map((listing) => (
                  <ManpowerCard key={listing.id} listing={listing} />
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
              title="No available manpower matches these filters"
              body="Try a broader role, location or availability date, or clear your filters."
            />
          )}
        </div>
      </div>
    </>
  );
}
