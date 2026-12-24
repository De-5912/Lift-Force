import {
  getAvailabilityBlocks,
  getCommittedDeployments,
  getOwnedJobs,
  requireUser,
} from "@/lib/data";
import { db } from "@/lib/supabase/server";
import { PageTitle } from "@/components/ui";
import { AvailabilityCalendarClient } from "@/components/availability-calendar";

export default async function AvailabilityPage() {
  const user = await requireUser();
  const [blocks, deployments, jobs, client] = await Promise.all([
    user.role !== "COMPANY"
      ? getAvailabilityBlocks(user.id)
      : Promise.resolve([]),
    getCommittedDeployments(),
    user.role === "COMPANY" ? getOwnedJobs() : Promise.resolve([]),
    db(),
  ]);
  const { data: profile } = await client
    .from("profiles")
    .select("team_size")
    .eq("id", user.id)
    .maybeSingle();

  return (
    <>
      <PageTitle
        eyebrow="Availability & scheduling"
        title={
          user.role === "COMPANY"
            ? "Project & mobilization schedule"
            : "Availability calendar & commitments"
        }
        description={
          user.role === "COMPANY"
            ? "Track active requirement schedules, mobilization dates, potential conflicts and upcoming deployments."
            : user.role === "VENDOR"
              ? "Manage declared crew availability alongside verified commitments and remaining aggregate team capacity."
              : "Set available and unavailable periods alongside your upcoming Liftwork engagements."
        }
      />
      <AvailabilityCalendarClient
        userId={user.id}
        userRole={user.role}
        teamSize={profile?.team_size ?? 0}
        blocks={blocks}
        deployments={deployments}
        jobs={jobs}
      />
    </>
  );
}
