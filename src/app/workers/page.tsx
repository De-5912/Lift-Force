import { currentUser, getProfiles, getSavedSearches } from "@/lib/data";
import { PageTitle } from "@/components/ui";
import { Directory } from "@/components/directory";

export default async function Workers({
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
    getProfiles("WORKER"),
    currentUser(),
  ]);
  const savedSearches = user ? await getSavedSearches("workers") : [];
  return (
    <div className="container section">
      <PageTitle
        eyebrow="SKILLED PEOPLE. PROJECT-READY."
        title="Find elevator professionals"
        description="Discover, filter and compare technicians, engineers, helpers and supervisors across India."
      />
      <Directory
        profiles={profiles}
        target="workers"
        savedSearches={savedSearches}
        canSaveSearch={Boolean(user)}
        initialFilters={initialFilters}
      />
    </div>
  );
}
