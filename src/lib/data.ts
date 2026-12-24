import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { db, configured, webSession } from "./supabase/server";
import {
  demoManpowerListings,
  profiles,
  categories,
  roles,
  skills,
} from "./demo";
import type {
  AccountRole,
  Job,
  ManpowerListing,
  Profile,
  Submission,
  Taxon,
  VendorInvitation,
} from "./domain";
export const currentUser = cache(async () => {
  if (!configured()) return null;
  const user = await webSession();
  if (!user) return null;
  const client = await db();
  const { data, error } = await client
    .from("accounts")
    .select("id,role,suspended")
    .eq("id", user.accountId)
    .maybeSingle();
  if (error)
    throw new Error("Unable to check account access. Please try again.");
  if (!data || data.suspended || data.id !== user.accountId) return null;
  return {
    id: user.accountId,
    email: user.email,
    role: data.role as AccountRole,
  };
});
export async function requireUser(role?: AccountRole) {
  const user = await currentUser();
  if (!user) redirect("/sign-in");
  if (role && user.role !== role) redirect("/dashboard");
  return user;
}
const jobSelect =
  "*,profiles!jobs_owner_id_fkey(*),categories(*),job_roles(*,worker_roles(*)),job_skills(skills(*))";
export async function requireMarketplaceUser() {
  const user = await requireUser();
  if (user.role === "COMPANY") redirect("/dashboard/requirements");
  return user;
}
export async function getMarketplaceJobs(): Promise<Job[]> {
  const user = await currentUser();
  if (!user || user.role === "COMPANY") return [];
  const client = await db();
  const { data, error } = await client
    .from("jobs")
    .select(jobSelect)
    .eq("status", "OPEN")
    .gte("deadline", new Date().toISOString().slice(0, 10))
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data as unknown as Job[];
}
export async function getOwnedJobs(): Promise<Job[]> {
  const user = await requireUser("COMPANY");
  const client = await db();
  const { data, error } = await client
    .from("jobs")
    .select(jobSelect)
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data as unknown as Job[];
}
export async function getVisibleJob(id: string): Promise<Job | null> {
  const user = await requireUser();
  const client = await db();
  let query = client.from("jobs").select(jobSelect).eq("id", id);
  if (user.role === "COMPANY") query = query.eq("owner_id", user.id);
  // RLS handles open/deadline visibility, submission history, and admin access.
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(error.message);
  return data as unknown as Job | null;
}
export async function getProfiles(kind?: string): Promise<Profile[]> {
  if (!configured()) return profiles.filter((p) => !kind || p.kind === kind);
  const client = await db();
  let query = client
    .from("profiles")
    .select(
      "*,profile_skills(skills(id,name)),profile_roles(worker_roles(id,name))",
    );
  if (kind) query = query.eq("kind", kind);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (
    data as unknown as (Profile & {
      profile_skills: { skills: Taxon }[];
      profile_roles: { worker_roles: Taxon }[];
    })[]
  ).map((p) => ({
    ...p,
    skills: p.profile_skills.map((s) => s.skills),
    supplied_roles: p.profile_roles.map((r) => r.worker_roles),
  }));
}
export async function getTaxonomy(): Promise<{
  categories: Taxon[];
  roles: Taxon[];
  skills: Taxon[];
}> {
  if (!configured()) return { categories, roles, skills };
  const client = await db();
  const results = await Promise.all(
    ["categories", "worker_roles", "skills"].map((t) =>
      client.from(t).select("id,name").order("name"),
    ),
  );
  for (const r of results) if (r.error) throw new Error(r.error.message);
  return {
    categories: results[0].data!,
    roles: results[1].data!,
    skills: results[2].data!,
  };
}
export async function getSubmissions(jobId?: string): Promise<Submission[]> {
  const client = await db();
  let applications = client
    .from("applications")
    .select(
      "*,profiles!applications_applicant_id_fkey(*),jobs(id,title,owner_id,status,moderated_at)",
    );
  let proposals = client
    .from("proposals")
    .select(
      "*,profiles!proposals_applicant_id_fkey(*),jobs(id,title,owner_id,status,moderated_at),proposal_items(*,job_roles(worker_roles(*)))",
    );
  if (jobId) {
    applications = applications.eq("job_id", jobId);
    proposals = proposals.eq("job_id", jobId);
  }
  const [a, p] = await Promise.all([applications, proposals]);
  if (a.error || p.error) throw new Error((a.error || p.error)!.message);
  return [
    ...a.data.map((s) => ({ ...s, kind: "application" as const })),
    ...p.data.map((s) => ({ ...s, kind: "proposal" as const })),
  ] as unknown as Submission[];
}

