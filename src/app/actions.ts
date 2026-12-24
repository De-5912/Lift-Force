"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { cookieName, cookieOptions } from "@/lib/firebase/session";
import { currentUser } from "@/lib/data";
import {
  invitationStatuses,
  jobSchema,
  manpowerListingSchema,
  manpowerListingStatuses,
  submissionSchema,
} from "@/lib/domain";
export type ActionResult = { error?: string; success?: string; id?: string };
const profileSchema = z.object({
  roles: z.array(z.uuid()).max(30).default([]),
  preferred_locations: z.string().max(500).default(""),
  elevator_types: z.string().max(500).default(""),
  year_established: z.coerce.number().int().min(0).max(2100).default(0),
  company_size: z.string().max(100).default(""),
  contact_person: z.string().max(180).default(""),
  name: z.string().trim().min(2).max(180),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  bio: z.string().trim().min(10).max(5000),
  experience: z.coerce.number().int().min(0).max(60),
  primary_role: z.string().max(100),
  availability: z.string().max(100),
  expected_rate: z.coerce.number().min(0),
  website: z.string().max(300),
  languages: z.string().max(300),
  brands: z.string().max(500),
  travel: z.boolean(),
  team_size: z.coerce.number().int().min(0).max(10000),
  skills: z.array(z.uuid()).max(30),
  phone: z.string().max(30),
  gst_number: z.string().max(20),
});
const shortText = z.string().trim().min(1).max(5000);
const commands: Record<string, z.ZodType> = {
  history: z.object({
    kind: z.enum([
      "EMPLOYMENT",
      "PROJECT",
      "CERTIFICATION",
      "TRAINING",
      "EDUCATION",
    ]),
    title: z.string().trim().min(2).max(180),
    organization: z.string().max(180),
    description: z.string().max(3000),
    year: z.coerce.number().int().min(1950).max(2100),
  }),
  remove_history: z.object({ id: z.uuid() }),
  profile: profileSchema,
  create_job: jobSchema,
  edit_requirement: jobSchema.and(
    z.object({ id: z.uuid(), updated_at: z.iso.datetime({ offset: true }) }),
  ),
  release_selection: z.object({ id: z.uuid() }),
  restore_requirement: z.object({ id: z.uuid() }),
  submit: submissionSchema,
  manpower_listing: manpowerListingSchema,
  manpower_status: z.object({
    id: z.uuid(),
    status: z
      .enum(manpowerListingStatuses)
      .refine((status) => status !== "EXPIRED"),
  }),
  duplicate_manpower: z.object({ id: z.uuid() }),
  invite_vendor: z.object({
    listing_id: z.uuid(),
    requirement_id: z.uuid(),
  }),
  invitation_status: z.object({
    id: z.uuid(),
    status: z
      .enum(invitationStatuses)
      .refine((status) => ["VIEWED", "DECLINED", "CANCELLED"].includes(status)),
  }),
  job_status: z.object({
    id: z.uuid(),
    status: z.enum([
      "OPEN",
      "PAUSED",
      "CLOSED",
      "CANCELLED",
      "EXPIRED",
      "COMPLETED",
    ]),
  }),
  submission_status: z.object({
    id: z.uuid(),
    kind: z.enum(["application", "proposal"]),
    status: z.enum([
      "UNDER_REVIEW",
      "SHORTLISTED",
      "INTERVIEW_REQUESTED",
      "NEGOTIATION",
      "SELECTED",
      "ACCEPTED",
      "REJECTED",
      "WITHDRAWN",
    ]),
  }),
  deployment: z.object({
    id: z.uuid(),
    status: z.enum(["CONFIRMED", "COMPLETED"]),
  }),
  message: z.object({ conversation_id: z.uuid(), body: shortText }),
  read_conversation: z.object({ id: z.uuid() }),
  read_notifications: z.object({}),
  save: z.object({ id: z.uuid(), remove: z.boolean().optional() }),
  verification: z.object({ notes: shortText }),
  report: z.object({
    job_id: z.union([z.uuid(), z.literal("")]).optional(),
    profile_id: z.union([z.uuid(), z.literal("")]).optional(),
    reason: shortText,
    details: z.string().trim().min(10).max(5000),
  }),
  review: z.object({
    id: z.uuid(),
    rating: z.coerce.number().int().min(1).max(5),
    body: z.string().trim().min(5).max(3000),
  }),
  moderate: z.object({
    id: z.uuid(),
    action: z.enum(["verify", "suspend", "close_job", "resolve"]),
    approve: z.boolean().optional(),
    suspended: z.boolean().optional(),
    notes: z.string().max(1000).optional(),
  }),
  taxonomy: z.object({
    table: z.enum(["categories", "worker_roles", "skills"]),
    id: z.union([z.uuid(), z.literal("")]),
    industry_id: z.uuid(),
    name: z.string().trim().min(2).max(100),
  }),
};
export async function command(
  op: string,
  payload: unknown,
  requestId?: string,
): Promise<ActionResult> {
  try {
    if (!commands[op]) throw new Error("Unknown action.");
    if (requestId && !z.uuid().safeParse(requestId).success)
      return { error: "Invalid request identifier." };
    const parsed = commands[op].safeParse(payload);
    if (!parsed.success)
      return { error: parsed.error.issues.map((i) => i.message).join(" ") };
    const user = await currentUser();
    if (!user) return { error: "Sign in to continue." };
    const client = await db();
    const { data, error } = await client.rpc("run_command", {
      command: { op, ...(parsed.data as object), request_id: requestId },
    });
    if (error)
      return {
        error:
          error.code === "23505"
            ? op === "invite_vendor"
              ? "An active invitation already exists for this listing and requirement."
              : "This record already exists. Duplicate submissions and reviews are not allowed."
            : error.message,
      };
    revalidatePath("/", "layout");
    return { success: "Changes saved.", id: data?.id ?? undefined };
  } catch (e) {
    return {
      error:
        e instanceof Error ? e.message : "Unable to save. Please try again.",
    };
  }
}
export async function logout() {
  (await cookies()).set(cookieName, "", { ...cookieOptions, maxAge: 0 });
  revalidatePath("/", "layout");
  redirect("/");
}
export async function upload(form: FormData): Promise<ActionResult> {
  try {
    const user = await currentUser();
    if (!user) return { error: "Sign in to upload documents." };
    const file = form.get("file");
    if (!(file instanceof File) || !file.size || file.size > 4194304)
      return { error: "Choose a PDF, JPEG or PNG up to 4 MB." };
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";
    const png =
      bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;
    const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const mime = pdf
      ? "application/pdf"
      : png
        ? "image/png"
        : jpg
          ? "image/jpeg"
          : null;
    if (!mime || mime !== file.type)
      return { error: "File content must match a PDF, JPEG or PNG." };
    const client = await db();
    const path = `${user.id}/${crypto.randomUUID()}.${pdf ? "pdf" : png ? "png" : "jpg"}`;
    const { error } = await client.storage
      .from("documents")
      .upload(path, bytes, { contentType: mime, upsert: false });
    if (error) return { error: error.message };
    const jobId = form.get("job_id");
    const { error: recordError } = await client.rpc("run_command", {
      command: {
        op: "attachment",
        object_path: path,
        name: file.name,
        mime_type: mime,
        size_bytes: file.size,
        job_id: typeof jobId === "string" ? jobId : "",
      },
    });
    if (recordError) return { error: recordError.message };
    revalidatePath("/dashboard/profile");
    return { success: "Document uploaded privately." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Upload failed." };
  }
}
export async function uploadPhoto(form: FormData): Promise<ActionResult> {
  try {
    const user = await currentUser();
    if (!user) return { error: "Sign in to upload a photo." };
    const file = form.get("file");
    if (!(file instanceof File) || !file.size || file.size > 2097152)
      return { error: "Choose a JPEG or PNG up to 2 MB." };
    const bytes = new Uint8Array(await file.arrayBuffer());
    const png =
      bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;
    const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!png && !jpg) return { error: "Choose a valid PNG or JPEG image." };
    const client = await db(),
      path = `${user.id}/${crypto.randomUUID()}.${png ? "png" : "jpg"}`;
    const { error } = await client.storage
      .from("profile-media")
      .upload(path, bytes, { contentType: png ? "image/png" : "image/jpeg" });
    if (error) return { error: error.message };
    const { error: recordError } = await client.rpc("run_command", {
      command: { op: "photo", path },
    });
    if (recordError) return { error: recordError.message };
    revalidatePath("/", "layout");
    return { success: "Public profile image updated." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Photo upload failed." };
  }
}
