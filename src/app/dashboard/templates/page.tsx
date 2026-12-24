import {
  getOwnedJobs,
  getRequirementTemplates,
  getTaxonomy,
  requireUser,
} from "@/lib/data";
import { PageTitle } from "@/components/ui";
import { TemplatesManager } from "@/components/templates-manager";

export default async function TemplatesPage() {
  await requireUser("COMPANY");
  const [templates, jobs, taxonomy] = await Promise.all([
    getRequirementTemplates(),
    getOwnedJobs(),
    getTaxonomy(),
  ]);
  return (
    <>
      <PageTitle
        eyebrow="Reusable blueprints"
        title="Requirement templates"
        description="Save standard manpower requirements and launch new projects in seconds without copying historical applicant data."
      />
      <TemplatesManager templates={templates} jobs={jobs} taxonomy={taxonomy} />
    </>
  );
}