const manpowerSelect =
  "*,profiles!vendor_manpower_listings_vendor_id_fkey(*),vendor_manpower_listing_items(*,worker_roles(*)),vendor_manpower_listing_categories(categories(*)),vendor_manpower_listing_skills(skills(*))";
type ManpowerRow = Omit<ManpowerListing, "items" | "categories" | "skills"> & {
  vendor_manpower_listing_items: ManpowerListing["items"];
  vendor_manpower_listing_categories: { categories: Taxon }[];
  vendor_manpower_listing_skills: { skills: Taxon }[];
};
const normalizeManpowerListing = (row: ManpowerRow): ManpowerListing => ({
  ...row,
  items: row.vendor_manpower_listing_items,
  categories: row.vendor_manpower_listing_categories.map(
    (item) => item.categories,
  ),
  skills: row.vendor_manpower_listing_skills.map((item) => item.skills),
});
export async function getManpowerListings(options?: {
  owned?: boolean;
  includeAllVisible?: boolean;
}): Promise<ManpowerListing[]> {
  if (!configured())
    return options?.owned
      ? []
      : demoManpowerListings.filter((item) => item.status === "ACTIVE");
  const client = await db();
  let query = client.from("vendor_manpower_listings").select(manpowerSelect);
  if (options?.owned) {
    const user = await requireUser("VENDOR");
    query = query.eq("vendor_id", user.id);
  } else if (!options?.includeAllVisible) query = query.eq("status", "ACTIVE");
  const { data, error } = await query.order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as unknown as ManpowerRow[]).map(normalizeManpowerListing);
}
export async function getManpowerListing(
  id: string,
): Promise<ManpowerListing | null> {
  if (!configured())
    return demoManpowerListings.find((item) => item.id === id) ?? null;
  const client = await db();
  const { data, error } = await client
    .from("vendor_manpower_listings")
    .select(manpowerSelect)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? normalizeManpowerListing(data as unknown as ManpowerRow) : null;
}
export async function getVendorInvitations(): Promise<VendorInvitation[]> {
  if (!configured()) return [];
  await requireUser();
  const client = await db();
  const { data, error } = await client
    .from("vendor_requirement_invitations")
    .select(
      "*,jobs!vendor_requirement_invitations_requirement_id_fkey!inner(id,title,owner_id,status,deadline),vendor_manpower_listings!vendor_requirement_invitations_manpower_listing_id_fkey(id,title,status),company:profiles!vendor_requirement_invitations_company_id_fkey(id,name,verified),vendor:profiles!vendor_requirement_invitations_vendor_id_fkey(id,name,verified)",
    )
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data as unknown as VendorInvitation[];
}

export async function getPreferredContacts(): Promise<
  import("./domain").PreferredContact[]
> {
  if (!configured()) return [];
  const user = await currentUser();
  if (!user || user.role !== "COMPANY") return [];
  const client = await db();
  const { data, error } = await client
    .from("preferred_contacts")
    .select(
      "*,contact:profiles!preferred_contacts_contact_id_fkey(*,profile_skills(skills(id,name)),profile_roles(worker_roles(id,name)))",
    )
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as unknown as Array<
    import("./domain").PreferredContact & {
      contact: Profile & {
        profile_skills?: { skills: Taxon }[];
        profile_roles?: { worker_roles: Taxon }[];
      };
    }
  >).map((row) => ({
    ...row,
    contact: {
      ...row.contact,
      skills: row.contact.profile_skills?.map((s) => s.skills) ?? [],
      supplied_roles:
        row.contact.profile_roles?.map((r) => r.worker_roles) ?? [],
    },
  }));
}

export async function getWorkerInvitations(): Promise<
  import("./domain").WorkerInvitation[]
> {
  if (!configured()) return [];
  await requireUser();
  const client = await db();
  const { data, error } = await client
    .from("worker_invitations")
    .select(
      "*,jobs!worker_invitations_requirement_id_fkey!inner(id,title,owner_id,status,deadline,city,start_date,end_date),job_roles!worker_invitations_job_role_id_fkey(id,role_id,quantity,filled,worker_roles(id,name)),company:profiles!worker_invitations_company_id_fkey(id,name,verified),worker:profiles!worker_invitations_worker_id_fkey(id,name,verified,primary_role,city,experience,expected_rate,availability)",
    )
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data as unknown as import("./domain").WorkerInvitation[];
}

export async function getRequirementTemplates(): Promise<
  import("./domain").RequirementTemplate[]
> {
  if (!configured()) return [];
  const user = await currentUser();
  if (!user || user.role !== "COMPANY") return [];
  const client = await db();
  const { data, error } = await client
    .from("requirement_templates")
    .select("*")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data as unknown as import("./domain").RequirementTemplate[];
}

