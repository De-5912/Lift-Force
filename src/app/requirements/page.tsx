import {
  getAvailabilityBlocks,
  getMarketplaceJobs,
  getProfiles,
  getSavedSearches,
  getTaxonomy,
  requireMarketplaceUser,
} from "@/lib/data";
import { PageTitle } from "@/components/ui";
import { Marketplace } from "@/components/marketplace";

export const metadata = { title: "Browse requirements" };

export default async function Requirements({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireMarketplaceUser();
  const rawParams = await searchParams;
  const initialFilters: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawParams)) {
    if (typeof v === "string") initialFilters[k] = v;
  }

  const [jobs, taxonomy, profiles, availBlocks, savedSearches] =
    await Promise.all([
      getMarketplaceJobs(),
      getTaxonomy(),
      getProfiles(),
      getAvailabilityBlocks(user.id),
      getSavedSearches("requirements"),
    ]);
  const profile = profiles.find((p) => p.id === user.id);

  return (
    <div className="container section">
      <PageTitle
        eyebrow="ELEVATOR PROJECT OPPORTUNITIES"
        title="Find your next project"
        description="Installation, maintenance, commissioning and more. Smart deterministic matching explains why each project fits your profile."
      />
      <Marketplace
        jobs={jobs}
        profile={profile}
        taxonomy={taxonomy}
        availabilityBlocks={availBlocks}
        savedSearches={savedSearches}
        initialFilters={initialFilters}
      />
    </div>
  );
}
