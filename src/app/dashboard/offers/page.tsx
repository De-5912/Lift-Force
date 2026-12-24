import {
  getCommercialOffers,
  getSubmissions,
  requireUser,
} from "@/lib/data";
import { PageTitle } from "@/components/ui";
import { OffersClient } from "@/components/offers-client";

export default async function OffersPage({
  searchParams,
}: {
  searchParams: Promise<{ submission?: string }>;
}) {
  const user = await requireUser();
  const { submission } = await searchParams;
  const [offers, submissions] = await Promise.all([
    getCommercialOffers(),
    getSubmissions(),
  ]);
  return (
    <>
      <PageTitle
        eyebrow="Structured negotiations"
        title="Commercial offers & counteroffers"
        description="Exchange clear rates, mobilization dates, facilities and payment terms with full revision history before selection."
      />
      <OffersClient
        userId={user.id}
        userRole={user.role}
        offers={offers}
        submissions={submissions}
        initialSubmissionId={submission}
      />
    </>
  );
}
