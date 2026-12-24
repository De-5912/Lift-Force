import Link from "next/link";
import {
  getCommittedDeployments,
  getOwnedJobs,
  getPreferredContacts,
  requireUser,
} from "@/lib/data";
import { PageTitle } from "@/components/ui";
import { PreferredNetworkClient } from "@/components/preferred-network";

export default async function PreferredNetworkPage() {
  await requireUser("COMPANY");
  const [contacts, openJobs, deployments] = await Promise.all([
    getPreferredContacts(),
    getOwnedJobs(),
    getCommittedDeployments(),
  ]);
  return (
    <>
      <PageTitle
        eyebrow="Private company network"
        title="Preferred manpower network"
        description="Organize trusted elevator technicians and manpower vendors with private notes, categories, labels and direct invitations."
      >
        <Link className="button secondary" href="/workers">
          Find workers
        </Link>
        <Link className="button secondary" href="/vendors">
          Find vendors
        </Link>
      </PageTitle>
      <PreferredNetworkClient
        contacts={contacts}
        openJobs={openJobs}
        recentDeployments={deployments}
      />
    </>
  );
}
