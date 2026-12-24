import { currentUser, getProfiles, getSavedSearches } from "@/lib/data";
import { PageTitle } from "@/components/ui";
import { Directory } from "@/components/directory";

export default async function Vendors({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawParams = await searchParams;
  const initialFilters: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawParams)) {
    if (typeof v === "string") initialFilters[k] = v;
  }
  const [profiles, user] = await Promise.all([
    getProfiles("VENDOR"),
    currentUser(),
  ]);
  const savedSearches = user ? await getSavedSearches("vendors") : [];
  return (
    <div className="container section">
      <PageTitle
        eyebrow="MANPOWER PARTNERS"
        title="Find the team behind your project"
        description="Discover, filter and compare vendors supplying experienced elevator installation and maintenance teams."
      />
      <Directory
        profiles={profiles}
        target="vendors"
        savedSearches={savedSearches}
        canSaveSearch={Boolean(user)}
        initialFilters={initialFilters}
      />
    </div>
  );
}
