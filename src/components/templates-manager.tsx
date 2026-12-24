"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, FilePlus2, Trash2 } from "lucide-react";
import { type ActionResult } from "@/app/actions";
import { useCommandRetry } from "@/lib/use-command-retry";
import {
  date,
  rateBases,
  label,
  type Job,
  type RequirementTemplate,
  type Taxon,
} from "@/lib/domain";
import { Badge, Empty, Field } from "./ui";
import { Feedback } from "./action-form";

export function TemplatesManager({
  templates,
  jobs,
  taxonomy,
}: {
  templates: RequirementTemplate[];
  jobs: Job[];
  taxonomy: { categories: Taxon[]; roles: Taxon[]; skills: Taxon[] };
}) {
  const router = useRouter();
  const { busy, submit } = useCommandRetry();
  const [result, setResult] = useState<ActionResult>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  return (
    <>
      <div className="actions" style={{ marginBottom: 20 }}>
        <button
          type="button"
          className="button"
          onClick={() => setShowCreate((v) => !v)}
        >
          <FilePlus2 size={16} />{" "}
          {showCreate ? "Hide template builder" : "Create template directly"}
        </button>
      </div>

      {showCreate && (
        <section className="panel" style={{ marginBottom: 24 }}>
          <h2>New reusable requirement template</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const payload = {
                title: String(fd.get("title") ?? ""),
                description: String(fd.get("description") ?? ""),
                scope: String(fd.get("scope") ?? ""),
                category_id: String(fd.get("category_id") ?? taxonomy.categories[0]?.id ?? ""),
                city: String(fd.get("city") ?? ""),
                state: String(fd.get("state") ?? ""),
                site_name: String(fd.get("site_name") ?? ""),
                duration: String(fd.get("duration") ?? "30 days"),
                shift: String(fd.get("shift") ?? "Monday–Saturday, day shift"),
                hours: Number(fd.get("hours") ?? 8),
                rate_basis: String(fd.get("rate_basis") ?? "DAY"),
                min_rate: Number(fd.get("min_rate") ?? 0),
                max_rate: Number(fd.get("max_rate") ?? 0),
                payment_terms: String(fd.get("payment_terms") ?? "Net 15"),
                individuals: fd.has("individuals"),
                vendors: fd.has("vendors"),
                accommodation: String(fd.get("accommodation") ?? "NO"),
                food: String(fd.get("food") ?? "NO"),
                travel: String(fd.get("travel") ?? "NO"),
                ppe: String(fd.get("ppe") ?? "YES"),
                tools: String(fd.get("tools") ?? "YES"),
                safety: String(fd.get("safety") ?? ""),
                is_urgent: fd.has("is_urgent"),
                skills: [],
                lines: [
                  {
                    role_id: String(fd.get("role_id") ?? taxonomy.roles[0]?.id ?? ""),
                    quantity: Number(fd.get("quantity") ?? 2),
                    min_experience: Number(fd.get("min_experience") ?? 2),
                    certifications: "",
                    desired_skills: "",
                    budget: 0,
                  },
                ],
              };
              const res = await submit("save_template", {
                name: String(fd.get("name") ?? ""),
                category_label: String(fd.get("category_label") ?? "General"),
                payload,
              });
              if (!res) return;
              setResult(res);
              if (res.success) {
                setShowCreate(false);
                router.refresh();
              }
            }}
          >
            <div className="form-grid">
              <Field label="Template name">
                <input
                  name="name"
                  minLength={2}
                  maxLength={140}
                  required
                  placeholder="e.g. Standard MRL Tower Installation"
                />
              </Field>
              <Field label="Template category">
                <select name="category_label" defaultValue="Installation">
                  {[
                    "Installation",
                    "Modernization",
                    "AMC & Maintenance",
                    "Commissioning",
                    "Emergency Repair",
                    "General",
                  ].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Default requirement title">
                <input
                  name="title"
                  minLength={8}
                  maxLength={180}
                  required
                  placeholder="Elevator installation manpower — multi-shaft tower"
                />
              </Field>
              <Field label="Work category">
                <select name="category_id">
                  {taxonomy.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Primary manpower role">
                <select name="role_id">
                  {taxonomy.roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Default role quantity">
                <input
                  name="quantity"
                  type="number"
                  min="1"
                  max="1000"
                  defaultValue="2"
                  required
                />
              </Field>
              <Field label="Minimum experience (years)">
                <input
                  name="min_experience"
                  type="number"
                  min="0"
                  max="60"
                  defaultValue="2"
                  required
                />
              </Field>
              <Field label="Default city">
                <input name="city" defaultValue="Mumbai" required />
              </Field>
              <Field label="Default state">
                <input name="state" defaultValue="Maharashtra" required />
              </Field>
              <Field label="Duration">
                <input name="duration" defaultValue="30 days" required />
              </Field>
              <Field label="Rate basis">
                <select name="rate_basis" defaultValue="DAY">
                  {rateBases.map((r) => (
                    <option key={r} value={r}>
                      {label(r)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Min / Max rate (INR)">
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    name="min_rate"
                    type="number"
                    min="0"
                    defaultValue="1500"
                    required
                  />
                  <input
                    name="max_rate"
                    type="number"
                    min="0"
                    defaultValue="2500"
                    required
                  />
                </div>
              </Field>
            </div>
            <Field label="Default project overview">
              <textarea
                name="description"
                minLength={30}
                required
                rows={2}
                placeholder="Reusable scope summary for this elevator project type…"
              />
            </Field>
            <Field label="Default scope of work">
              <textarea
                name="scope"
                minLength={20}
                required
                rows={2}
                placeholder="Guide rails, shaft wiring, cabin assembly, testing and handover…"
              />
            </Field>
            <Field label="Payment & safety defaults">
              <input
                name="payment_terms"
                defaultValue="Weekly / Net 15 after site engineer sign-off"
                required
              />
            </Field>
            <div className="actions" style={{ marginBottom: 12 }}>
              <label className="check">
                <input name="individuals" type="checkbox" defaultChecked />
                Accept individual workers
              </label>
              <label className="check">
                <input name="vendors" type="checkbox" defaultChecked />
                Accept manpower vendors
              </label>
              <label className="check">
                <input name="is_urgent" type="checkbox" />
                Default urgent mobilization
              </label>
            </div>
            <button className="button" disabled={busy}>
              {busy ? "Saving template…" : "Save template"}
            </button>
          </form>
        </section>
      )}

      {jobs.length > 0 && (
        <section className="panel" style={{ marginBottom: 24 }}>
          <h2>Save an existing requirement as a template</h2>
          <p>
            Copies roles, qualifications, commercial terms, facilities and
            safety defaults only — never historical applications, proposals,
            deployments or private site addresses.
          </p>
          <form
            className="form-grid"
            onSubmit={async (e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const res = await submit("save_job_as_template", {
                job_id: String(fd.get("job_id") ?? ""),
                name: String(fd.get("name") ?? ""),
                category_label: String(fd.get("category_label") ?? "General"),
              });
              if (!res) return;
              setResult(res);
              if (res.success) {
                e.currentTarget.reset();
                router.refresh();
              }
            }}
          >
            <Field label="Source requirement">
              <select name="job_id" required>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title} ({j.city})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Template name">
              <input
                name="name"
                minLength={2}
                maxLength={140}
                required
                placeholder="Template name"
              />
            </Field>
            <Field label="Category">
              <input name="category_label" defaultValue="Standard Project" />
            </Field>
            <div style={{ display: "flex", alignItems: "flex-end" }}>
              <button className="button secondary" disabled={busy}>
                Save as template
              </button>
            </div>
          </form>
        </section>
      )}

      <Feedback result={result} />

      {!templates.length ? (
        <Empty
          title="No requirement templates saved yet"
          body="Create reusable blueprints for recurring installation, modernization or AMC manpower needs."
        />
      ) : (
        templates.map((tpl) => {
          const lines = Array.isArray(tpl.payload?.lines)
            ? (tpl.payload.lines as Array<{ quantity?: number }>)
            : [];
          const totalPeople = lines.reduce(
            (n, l) => n + Number(l.quantity ?? 0),
            0,
          );
          const isEditing = editingId === tpl.id;
          return (
            <article className="submission-card" key={tpl.id}>
              <div className="submission-top">
                <div>
                  <div className="badges" style={{ margin: "0 0 6px" }}>
                    <Badge tone="green">{tpl.category_label}</Badge>
                    <Badge>{lines.length} role line(s)</Badge>
                    {totalPeople > 0 && <Badge>{totalPeople} people</Badge>}
                    {Boolean(tpl.payload?.is_urgent) && (
                      <Badge tone="orange">Urgent template</Badge>
                    )}
                  </div>
                  <h2>{tpl.name}</h2>
                  <p>
                    {String(tpl.payload?.title ?? "")} ·{" "}
                    {String(tpl.payload?.city ?? "")},{" "}
                    {String(tpl.payload?.state ?? "")} · Updated{" "}
                    {date(tpl.updated_at)}
                  </p>
                </div>
              </div>
              <div className="actions">
                <Link
                  className="button small"
                  href={`/dashboard/requirements/new?template=${tpl.id}`}
                >
                  Create requirement from template
                </Link>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => setEditingId(isEditing ? null : tpl.id)}
                >
                  {isEditing ? "Close" : "Rename / edit"}
                </button>
                <button
                  type="button"
                  className="button secondary small"
                  disabled={busy}
                  onClick={async () => {
                    const res = await submit("duplicate_template", {
                      id: tpl.id,
                    });
                    if (res) {
                      setResult(res);
                      if (res.success) router.refresh();
                    }
                  }}
                >
                  <Copy size={14} /> Duplicate
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={async () => {
                    if (!confirm("Delete this unused template?")) return;
                    const res = await submit("delete_template", { id: tpl.id });
                    if (res) {
                      setResult(res);
                      if (res.success) router.refresh();
                    }
                  }}
                >
                  <Trash2 size={14} /> Delete
                </button>
              </div>
              {isEditing && (
                <form
                  style={{
                    marginTop: 14,
                    paddingTop: 14,
                    borderTop: "1px solid var(--line)",
                  }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    const res = await submit("save_template", {
                      id: tpl.id,
                      name: String(fd.get("name") ?? tpl.name),
                      category_label: String(
                        fd.get("category_label") ?? tpl.category_label,
                      ),
                      payload: {
                        ...tpl.payload,
                        title: String(
                          fd.get("title") ?? tpl.payload?.title ?? "",
                        ),
                        payment_terms: String(
                          fd.get("payment_terms") ??
                            tpl.payload?.payment_terms ??
                            "",
                        ),
                      },
                    });
                    if (res) {
                      setResult(res);
                      if (res.success) {
                        setEditingId(null);
                        router.refresh();
                      }
                    }
                  }}
                >
                  <div className="form-grid">
                    <Field label="Template name">
                      <input name="name" defaultValue={tpl.name} required />
                    </Field>
                    <Field label="Category">
                      <input
                        name="category_label"
                        defaultValue={tpl.category_label}
                        required
                      />
                    </Field>
                    <Field label="Default requirement title">
                      <input
                        name="title"
                        defaultValue={String(tpl.payload?.title ?? "")}
                      />
                    </Field>
                    <Field label="Default payment terms">
                      <input
                        name="payment_terms"
                        defaultValue={String(tpl.payload?.payment_terms ?? "")}
                      />
                    </Field>
                  </div>
                  <button className="button small" disabled={busy}>
                    Update template
                  </button>
                </form>
              )}
            </article>
          );
        })
      )}
    </>
  );
}
