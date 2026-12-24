import { notFound } from "next/navigation";
import { JobForm } from "@/components/job-form";
import { PageTitle, Empty } from "@/components/ui";
import { getTaxonomy, getVisibleJob, requireUser } from "@/lib/data";
import { db } from "@/lib/supabase/server";

export default async function EditRequirement({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser("COMPANY");
  const { id } = await params;
  const job = await getVisibleJob(id);
  if (!job) notFound();
  const client = await db();
  const [address, ...responses] = await Promise.all([
    client.from("job_private").select("address").eq("job_id", id).maybeSingle(),
    client.from("applications").select("id").eq("job_id", id).limit(1),
    client.from("proposals").select("id").eq("job_id", id).limit(1),
    client
      .from("vendor_requirement_invitations")
      .select("id")
      .eq("requirement_id", id)
      .limit(1),
  ]);
  if (address.error || responses.some((result) => result.error))
    throw new Error("Unable to check whether this requirement can be edited.");
  if (
    job.moderated_at ||
    !["DRAFT", "OPEN", "PAUSED", "CLOSED", "EXPIRED"].includes(job.status) ||
    responses.some((result) => result.data?.length)
  ) {
    return (
      <Empty
        title="This requirement can’t be edited"
        body="Existing responses and invitations keep their original terms. Duplicate the requirement if you need to issue revised terms."
        href={"/dashboard/requirements/new?duplicate=" + id}
        action="Duplicate requirement"
      />
    );
  }
  return (
    <>
      <PageTitle
        title="Edit requirement"
        description="Update scope, roles or dates. Saving keeps the current publication status."
      />
      <JobForm
        source={job}
        editAddress={address.data?.address ?? ""}
        taxonomy={await getTaxonomy()}
      />
    </>
  );
}
