import Link from "next/link";
import {
  ArrowUpRight,
  MapPin,
  Users,
  CalendarDays,
  Home,
  ShieldCheck,
  Zap,
} from "lucide-react";
import type { Job } from "@/lib/domain";
import { money, date, label } from "@/lib/domain";
import { isUrgencyActive, type MatchExplanation } from "@/lib/matching";
import { Badge, Verified } from "./ui";
import { Avatar } from "./avatar";
export function JobCard({
  job,
  match,
}: {
  job: Job;
  match?: MatchExplanation;
}) {
  const total = job.job_roles.reduce((a, b) => a + b.quantity, 0);
  const urgent = isUrgencyActive(job);
  return (
    <article className="job-card">
      <div className="company-row">
        <Avatar profile={job.profiles} />
        <div>
          <strong>{job.profiles.name}</strong>
          {job.profiles.verified && <Verified />}
        </div>
      </div>
      <h3>
        <Link href={`/requirements/${job.id}`}>{job.title}</Link>
      </h3>
      <div className="meta-row">
        <MapPin size={15} />
        {job.city}, {job.state}
      </div>
      <div className="meta-row">
        <Users size={15} />
        {total} people needed <span>·</span> {job.duration}
      </div>
      <div className="meta-row">
        <CalendarDays size={15} />
        Starts {date(job.start_date)}
      </div>
      <div className="badges">
        {urgent && (
          <Badge tone="orange">
            <Zap size={12} />
            Urgent
            {job.mobilization_deadline
              ? ` · by ${date(job.mobilization_deadline)}`
              : ""}
          </Badge>
        )}
        <Badge>{job.categories.name}</Badge>
        {match && match.reasons.length > 0 && (
          <Badge tone={match.eligible ? "green" : "neutral"}>
            {match.eligible ? `${match.score}% match` : "Partial match"}
          </Badge>
        )}
        {job.accommodation === "YES" && (
          <Badge tone="green">
            <Home size={12} />
            Stay provided
          </Badge>
        )}
        {job.ppe === "YES" && (
          <Badge>
            <ShieldCheck size={12} />
            PPE
          </Badge>
        )}
      </div>
      {match && (match.reasons.length > 0 || match.mandatoryGaps.length > 0) && (
        <p style={{ fontSize: "0.8rem", marginBottom: 0 }}>
          {match.reasons.slice(0, 2).join(" · ")}
          {match.mandatoryGaps.length > 0
            ? ` (Check: ${match.mandatoryGaps[0]})`
            : ""}
        </p>
      )}
      <div className="card-footer">
        <div className="rate">
          {money(job.min_rate)}–{money(job.max_rate)}
          <small>
            {job.rate_basis === "NEGOTIATED"
              ? "Negotiable"
              : job.rate_basis === "PROJECT"
                ? "fixed project budget"
                : `per person / ${label(job.rate_basis).toLowerCase()}`}
          </small>
        </div>
        <Link href={`/requirements/${job.id}`}>
          View work <ArrowUpRight size={16} />
        </Link>
      </div>
    </article>
  );
}
