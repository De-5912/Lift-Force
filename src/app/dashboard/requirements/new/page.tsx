import Link from "next/link";
import {
  getRequirementTemplates,
  getTaxonomy,
  getVisibleJob,
  requireUser,
} from "@/lib/data";
import type { Job, Taxon } from "@/lib/domain";
import { PageTitle } from "@/components/ui";
import { JobForm } from "@/components/job-form";

function templateToJobSource(
  payload: Record<string, unknown>,
  roles: Taxon[],
  skills: Taxon[],
): Job {
  const rawLines = Array.isArray(payload.lines)
    ? (payload.lines as Array<Record<string, unknown>>)
    : [];
  const rawSkills = Array.isArray(payload.skills)
    ? (payload.skills as string[])
    : [];
  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const skillMap = new Map(skills.map((s) => [s.id, s]));

  return {
    id: "",
    owner_id: "",
    title: String(payload.title ?? ""),
    description: String(payload.description ?? ""),
    scope: String(payload.scope ?? ""),
    category_id: String(payload.category_id ?? ""),
    city: String(payload.city ?? ""),
    state: String(payload.state ?? ""),
    site_name: String(payload.site_name ?? ""),
    // Deliberately leave dates blank so company sets fresh project dates before publishing
    start_date: "",
    end_date: "",
    deadline: "",
    duration: String(payload.duration ?? ""),
    shift: String(payload.shift ?? "Monday–Saturday, day shift"),
    hours: Number(payload.hours ?? 8),
    rate_basis: String(payload.rate_basis ?? "DAY"),
    min_rate: Number(payload.min_rate ?? 0),
    max_rate: Number(payload.max_rate ?? 0),
    payment_terms: String(payload.payment_terms ?? ""),
    individuals: payload.individuals !== false,
    vendors: payload.vendors !== false,
    accommodation: String(payload.accommodation ?? "NO"),
    food: String(payload.food ?? "NO"),
    travel: String(payload.travel ?? "NO"),
    ppe: String(payload.ppe ?? "NO"),
    tools: String(payload.tools ?? "NO"),
    safety: String(payload.safety ?? ""),
    project_type: String(payload.project_type ?? ""),
    elevator_type: String(payload.elevator_type ?? ""),
    elevator_count: Number(payload.elevator_count ?? 0),
    overtime: Boolean(payload.overtime),
    overtime_rate: Number(payload.overtime_rate ?? 0),
    uniform: String(payload.uniform ?? "NO"),
    local_transport: String(payload.local_transport ?? "NO"),
    certifications: String(payload.certifications ?? ""),
    documents_required: String(payload.documents_required ?? ""),
    preferred_locations: String(payload.preferred_locations ?? ""),
    min_team_size: Number(payload.min_team_size ?? 1),
    max_team_size: Number(payload.max_team_size ?? 10000),
    is_urgent: Boolean(payload.is_urgent),
    mobilization_deadline: null,
    status: "DRAFT",
    created_at: "",
    profiles: {} as Job["profiles"],
    categories: { id: String(payload.category_id ?? ""), name: "" },
    job_roles: rawLines.map((l, idx) => ({
      id: `tpl-${idx}`,
      role_id: String(l.role_id ?? roles[0]?.id ?? ""),
      quantity: Number(l.quantity ?? 1),
      min_experience: Number(l.min_experience ?? 0),
      certifications: String(l.certifications ?? ""),
      desired_skills: String(l.desired_skills ?? ""),
      budget: Number(l.budget ?? 0),
      filled: 0,
      worker_roles: roleMap.get(String(l.role_id ?? "")) ?? {
        id: String(l.role_id ?? ""),
        name: "Technician",
      },
    })),
    job_skills: rawSkills
      .filter((sid) => skillMap.has(sid))
      .map((sid) => ({ skills: skillMap.get(sid)! })),
  };
}

export default async function NewJob({
  searchParams,
}: {
  searchParams: Promise<{ duplicate?: string; template?: string }>;
}) {
  const user = await requireUser("COMPANY");
  const { duplicate, template } = await searchParams;
  const [taxonomy, templates, dupSource] = await Promise.all([
    getTaxonomy(),
    getRequirementTemplates(),
    duplicate ? getVisibleJob(duplicate) : Promise.resolve(null),
  ]);
  const selectedTemplate = template
    ? templates.find((t) => t.id === template)
    : undefined;

  const source = selectedTemplate
    ? templateToJobSource(
        selectedTemplate.payload,
        taxonomy.roles,
        taxonomy.skills,
      )
    : dupSource?.owner_id === user.id
      ? dupSource
      : undefined;

  return (
    <>
      <PageTitle
        title={
          selectedTemplate
            ? `New requirement from template: ${selectedTemplate.name}`
            : dupSource
              ? "Duplicate requirement"
              : "Post a manpower requirement"
        }
        description="Define the project, the people you need and the working arrangements. Adjust project dates and site details before publishing."
      >
        <Link className="button secondary" href="/dashboard/templates">
          Manage templates
        </Link>
      </PageTitle>
      {templates.length > 0 && !dupSource && (
        <div className="panel" style={{ marginBottom: 20 }}>
          <strong>Quick-start from a saved template:</strong>
          <div className="actions" style={{ marginTop: 10 }}>
            {templates.slice(0, 6).map((t) => (
              <Link
                key={t.id}
                className={
                  selectedTemplate?.id === t.id
                    ? "button small"
                    : "button secondary small"
                }
                href={`/dashboard/requirements/new?template=${t.id}`}
              >
                {t.name}
              </Link>
            ))}
          </div>
        </div>
      )}
      <JobForm taxonomy={taxonomy} source={source} />
    </>
  );
}
