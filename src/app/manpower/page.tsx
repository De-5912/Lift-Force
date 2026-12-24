import {
  currentUser,
  getManpowerListings,
  getSavedSearches,
  getTaxonomy,
} from "@/lib/data";
import { ManpowerMarketplace } from "@/components/manpower-marketplace";
import { PageTitle } from "@/components/ui";

export const metadata = { title: "Browse available manpower" };

export default async function ManpowerMarketplacePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawParams = await searchParams;
  const initialFilters: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawParams)) {
    if (typeof v === "string") initialFilters[k] = v;
  }
  const [listings, taxonomy, user] = await Promise.all([
    getManpowerListings(),
    getTaxonomy(),
    currentUser(),
  ]);
  const savedSearches = user ? await getSavedSearches("manpower") : [];

  return (
    <div className="container section">
      <PageTitle
        eyebrow="AVAILABLE ELEVATOR MANPOWER"
        title="Find a team ready for your project"
        description="Browse vendor teams by role, skill, location, capacity and availability, then invite the right vendor to an open requirement."
      />
      <ManpowerMarketplace
        listings={listings}
        taxonomy={taxonomy}
        savedSearches={savedSearches}
        canSaveSearch={Boolean(user)}
        initialFilters={initialFilters}
      />
    </div>
  );
}