export async function getCommercialOffers(
  jobId?: string,
): Promise<import("./domain").CommercialOffer[]> {
  if (!configured()) return [];
  await requireUser();
  const client = await db();
  let query = client
    .from("commercial_offers")
    .select(
      "*,jobs!commercial_offers_job_id_fkey(id,title,city,start_date,end_date,status,owner_id),company:profiles!commercial_offers_company_id_fkey(id,name,verified),counterparty:profiles!commercial_offers_counterparty_id_fkey(id,name,verified,kind),proposer:profiles!commercial_offers_proposed_by_fkey(id,name)",
    )
    .order("created_at", { ascending: false });
  if (jobId) query = query.eq("job_id", jobId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as unknown as import("./domain").CommercialOffer[];
}

export async function getAvailabilityBlocks(
  userId?: string,
): Promise<import("./domain").AvailabilityBlock[]> {
  if (!configured()) return [];
  const user = await currentUser();
  if (!user) return [];
  const client = await db();
  let query = client
    .from("availability_blocks")
    .select("*")
    .order("start_date", { ascending: true });
  if (userId) query = query.eq("user_id", userId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as unknown as import("./domain").AvailabilityBlock[];
}

export async function getCommittedDeployments(
  jobId?: string,
): Promise<import("./matching").CommittedDeployment[]> {
  if (!configured()) return [];
  await requireUser();
  const client = await db();
  let query = client
    .from("deployments")
    .select(
      "id,job_id,applicant_id,status,agreed_offer_id,created_at,updated_at,jobs(id,title,city,start_date,end_date,owner_id,status),profiles!deployments_applicant_id_fkey(id,name,kind,team_size),deployment_items(job_role_id,quantity,job_roles(worker_roles(name)))",
    )
    .order("created_at", { ascending: false });
  if (jobId) query = query.eq("job_id", jobId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as unknown as import("./matching").CommittedDeployment[];
}

export async function getSavedSearches(
  target?: import("./domain").SavedSearch["target"],
): Promise<import("./domain").SavedSearch[]> {
  if (!configured()) return [];
  const user = await currentUser();
  if (!user) return [];
  const client = await db();
  let query = client
    .from("saved_searches")
    .select("*")
    .order("updated_at", { ascending: false });
  if (target) query = query.eq("target", target);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as unknown as import("./domain").SavedSearch[];
}

export async function getRecentViews(): Promise<
  import("./domain").RecentView[]
> {
  if (!configured()) return [];
  const user = await currentUser();
  if (!user) return [];
  const client = await db();
  const { data, error } = await client
    .from("recent_views")
    .select("*")
    .order("viewed_at", { ascending: false })
    .limit(40);
  if (error) throw new Error(error.message);
  return data as unknown as import("./domain").RecentView[];
}

export async function getProjectEvents(
  jobId: string,
): Promise<import("./domain").ProjectEvent[]> {
  if (!configured()) return [];
  await requireUser();
  const client = await db();
  const { data, error } = await client
    .from("project_events")
    .select("*,actor:profiles!project_events_actor_id_fkey(id,name)")
    .eq("job_id", jobId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return data as unknown as import("./domain").ProjectEvent[];
}

export async function getUserPreferences(): Promise<
  import("./domain").UserPreferences
> {
  const defaults: import("./domain").UserPreferences = {
    notification_prefs: {
      APPLICATION: true,
      PROPOSAL: true,
      INVITATION: true,
      NEGOTIATION: true,
      MESSAGE: true,
      DEPLOYMENT: true,
      VERIFICATION: true,
      ADMIN: true,
    },
    onboarding_dismissed: false,
  };
  if (!configured()) return defaults;
  const user = await currentUser();
  if (!user) return defaults;
  const client = await db();
  const { data, error } = await client
    .from("user_preferences")
    .select("notification_prefs,onboarding_dismissed")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error || !data) return defaults;
  return {
    notification_prefs: {
      ...defaults.notification_prefs,
      ...(data.notification_prefs as Record<string, boolean>),
      VERIFICATION: true,
      ADMIN: true,
    },
    onboarding_dismissed: Boolean(data.onboarding_dismissed),
  };
}

export async function getNotifications(): Promise<
  import("./domain").NotificationItem[]
> {
  if (!configured()) return [];
  await requireUser();
  const client = await db();
  const { data, error } = await client
    .from("notifications")
    .select("id,title,href,category,read_at,created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return data as unknown as import("./domain").NotificationItem[];
}

export const getJobs = getMarketplaceJobs;

