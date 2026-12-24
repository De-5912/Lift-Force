-- Operation Liftwork III: Commercial Feature Expansion
-- Forward-only, strictly additive migration preserving all 8 prior migrations,
-- existing accounts/UUIDs, RLS boundaries, and Android backend compatibility.

-- 1. Urgent requirement metadata on public.jobs (backward-compatible)
alter table public.jobs
  add column is_urgent boolean not null default false,
  add column mobilization_deadline date;

alter table public.jobs
  add constraint jobs_mobilization_deadline_valid
  check (mobilization_deadline is null or mobilization_deadline <= end_date);

create index jobs_urgent_open on public.jobs(is_urgent, mobilization_deadline, start_date)
  where status = 'OPEN';

-- 2. Categorized notifications + anti-flooding dedupe key
alter table public.notifications
  add column category text not null default 'GENERAL'
    check (category in ('APPLICATION','PROPOSAL','INVITATION','NEGOTIATION','MESSAGE','DEPLOYMENT','VERIFICATION','ADMIN','GENERAL')),
  add column dedupe_key text;

create index notifications_user_category on public.notifications(user_id, category, read_at, created_at desc);

-- 3. User notification preferences & dismissible onboarding state
create table public.user_preferences (
  user_id uuid primary key references public.accounts(id) on delete cascade,
  notification_prefs jsonb not null default '{"APPLICATION":true,"PROPOSAL":true,"INVITATION":true,"NEGOTIATION":true,"MESSAGE":true,"DEPLOYMENT":true,"VERIFICATION":true,"ADMIN":true}'::jsonb,
  onboarding_dismissed boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.user_preferences enable row level security;
revoke all on public.user_preferences from public,anon,authenticated;
grant select on public.user_preferences to authenticated;
create policy user_preferences_read on public.user_preferences
  for select to authenticated using (user_id = (select private.account_id()));

-- 4. Preferred manpower network (strictly private to owning company)
create table public.preferred_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.profiles(id) on delete cascade,
  contact_id uuid not null references public.profiles(id) on delete cascade,
  category text not null default 'General' check (length(btrim(category)) between 1 and 80),
  labels text[] not null default '{}' check (coalesce(array_length(labels, 1), 0) <= 10),
  private_notes text not null default '' check (length(private_notes) <= 3000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, contact_id),
  check (company_id <> contact_id)
);
alter table public.preferred_contacts enable row level security;
revoke all on public.preferred_contacts from public,anon,authenticated;
grant select on public.preferred_contacts to authenticated;
create policy preferred_contacts_read on public.preferred_contacts
  for select to authenticated
  using (company_id = (select private.account_id()) and (select private.active_role()) = 'COMPANY');
create index preferred_contacts_company on public.preferred_contacts(company_id, updated_at desc);

-- 5. Direct worker invitations (parallel to vendor_requirement_invitations)
create table public.worker_invitations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.profiles(id) on delete cascade,
  worker_id uuid not null references public.profiles(id) on delete cascade,
  requirement_id uuid not null references public.jobs(id) on delete cascade,
  job_role_id uuid not null references public.job_roles(id) on delete cascade,
  message text not null default '' check (length(message) <= 2000),
  status text not null default 'PENDING' check (status in ('PENDING','ACCEPTED','DECLINED','WITHDRAWN','EXPIRED')),
  expires_at date,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (company_id <> worker_id)
);
alter table public.worker_invitations enable row level security;
revoke all on public.worker_invitations from public,anon,authenticated;
grant select on public.worker_invitations to authenticated;
create policy worker_invitations_read on public.worker_invitations
  for select to authenticated
  using ((select private.account_id()) in (company_id, worker_id) or (select private.is_admin()));
create unique index worker_invitations_active_unique
  on public.worker_invitations(company_id, worker_id, requirement_id, job_role_id)
  where status in ('PENDING','ACCEPTED');
create index worker_invitations_worker on public.worker_invitations(worker_id, status, created_at desc);
create index worker_invitations_company on public.worker_invitations(company_id, status, created_at desc);
create index worker_invitations_requirement on public.worker_invitations(requirement_id);

-- 6. Requirement templates (strictly private to owning company)
create table public.requirement_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 140),
  category_label text not null default 'General' check (length(btrim(category_label)) between 1 and 80),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.requirement_templates enable row level security;
revoke all on public.requirement_templates from public,anon,authenticated;
grant select on public.requirement_templates to authenticated;
create policy requirement_templates_read on public.requirement_templates
  for select to authenticated
  using (company_id = (select private.account_id()) and (select private.active_role()) = 'COMPANY');
create index requirement_templates_company on public.requirement_templates(company_id, updated_at desc);

-- 7. Structured commercial negotiations (offers & counteroffers with immutable accepted terms)
create table public.commercial_offers (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  application_id uuid references public.applications(id) on delete cascade,
  proposal_id uuid references public.proposals(id) on delete cascade,
  company_id uuid not null references public.profiles(id) on delete cascade,
  counterparty_id uuid not null references public.profiles(id) on delete cascade,
  proposed_by uuid not null references public.profiles(id),
  revision integer not null check (revision >= 1),
  parent_offer_id uuid references public.commercial_offers(id),
  status text not null default 'OPEN' check (status in ('OPEN','COUNTERED','ACCEPTED','REJECTED','WITHDRAWN','SUPERSEDED')),
  roles_snapshot jsonb not null default '[]'::jsonb,
  rate numeric(12,2) not null check (rate >= 0),
  rate_basis text not null check (rate_basis in ('DAY','SHIFT','MONTH','HOUR','PROJECT','NEGOTIATED')),
  mobilization_date date not null,
  engagement_duration text not null check (length(btrim(engagement_duration)) between 1 and 120),
  overtime_terms text not null default '' check (length(overtime_terms) <= 500),
  accommodation text not null default 'NEGOTIABLE' check (accommodation in ('YES','NO','NEGOTIABLE')),
  transportation text not null default 'NEGOTIABLE' check (transportation in ('YES','NO','NEGOTIABLE')),
  food text not null default 'NEGOTIABLE' check (food in ('YES','NO','NEGOTIABLE')),
  other_facilities text not null default '' check (length(other_facilities) <= 500),
  payment_terms text not null check (length(btrim(payment_terms)) between 2 and 1000),
  additional_conditions text not null default '' check (length(additional_conditions) <= 2000),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.profiles(id),
  check (num_nonnulls(application_id, proposal_id) = 1),
  check (proposed_by in (company_id, counterparty_id))
);
alter table public.commercial_offers enable row level security;
revoke all on public.commercial_offers from public,anon,authenticated;
grant select on public.commercial_offers to authenticated;
create policy commercial_offers_read on public.commercial_offers
  for select to authenticated
  using ((select private.account_id()) in (company_id, counterparty_id) or (select private.is_admin()));
create unique index commercial_offers_one_open_app on public.commercial_offers(application_id)
  where application_id is not null and status = 'OPEN';
create unique index commercial_offers_one_open_prop on public.commercial_offers(proposal_id)
  where proposal_id is not null and status = 'OPEN';
create unique index commercial_offers_one_accepted_app on public.commercial_offers(application_id)
  where application_id is not null and status = 'ACCEPTED';
create unique index commercial_offers_one_accepted_prop on public.commercial_offers(proposal_id)
  where proposal_id is not null and status = 'ACCEPTED';
create index commercial_offers_job on public.commercial_offers(job_id, created_at desc);
create index commercial_offers_participants on public.commercial_offers(company_id, counterparty_id, status);

-- Link final agreed offer to deployments (nullable for backward compatibility)
alter table public.deployments
  add column agreed_offer_id uuid references public.commercial_offers(id);

create function private.guard_accepted_offer() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'ACCEPTED' then
    raise exception 'Accepted commercial terms cannot be modified or removed';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function private.guard_accepted_offer() from public,anon,authenticated;
create trigger guard_accepted_offer before update or delete on public.commercial_offers
  for each row execute function private.guard_accepted_offer();

-- 8. Availability calendars (declared availability windows; verified commitments stay in deployments)
create table public.availability_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  status text not null check (status in ('AVAILABLE','UNAVAILABLE','PARTIAL')),
  available_headcount integer check (available_headcount is null or available_headcount between 0 and 10000),
  title text not null default '' check (length(title) <= 180),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
alter table public.availability_blocks enable row level security;
revoke all on public.availability_blocks from public,anon,authenticated;
grant select on public.availability_blocks to authenticated;
create policy availability_blocks_read on public.availability_blocks
  for select to authenticated
  using ((select private.active_role()) is not null and private.profile_visible(user_id));
create index availability_blocks_user_dates on public.availability_blocks(user_id, start_date, end_date);

-- 9. Saved searches (private per user)
create table public.saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.accounts(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 120),
  target text not null check (target in ('requirements','manpower','workers','vendors')),
  filters jsonb not null default '{}'::jsonb,
  last_checked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.saved_searches enable row level security;
revoke all on public.saved_searches from public,anon,authenticated;
grant select on public.saved_searches to authenticated;
create policy saved_searches_read on public.saved_searches
  for select to authenticated using (user_id = (select private.account_id()));
create index saved_searches_user on public.saved_searches(user_id, updated_at desc);

-- 10. Recently viewed records (strictly private per user)
create table public.recent_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.accounts(id) on delete cascade,
  entity_type text not null check (entity_type in ('worker','vendor','requirement','manpower')),
  entity_id uuid not null,
  viewed_at timestamptz not null default now(),
  unique (user_id, entity_type, entity_id)
);
alter table public.recent_views enable row level security;
revoke all on public.recent_views from public,anon,authenticated;
grant select on public.recent_views to authenticated;
create policy recent_views_read on public.recent_views
  for select to authenticated using (user_id = (select private.account_id()));
create index recent_views_user_time on public.recent_views(user_id, viewed_at desc);

-- 11. Project activity timeline events (participant-scoped RLS)
create table public.project_events (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.jobs(id) on delete cascade,
  actor_id uuid references public.profiles(id),
  subject_id uuid references public.profiles(id),
  event_type text not null check (length(event_type) between 2 and 60),
  visibility text not null default 'OWNER' check (visibility in ('OWNER','PARTICIPANT','ADMIN')),
  summary text not null check (length(summary) between 2 and 300),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.project_events enable row level security;
revoke all on public.project_events from public,anon,authenticated;
grant select on public.project_events to authenticated;
create policy project_events_read on public.project_events
  for select to authenticated
  using (
    (select private.is_admin())
    or (visibility in ('OWNER','PARTICIPANT') and private.owns_job(job_id))
    or (visibility = 'PARTICIPANT' and (select private.account_id()) in (actor_id, subject_id))
  );
create index project_events_job_time on public.project_events(job_id, created_at desc);

-- 12. Extend job visibility so invited workers & vendors can always inspect invited requirements
-- while keeping company isolation intact.
create or replace function private.job_visible(j uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.account_id() is not null and exists (
    select 1 from public.jobs job
    where job.id = j and case private.active_role()
      when 'ADMIN' then true
      when 'COMPANY' then job.owner_id = private.account_id()
      when 'WORKER' then (
        (job.status = 'OPEN' and job.deadline >= current_date
          and exists (select 1 from public.accounts owner where owner.id = job.owner_id and not owner.suspended))
        or private.has_submission(j) or private.has_deployment(j)
        or exists (select 1 from public.worker_invitations wi where wi.requirement_id = j and wi.worker_id = private.account_id())
      )
      when 'VENDOR' then (
        (job.status = 'OPEN' and job.deadline >= current_date
          and exists (select 1 from public.accounts owner where owner.id = job.owner_id and not owner.suspended))
        or private.has_submission(j) or private.has_deployment(j)
        or exists (select 1 from public.vendor_requirement_invitations vi where vi.requirement_id = j and vi.vendor_id = private.account_id())
      )
      else false
    end
  )
$$;

-- 13. Close pending worker invitations when a requirement is cancelled
create function private.close_cancelled_worker_invitations() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.notifications(user_id, title, href, category)
    select distinct worker_id, 'Invited requirement cancelled: ' || new.title, '/dashboard/invitations', 'INVITATION'
    from public.worker_invitations where requirement_id = new.id and status = 'PENDING';
  update public.worker_invitations set status = 'WITHDRAWN', responded_at = now()
    where requirement_id = new.id and status = 'PENDING';
  return new;
end $$;
revoke all on function private.close_cancelled_worker_invitations() from public,anon,authenticated;
create trigger close_cancelled_worker_invitations after update of status on public.jobs
  for each row when (old.status is distinct from new.status and new.status = 'CANCELLED')
  execute function private.close_cancelled_worker_invitations();

-- 14. Categorized, preference-aware & deduped notification helper (never suppresses VERIFICATION or ADMIN)
create function private.notify_cat(u uuid, t text, h text, cat text default 'GENERAL', dkey text default null)
returns void language plpgsql set search_path = '' as $$
declare
  prefs jsonb;
  allowed boolean := true;
begin
  if cat not in ('VERIFICATION','ADMIN') then
    select notification_prefs into prefs from public.user_preferences where user_id = u;
    if prefs is not null and (prefs ? cat) and (prefs->>cat)::boolean = false then
      allowed := false;
    end if;
  end if;
  if not allowed then return; end if;

  if dkey is not null then
    update public.notifications
      set title = t, href = h, created_at = now()
      where user_id = u and dedupe_key = dkey and read_at is null
        and created_at > now() - interval '10 minutes';
    if found then return; end if;
  end if;
  insert into public.notifications(user_id, title, href, category, dedupe_key)
    values (u, t, h, cat, dkey);
end $$;
revoke all on function private.notify_cat(uuid,text,text,text,text) from public,anon,authenticated;

-- 15. Project event recorder helper
create function private.log_event(
  p_job_id uuid, p_actor_id uuid, p_subject_id uuid,
  p_event_type text, p_visibility text, p_summary text,
  p_metadata jsonb default '{}'::jsonb
) returns void language sql set search_path = '' as $$
  insert into public.project_events(job_id, actor_id, subject_id, event_type, visibility, summary, metadata)
  values (p_job_id, p_actor_id, p_subject_id, p_event_type, p_visibility, p_summary, coalesce(p_metadata, '{}'::jsonb))
$$;
revoke all on function private.log_event(uuid,uuid,uuid,text,text,text,jsonb) from public,anon,authenticated;

-- 16. Helper to sanitize a job into a reusable template payload (never includes submissions/deployments/participants)
create function private.build_job_template_payload(p_job_id uuid, p_owner_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  j public.jobs;
  role_lines jsonb;
  skill_ids jsonb;
begin
  select * into j from public.jobs where id = p_job_id and owner_id = p_owner_id;
  if not found then raise exception 'Requirement access denied'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'role_id', role_id,
    'quantity', quantity,
    'min_experience', min_experience,
    'certifications', coalesce(certifications, ''),
    'desired_skills', coalesce(desired_skills, ''),
    'budget', coalesce(budget, 0)
  )), '[]'::jsonb) into role_lines from public.job_roles where job_id = j.id;

  select coalesce(jsonb_agg(skill_id), '[]'::jsonb) into skill_ids
    from public.job_skills where job_id = j.id;

  return jsonb_build_object(
    'title', j.title,
    'description', j.description,
    'scope', j.scope,
    'category_id', j.category_id,
    'city', j.city,
    'state', j.state,
    'site_name', j.site_name,
    'duration', j.duration,
    'shift', j.shift,
    'hours', j.hours,
    'rate_basis', j.rate_basis,
    'min_rate', j.min_rate,
    'max_rate', j.max_rate,
    'payment_terms', j.payment_terms,
    'individuals', j.individuals,
    'vendors', j.vendors,
    'accommodation', j.accommodation,
    'food', j.food,
    'travel', j.travel,
    'ppe', j.ppe,
    'tools', j.tools,
    'safety', j.safety,
    'project_type', coalesce(j.project_type, ''),
    'elevator_type', coalesce(j.elevator_type, ''),
    'elevator_count', coalesce(j.elevator_count, 0),
    'overtime', coalesce(j.overtime, false),
    'overtime_rate', coalesce(j.overtime_rate, 0),
    'uniform', coalesce(j.uniform, 'NO'),
    'local_transport', coalesce(j.local_transport, 'NO'),
    'certifications', coalesce(j.certifications, ''),
    'documents_required', coalesce(j.documents_required, ''),
    'preferred_locations', coalesce(j.preferred_locations, ''),
    'min_team_size', coalesce(j.min_team_size, 1),
    'max_team_size', coalesce(j.max_team_size, 10000),
    'is_urgent', j.is_urgent,
    'skills', skill_ids,
    'lines', role_lines
  );
end $$;
revoke all on function private.build_job_template_payload(uuid,uuid) from public,anon,authenticated;

-- 17. Structured commercial offers helper (submit / counteroffer / accept / reject / withdraw)
create function private.handle_offer_command(c jsonb, actor uuid, actor_role public.account_role)
returns jsonb language plpgsql set search_path = '' as $$
declare
  op text := c->>'op';
  app public.applications;
  prop public.proposals;
  job public.jobs;
  existing_open public.commercial_offers;
  offer public.commercial_offers;
  prev_rev integer := 0;
  v_company uuid;
  v_counterparty uuid;
  v_job_id uuid;
  v_app_id uuid;
  v_prop_id uuid;
  v_roles jsonb := '[]'::jsonb;
  v_id uuid;
  v_action text;
  v_item jsonb;
  v_role_qty integer;
  v_role_filled integer;
  v_role_cap integer;
  v_job_role_id uuid;
  v_offer_total integer := 0;
  v_vendor_team integer := 0;
  v_other uuid;
begin
  if op = 'submit_offer' then
    v_app_id := nullif(c->>'application_id', '')::uuid;
    v_prop_id := nullif(c->>'proposal_id', '')::uuid;
    if (v_app_id is null) = (v_prop_id is null) then
      raise exception 'Specify either an application or a proposal for the offer';
    end if;

    if v_app_id is not null then
      select * into app from public.applications where id = v_app_id for update;
      if not found then raise exception 'Application not found'; end if;
      if app.status in ('REJECTED','WITHDRAWN','COMPLETED') then
        raise exception 'Negotiation is closed for this application';
      end if;
      select * into job from public.jobs where id = app.job_id for update;
      v_company := job.owner_id;
      v_counterparty := app.applicant_id;
      v_job_id := job.id;
      select jsonb_build_array(jsonb_build_object(
        'job_role_id', jr.id,
        'role_name', wr.name,
        'quantity', 1
      )) into v_roles
      from public.job_roles jr join public.worker_roles wr on wr.id = jr.role_id
      where jr.id = app.job_role_id;
    else
      select * into prop from public.proposals where id = v_prop_id for update;
      if not found then raise exception 'Proposal not found'; end if;
      if prop.status in ('REJECTED','WITHDRAWN','COMPLETED') then
        raise exception 'Negotiation is closed for this proposal';
      end if;
      select * into job from public.jobs where id = prop.job_id for update;
      v_company := job.owner_id;
      v_counterparty := prop.applicant_id;
      v_job_id := job.id;

      if jsonb_typeof(c->'roles') = 'array' and jsonb_array_length(c->'roles') > 0 then
        -- Validate proposed role quantities against requirement roles
        v_roles := '[]'::jsonb;
        for v_item in select * from jsonb_array_elements(c->'roles') loop
          v_job_role_id := (v_item->>'job_role_id')::uuid;
          v_role_qty := (v_item->>'quantity')::integer;
          if v_role_qty < 1 or v_role_qty > 1000 then
            raise exception 'Invalid offered manpower quantity';
          end if;
          select jr.quantity, jr.filled into v_role_cap, v_role_filled
            from public.job_roles jr where jr.id = v_job_role_id and jr.job_id = v_job_id;
          if not found then raise exception 'Role does not belong to this requirement'; end if;
          if v_role_qty > (v_role_cap - v_role_filled) and prop.status not in ('ACCEPTED','DEPLOYMENT_CONFIRMED') then
            raise exception 'Offered quantity exceeds remaining requirement capacity';
          end if;
          v_offer_total := v_offer_total + v_role_qty;
          v_roles := v_roles || jsonb_build_array(jsonb_build_object(
            'job_role_id', v_job_role_id,
            'role_name', (select wr.name from public.job_roles jr join public.worker_roles wr on wr.id = jr.role_id where jr.id = v_job_role_id),
            'quantity', v_role_qty
          ));
        end loop;
        select team_size into v_vendor_team from public.profiles where id = v_counterparty;
        if v_vendor_team > 0 and v_offer_total > v_vendor_team then
          raise exception 'Offered manpower exceeds vendor declared team size';
        end if;
      else
        select coalesce(jsonb_agg(jsonb_build_object(
          'job_role_id', pi.job_role_id,
          'role_name', wr.name,
          'quantity', pi.quantity
        )), '[]'::jsonb) into v_roles
        from public.proposal_items pi
        join public.job_roles jr on jr.id = pi.job_role_id
        join public.worker_roles wr on wr.id = jr.role_id
        where pi.proposal_id = prop.id;
      end if;
    end if;

    if actor not in (v_company, v_counterparty) then
      raise exception 'Commercial negotiation access denied';
    end if;
    if job.moderated_at is not null or job.status in ('CANCELLED','COMPLETED') then
      raise exception 'Negotiation is unavailable for this requirement';
    end if;

    -- Check accepted offer does not already exist
    if (v_app_id is not null and exists(select 1 from public.commercial_offers where application_id = v_app_id and status = 'ACCEPTED'))
       or (v_prop_id is not null and exists(select 1 from public.commercial_offers where proposal_id = v_prop_id and status = 'ACCEPTED')) then
      raise exception 'Commercial terms have already been accepted and locked';
    end if;

    -- Lock any open offer on this submission
    if v_app_id is not null then
      select * into existing_open from public.commercial_offers where application_id = v_app_id and status = 'OPEN' for update;
      select coalesce(max(revision), 0) into prev_rev from public.commercial_offers where application_id = v_app_id;
    else
      select * into existing_open from public.commercial_offers where proposal_id = v_prop_id and status = 'OPEN' for update;
      select coalesce(max(revision), 0) into prev_rev from public.commercial_offers where proposal_id = v_prop_id;
    end if;

    if existing_open.id is not null then
      if existing_open.proposed_by = actor then
        raise exception 'Wait for the other party to respond or withdraw your current offer before sending a revision';
      end if;
      update public.commercial_offers set status = 'COUNTERED', decided_at = now(), decided_by = actor
        where id = existing_open.id;
    end if;

    if (c->>'mobilization_date')::date < current_date then
      raise exception 'Mobilization date cannot be in the past';
    end if;

    insert into public.commercial_offers(
      job_id, application_id, proposal_id, company_id, counterparty_id, proposed_by,
      revision, parent_offer_id, status, roles_snapshot,
      rate, rate_basis, mobilization_date, engagement_duration, overtime_terms,
      accommodation, transportation, food, other_facilities, payment_terms, additional_conditions
    ) values (
      v_job_id, v_app_id, v_prop_id, v_company, v_counterparty, actor,
      prev_rev + 1, existing_open.id, 'OPEN', v_roles,
      (c->>'rate')::numeric, c->>'rate_basis', (c->>'mobilization_date')::date,
      btrim(c->>'engagement_duration'), coalesce(btrim(c->>'overtime_terms'), ''),
      coalesce(c->>'accommodation', 'NEGOTIABLE'), coalesce(c->>'transportation', 'NEGOTIABLE'),
      coalesce(c->>'food', 'NEGOTIABLE'), coalesce(btrim(c->>'other_facilities'), ''),
      btrim(c->>'payment_terms'), coalesce(btrim(c->>'additional_conditions'), '')
    ) returning id into v_id;

    -- Move proposal to NEGOTIATION / application to UNDER_REVIEW if still initial
    if v_prop_id is not null and prop.status in ('SUBMITTED','UNDER_REVIEW','SHORTLISTED') then
      update public.proposals set status = 'NEGOTIATION', updated_at = now() where id = v_prop_id;
    elsif v_app_id is not null and app.status = 'APPLIED' then
      update public.applications set status = 'UNDER_REVIEW', updated_at = now() where id = v_app_id;
    end if;

    v_other := case when actor = v_company then v_counterparty else v_company end;
    perform private.notify_cat(
      v_other,
      case when existing_open.id is not null then 'Counteroffer (Rev ' || (prev_rev + 1) || ') on ' || job.title
           else 'Commercial offer received on ' || job.title end,
      '/dashboard/offers',
      'NEGOTIATION',
      'offer:' || coalesce(v_app_id, v_prop_id)::text
    );
    perform private.log_event(
      v_job_id, actor, v_counterparty,
      case when existing_open.id is not null then 'OFFER_COUNTERED' else 'OFFER_SUBMITTED' end,
      'PARTICIPANT',
      case when existing_open.id is not null then 'Commercial counteroffer revision ' || (prev_rev + 1) || ' submitted'
           else 'Structured commercial offer submitted' end,
      jsonb_build_object('offer_id', v_id, 'revision', prev_rev + 1, 'rate', (c->>'rate')::numeric, 'rate_basis', c->>'rate_basis')
    );
    return jsonb_build_object('id', v_id, 'revision', prev_rev + 1, 'ok', true);
  end if;

  if op = 'respond_offer' then
    v_id := (c->>'id')::uuid;
    v_action := c->>'decision';
    select * into offer from public.commercial_offers where id = v_id for update;
    if not found then raise exception 'Commercial offer not found'; end if;
    if actor not in (offer.company_id, offer.counterparty_id) then
      raise exception 'Commercial offer access denied';
    end if;
    if offer.status <> 'OPEN' then
      raise exception 'Only the currently active offer revision can be acted upon';
    end if;
    select * into job from public.jobs where id = offer.job_id for update;

    if v_action = 'WITHDRAWN' then
      if actor <> offer.proposed_by then
        raise exception 'Only the party who sent this offer may withdraw it';
      end if;
      update public.commercial_offers set status = 'WITHDRAWN', decided_at = now(), decided_by = actor where id = offer.id;
      v_other := case when actor = offer.company_id then offer.counterparty_id else offer.company_id end;
      perform private.notify_cat(v_other, 'Commercial offer withdrawn: ' || job.title, '/dashboard/offers', 'NEGOTIATION');
      perform private.log_event(offer.job_id, actor, offer.counterparty_id, 'OFFER_WITHDRAWN', 'PARTICIPANT',
        'Offer revision ' || offer.revision || ' withdrawn', jsonb_build_object('offer_id', offer.id));
      return jsonb_build_object('id', offer.id, 'ok', true);
    end if;

    if actor = offer.proposed_by then
      raise exception 'You cannot accept or reject your own offer revision';
    end if;

    if v_action = 'REJECTED' then
      update public.commercial_offers set status = 'REJECTED', decided_at = now(), decided_by = actor where id = offer.id;
      perform private.notify_cat(offer.proposed_by, 'Commercial offer declined: ' || job.title, '/dashboard/offers', 'NEGOTIATION');
      perform private.log_event(offer.job_id, actor, offer.counterparty_id, 'OFFER_REJECTED', 'PARTICIPANT',
        'Offer revision ' || offer.revision || ' declined', jsonb_build_object('offer_id', offer.id));
      return jsonb_build_object('id', offer.id, 'ok', true);
    end if;

    if v_action = 'ACCEPTED' then
      if job.moderated_at is not null or job.status not in ('OPEN','CLOSED','IN_PROGRESS') or job.end_date < current_date then
        raise exception 'Requirement is no longer eligible for offer acceptance';
      end if;
      -- Ensure the underlying submission is still active
      if offer.application_id is not null then
        select * into app from public.applications where id = offer.application_id for update;
        if app.status in ('REJECTED','WITHDRAWN','COMPLETED') then
          raise exception 'Application is no longer active';
        end if;
        -- Sync agreed terms onto the application so selection/deployment reflects agreed rate & start date
        update public.applications
          set rate = offer.rate, rate_basis = offer.rate_basis, start_date = offer.mobilization_date, updated_at = now()
          where id = offer.application_id;
      else
        select * into prop from public.proposals where id = offer.proposal_id for update;
        if prop.status in ('REJECTED','WITHDRAWN','COMPLETED') then
          raise exception 'Proposal is no longer active';
        end if;
        -- Revalidate role quantities before locking agreed terms
        if jsonb_typeof(offer.roles_snapshot) = 'array' and jsonb_array_length(offer.roles_snapshot) > 0 then
          delete from public.proposal_items where proposal_id = offer.proposal_id;
          for v_item in select * from jsonb_array_elements(offer.roles_snapshot) loop
            v_job_role_id := (v_item->>'job_role_id')::uuid;
            v_role_qty := (v_item->>'quantity')::integer;
            select jr.quantity, jr.filled into v_role_cap, v_role_filled
              from public.job_roles jr where jr.id = v_job_role_id and jr.job_id = offer.job_id for update;
            if not found or v_role_qty < 1 or v_role_qty > (v_role_cap - v_role_filled) then
              raise exception 'Agreed manpower quantity exceeds currently available requirement capacity';
            end if;
            insert into public.proposal_items(proposal_id, job_role_id, quantity)
              values (offer.proposal_id, v_job_role_id, v_role_qty);
          end loop;
        end if;
        update public.proposals
          set rate = offer.rate, rate_basis = offer.rate_basis, start_date = offer.mobilization_date,
              terms = offer.payment_terms || case when offer.additional_conditions <> '' then E'\n' || offer.additional_conditions else '' end,
              updated_at = now()
          where id = offer.proposal_id;
      end if;

      update public.commercial_offers set status = 'ACCEPTED', decided_at = now(), decided_by = actor where id = offer.id;
      -- If a deployment already exists for this submission, attach agreed_offer_id
      update public.deployments set agreed_offer_id = offer.id
        where (offer.application_id is not null and application_id = offer.application_id)
           or (offer.proposal_id is not null and proposal_id = offer.proposal_id);

      perform private.notify_cat(offer.proposed_by, 'Commercial terms accepted: ' || job.title, '/dashboard/offers', 'NEGOTIATION');
      perform private.log_event(offer.job_id, actor, offer.counterparty_id, 'OFFER_ACCEPTED', 'PARTICIPANT',
        'Commercial offer revision ' || offer.revision || ' accepted and locked',
        jsonb_build_object('offer_id', offer.id, 'rate', offer.rate, 'rate_basis', offer.rate_basis));
      return jsonb_build_object('id', offer.id, 'ok', true);
    end if;

    raise exception 'Invalid offer decision';
  end if;

  raise exception 'Unknown offer operation';
end $$;
revoke all on function private.handle_offer_command(jsonb,uuid,public.account_role) from public,anon,authenticated;

-- 18. Unified Operation Liftwork III command dispatcher wrapping private.commercial_command
create function private.expansion_command(c jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.account_id();
  actor_role public.account_role := private.active_role();
  op text := c->>'op';
  key_id uuid := nullif(c->>'request_id', '')::uuid;
  fingerprint text;
  receipt private.command_receipts;
  was_replay boolean := false;
  result jsonb;
  hits integer;
  v_id uuid;
  v_job public.jobs;
  v_role public.job_roles;
  v_worker_role public.account_role;
  v_worker_suspended boolean;
  v_target_role public.account_role;
  v_inv public.worker_invitations;
  v_tpl public.requirement_templates;
  v_offer_id uuid;
  v_conv_id uuid;
  v_sub_applicant uuid;
  v_sub_job uuid;
  v_dep_applicant uuid;
  v_dep_job uuid;
  v_labels text[];
  v_prefs jsonb;
  is_new_op boolean := op in (
    'save_preferred_contact','remove_preferred_contact',
    'invite_worker','worker_invitation_status',
    'save_template','save_job_as_template','duplicate_template','delete_template',
    'submit_offer','respond_offer',
    'save_availability_block','delete_availability_block',
    'save_search','touch_saved_search','delete_saved_search',
    'record_view','clear_recent_views',
    'mark_notification_read','update_preferences'
  );
begin
  if actor is null or actor_role is null then
    raise exception 'Authentication required or account suspended';
  end if;
  if octet_length(c::text) > 120000 then
    raise exception 'Request too large';
  end if;

  if not is_new_op then
    -- Guard edit_requirement against existing worker invitations too
    if op = 'edit_requirement' and actor_role = 'COMPANY' then
      if exists(select 1 from public.worker_invitations where requirement_id = (c->>'id')::uuid) then
        raise exception 'Requirements with responses, invitations or moderation history cannot be edited. Duplicate to start a revised requirement.';
      end if;
    end if;

    -- Detect idempotent retry replay before calling commercial_command
    if key_id is not null then
      was_replay := exists(select 1 from private.command_receipts where actor_id = actor and request_id = key_id);
    end if;

    result := private.commercial_command(c);

    if not was_replay then
      -- Apply additive urgency fields on create_job / edit_requirement
      if op in ('create_job','edit_requirement') and actor_role = 'COMPANY' then
        v_id := coalesce(nullif(result->>'id','')::uuid, nullif(c->>'id','')::uuid);
        if v_id is not null and (c ? 'is_urgent' or c ? 'mobilization_deadline') then
          update public.jobs
            set is_urgent = coalesce((c->>'is_urgent')::boolean, false),
                mobilization_deadline = case when coalesce((c->>'is_urgent')::boolean, false)
                  then nullif(c->>'mobilization_deadline', '')::date else null end
            where id = v_id and owner_id = actor;
        end if;
        if v_id is not null then
          perform private.log_event(
            v_id, actor, null,
            case when op = 'create_job' then
              case when coalesce((c->>'publish')::boolean, false) then 'REQUIREMENT_PUBLISHED' else 'REQUIREMENT_CREATED' end
            else 'REQUIREMENT_EDITED' end,
            'OWNER',
            case when op = 'create_job' then
              case when coalesce((c->>'publish')::boolean, false) then 'Requirement created and published' else 'Requirement saved as draft' end
            else 'Requirement details amended prior to responses' end
          );
        end if;
      elsif op = 'job_status' and actor_role = 'COMPANY' then
        v_id := (c->>'id')::uuid;
        perform private.log_event(
          v_id, actor, null,
          case when c->>'status' = 'COMPLETED' then 'REQUIREMENT_COMPLETED'
               when c->>'status' = 'OPEN' then 'REQUIREMENT_PUBLISHED'
               else 'REQUIREMENT_STATUS_CHANGED' end,
          'OWNER',
          'Requirement status changed to ' || (c->>'status')
        );
      elsif op = 'submit' then
        v_sub_job := (c->>'job_id')::uuid;
        if c->>'kind' = 'application' then
          update public.worker_invitations
            set status = 'ACCEPTED', responded_at = now()
            where requirement_id = v_sub_job and worker_id = actor and status = 'PENDING';
          perform private.log_event(v_sub_job, actor, actor, 'APPLICATION_SUBMITTED', 'PARTICIPANT', 'Individual worker submitted application');
        else
          perform private.log_event(v_sub_job, actor, actor, 'PROPOSAL_SUBMITTED', 'PARTICIPANT', 'Manpower vendor submitted proposal');
        end if;
      elsif op = 'invite_vendor' and actor_role = 'COMPANY' then
        perform private.log_event((c->>'requirement_id')::uuid, actor, null, 'VENDOR_INVITED', 'OWNER', 'Manpower vendor invited from listing');
      elsif op = 'submission_status' then
        if c->>'kind' = 'application' then
          select job_id, applicant_id into v_sub_job, v_sub_applicant from public.applications where id = (c->>'id')::uuid;
          if c->>'status' = 'SELECTED' then
            select id into v_offer_id from public.commercial_offers where application_id = (c->>'id')::uuid and status = 'ACCEPTED' limit 1;
            if v_offer_id is not null then
              update public.deployments set agreed_offer_id = v_offer_id where application_id = (c->>'id')::uuid;
            end if;
            perform private.log_event(v_sub_job, actor, v_sub_applicant, 'SELECTION_MADE', 'PARTICIPANT', 'Individual worker selected for deployment');
          end if;
        else
          select job_id, applicant_id into v_sub_job, v_sub_applicant from public.proposals where id = (c->>'id')::uuid;
          if c->>'status' = 'ACCEPTED' then
            select id into v_offer_id from public.commercial_offers where proposal_id = (c->>'id')::uuid and status = 'ACCEPTED' limit 1;
            if v_offer_id is not null then
              update public.deployments set agreed_offer_id = v_offer_id where proposal_id = (c->>'id')::uuid;
            end if;
            perform private.log_event(v_sub_job, actor, v_sub_applicant, 'SELECTION_MADE', 'PARTICIPANT', 'Vendor proposal accepted and manpower allocated');
          end if;
        end if;
      elsif op = 'release_selection' then
        select job_id, applicant_id into v_dep_job, v_dep_applicant from public.deployments where id = (c->>'id')::uuid;
        if v_dep_job is not null then
          perform private.log_event(v_dep_job, actor, v_dep_applicant, 'SELECTION_RELEASED', 'PARTICIPANT', 'Unconfirmed selection released and manpower capacity restored');
        end if;
      elsif op = 'deployment' then
        select job_id, applicant_id into v_dep_job, v_dep_applicant from public.deployments where id = (c->>'id')::uuid;
        if v_dep_job is not null then
          perform private.log_event(
            v_dep_job, actor, v_dep_applicant,
            case when c->>'status' = 'CONFIRMED' then 'DEPLOYMENT_CONFIRMED' else 'DEPLOYMENT_COMPLETED' end,
            'PARTICIPANT',
            case when c->>'status' = 'CONFIRMED' then 'Deployment confirmed for mobilization' else 'Deployment marked completed' end
          );
        end if;
      elsif op = 'restore_requirement' and actor_role = 'ADMIN' then
        perform private.log_event((c->>'id')::uuid, actor, null, 'MODERATION_ACTION', 'ADMIN', 'Moderator lifted requirement hold');
      elsif op = 'moderate' and actor_role = 'ADMIN' and c->>'action' = 'close_job' then
        perform private.log_event((c->>'id')::uuid, actor, null, 'MODERATION_ACTION', 'ADMIN', 'Moderator closed requirement');
      end if;
    end if;

    return result;
  end if;

  -- Idempotency receipt handling for new Liftwork III commands
  if key_id is not null then
    fingerprint := encode(sha256(convert_to((c - 'request_id')::text, 'UTF8')), 'hex');
    perform pg_advisory_xact_lock(hashtext(actor::text), hashtext(key_id::text));
    select * into receipt from private.command_receipts r where r.actor_id = actor and r.request_id = key_id;
    if found then
      if receipt.input_fingerprint <> fingerprint then
        raise exception 'This request was already used for a different operation';
      end if;
      return receipt.result;
    end if;
  end if;

  -- Rate limiting (skip view tracking so normal browsing is never throttled)
  if op <> 'record_view' then
    insert into private.rate_limits(user_id, window_start, hits) values (actor, now(), 1)
      on conflict (user_id) do update set
        hits = case when rate_limits.window_start < now() - interval '1 minute' then 1 else rate_limits.hits + 1 end,
        window_start = case when rate_limits.window_start < now() - interval '1 minute' then now() else rate_limits.window_start end
      returning rate_limits.hits into hits;
    if hits > 60 then raise exception 'Too many requests. Please wait a minute.'; end if;
  end if;

  -- Preferred manpower network
  if op = 'save_preferred_contact' then
    if actor_role <> 'COMPANY' then raise exception 'Only companies can manage a preferred manpower network'; end if;
    select role, suspended into v_target_role, v_worker_suspended from public.accounts where id = (c->>'contact_id')::uuid;
    if not found or v_worker_suspended or v_target_role not in ('WORKER','VENDOR') then
      raise exception 'Only active worker or vendor profiles can be saved to your network';
    end if;
    select coalesce(array_agg(distinct btrim(val)), '{}') into v_labels
      from jsonb_array_elements_text(coalesce(c->'labels', '[]'::jsonb)) val
      where length(btrim(val)) between 1 and 40;
    if coalesce(array_length(v_labels, 1), 0) > 10 then
      raise exception 'Use at most 10 labels per preferred contact';
    end if;
    insert into public.preferred_contacts(company_id, contact_id, category, labels, private_notes, updated_at)
      values (
        actor, (c->>'contact_id')::uuid,
        coalesce(nullif(btrim(c->>'category'), ''), 'General'),
        v_labels, coalesce(c->>'private_notes', ''), now()
      )
      on conflict (company_id, contact_id) do update set
        category = excluded.category,
        labels = excluded.labels,
        private_notes = excluded.private_notes,
        updated_at = now()
      returning id into v_id;
    result := jsonb_build_object('id', v_id, 'ok', true);

  elsif op = 'remove_preferred_contact' then
    if actor_role <> 'COMPANY' then raise exception 'Company access required'; end if;
    delete from public.preferred_contacts
      where company_id = actor and contact_id = (c->>'contact_id')::uuid
      returning id into v_id;
    if not found then raise exception 'Preferred contact not found'; end if;
    result := jsonb_build_object('id', v_id, 'ok', true);

  -- Direct worker invitations
  elsif op = 'invite_worker' then
    if actor_role <> 'COMPANY' then raise exception 'Only companies can invite workers'; end if;
    select * into v_job from public.jobs where id = (c->>'requirement_id')::uuid and owner_id = actor for update;
    if not found then raise exception 'Requirement access denied'; end if;
    if v_job.moderated_at is not null or v_job.status <> 'OPEN' or v_job.deadline < current_date then
      raise exception 'Only open requirements before their deadline can send invitations';
    end if;
    if not v_job.individuals then
      raise exception 'This requirement is not configured to accept individual workers';
    end if;
    select * into v_role from public.job_roles where id = (c->>'job_role_id')::uuid and job_id = v_job.id for update;
    if not found then raise exception 'Selected role does not belong to this requirement'; end if;
    if v_role.filled >= v_role.quantity then
      raise exception 'This manpower role is already filled';
    end if;
    select role, suspended into v_worker_role, v_worker_suspended from public.accounts where id = (c->>'worker_id')::uuid for update;
    if not found or v_worker_suspended or v_worker_role <> 'WORKER' then
      raise exception 'Selected profile is not an active individual worker';
    end if;
    if exists(select 1 from public.applications where job_id = v_job.id and applicant_id = (c->>'worker_id')::uuid) then
      raise exception 'This worker has already applied to this requirement';
    end if;
    -- Prevent inviting a worker with a conflicting active deployment on overlapping project dates
    if exists(
      select 1 from public.deployments d join public.jobs dj on dj.id = d.job_id
      where d.applicant_id = (c->>'worker_id')::uuid and d.status in ('SELECTED','CONFIRMED')
        and dj.end_date >= v_job.start_date and dj.start_date <= v_job.end_date
    ) then
      raise exception 'This worker already has an overlapping project commitment on these dates';
    end if;

    insert into public.worker_invitations(company_id, worker_id, requirement_id, job_role_id, message, status, expires_at)
      values (actor, (c->>'worker_id')::uuid, v_job.id, v_role.id, coalesce(btrim(c->>'message'), ''), 'PENDING', v_job.deadline)
      returning id into v_id;

    -- Ensure a conversation exists so company & worker can message directly about the invitation
    insert into public.conversations(job_id, company_id, applicant_id)
      values (v_job.id, actor, (c->>'worker_id')::uuid)
      on conflict (job_id, applicant_id) do nothing;
    select id into v_conv_id from public.conversations where job_id = v_job.id and applicant_id = (c->>'worker_id')::uuid;
    if v_conv_id is not null then
      insert into public.conversation_participants(conversation_id, user_id) values (v_conv_id, actor) on conflict do nothing;
      insert into public.conversation_participants(conversation_id, user_id) values (v_conv_id, (c->>'worker_id')::uuid) on conflict do nothing;
      if length(coalesce(btrim(c->>'message'), '')) > 0 then
        insert into public.messages(conversation_id, sender_id, body)
          values (v_conv_id, actor, 'Invitation: ' || btrim(c->>'message'));
      end if;
    end if;

    perform private.notify_cat(
      (c->>'worker_id')::uuid,
      'You were invited to apply: ' || v_job.title,
      '/dashboard/invitations',
      'INVITATION',
      'winv:' || v_job.id::text || ':' || (c->>'worker_id')::text
    );
    perform private.log_event(
      v_job.id, actor, (c->>'worker_id')::uuid, 'WORKER_INVITED', 'PARTICIPANT',
      'Individual worker invited to role', jsonb_build_object('invitation_id', v_id, 'job_role_id', v_role.id)
    );
    result := jsonb_build_object('id', v_id, 'ok', true);

  elsif op = 'worker_invitation_status' then
    select * into v_inv from public.worker_invitations where id = (c->>'id')::uuid for update;
    if not found then raise exception 'Worker invitation not found'; end if;
    if v_inv.status <> 'PENDING' then
      raise exception 'This invitation has already been resolved';
    end if;
    if c->>'status' = 'WITHDRAWN' then
      if actor <> v_inv.company_id then raise exception 'Only the inviting company may withdraw this invitation'; end if;
      update public.worker_invitations set status = 'WITHDRAWN', responded_at = now() where id = v_inv.id;
      perform private.notify_cat(v_inv.worker_id, 'Invitation withdrawn for requirement', '/dashboard/invitations', 'INVITATION');
    elsif c->>'status' in ('ACCEPTED','DECLINED') then
      if actor <> v_inv.worker_id then raise exception 'Only the invited worker may respond to this invitation'; end if;
      if c->>'status' = 'ACCEPTED' and v_inv.expires_at is not null and v_inv.expires_at < current_date then
        update public.worker_invitations set status = 'EXPIRED', responded_at = now() where id = v_inv.id;
        raise exception 'This invitation has expired';
      end if;
      update public.worker_invitations set status = c->>'status', responded_at = now() where id = v_inv.id;
      perform private.notify_cat(
        v_inv.company_id,
        'Worker ' || lower(c->>'status') || ' your invitation',
        '/dashboard/invitations',
        'INVITATION'
      );
    else
      raise exception 'Invalid worker invitation status';
    end if;
    result := jsonb_build_object('id', v_inv.id, 'ok', true);

  -- Requirement templates
  elsif op = 'save_template' then
    if actor_role <> 'COMPANY' then raise exception 'Only companies can manage requirement templates'; end if;
    if nullif(c->>'id', '') is not null then
      update public.requirement_templates
        set name = btrim(c->>'name'),
            category_label = coalesce(nullif(btrim(c->>'category_label'), ''), 'General'),
            payload = c->'payload',
            updated_at = now()
        where id = (c->>'id')::uuid and company_id = actor
        returning id into v_id;
      if not found then raise exception 'Template access denied'; end if;
    else
      insert into public.requirement_templates(company_id, name, category_label, payload)
        values (
          actor, btrim(c->>'name'),
          coalesce(nullif(btrim(c->>'category_label'), ''), 'General'),
          c->'payload'
        ) returning id into v_id;
    end if;
    result := jsonb_build_object('id', v_id, 'ok', true);

  elsif op = 'save_job_as_template' then
    if actor_role <> 'COMPANY' then raise exception 'Only companies can save requirement templates'; end if;
    insert into public.requirement_templates(company_id, name, category_label, payload)
      values (
        actor,
        btrim(c->>'name'),
        coalesce(nullif(btrim(c->>'category_label'), ''), 'General'),
        private.build_job_template_payload((c->>'job_id')::uuid, actor)
      ) returning id into v_id;
    result := jsonb_build_object('id', v_id, 'ok', true);

  elsif op = 'duplicate_template' then
    if actor_role <> 'COMPANY' then raise exception 'Company access required'; end if;
    select * into v_tpl from public.requirement_templates where id = (c->>'id')::uuid and company_id = actor;
    if not found then raise exception 'Template access denied'; end if;
    insert into public.requirement_templates(company_id, name, category_label, payload)
      values (actor, left(v_tpl.name, 130) || ' (copy)', v_tpl.category_label, v_tpl.payload)
      returning id into v_id;
    result := jsonb_build_object('id', v_id, 'ok', true);

  elsif op = 'delete_template' then
    if actor_role <> 'COMPANY' then raise exception 'Company access required'; end if;
    delete from public.requirement_templates where id = (c->>'id')::uuid and company_id = actor returning id into v_id;
    if not found then raise exception 'Template access denied'; end if;
    result := jsonb_build_object('id', v_id, 'ok', true);

  -- Structured commercial offers
  elsif op in ('submit_offer','respond_offer') then
    result := private.handle_offer_command(c, actor, actor_role);

  -- Availability calendars
  elsif op = 'save_availability_block' then
    if actor_role not in ('WORKER','VENDOR') then
      raise exception 'Only workers and manpower vendors can set availability periods';
    end if;
    if (c->>'end_date')::date < (c->>'start_date')::date then
      raise exception 'Availability end date must be on or after the start date';
    end if;
    if nullif(c->>'id', '') is not null then
      update public.availability_blocks
        set start_date = (c->>'start_date')::date,
            end_date = (c->>'end_date')::date,
            status = c->>'status',
            available_headcount = case when actor_role = 'VENDOR' then nullif(c->>'available_headcount', '')::integer else null end,
            title = coalesce(btrim(c->>'title'), ''),
            updated_at = now()
        where id = (c->>'id')::uuid and user_id = actor
        returning id into v_id;
      if not found then raise exception 'Availability period not found'; end if;
    else
      insert into public.availability_blocks(user_id, start_date, end_date, status, available_headcount, title)
        values (
          actor, (c->>'start_date')::date, (c->>'end_date')::date, c->>'status',
          case when actor_role = 'VENDOR' then nullif(c->>'available_headcount', '')::integer else null end,
          coalesce(btrim(c->>'title'), '')
        ) returning id into v_id;
    end if;
    result := jsonb_build_object('id', v_id, 'ok', true);

  elsif op = 'delete_availability_block' then
    delete from public.availability_blocks where id = (c->>'id')::uuid and user_id = actor returning id into v_id;
    if not found then raise exception 'Availability period not found'; end if;
    result := jsonb_build_object('id', v_id, 'ok', true);

  -- Saved searches
  elsif op = 'save_search' then
    if nullif(c->>'id', '') is not null then
      update public.saved_searches
        set name = btrim(c->>'name'),
            filters = coalesce(c->'filters', '{}'::jsonb),
            updated_at = now()
        where id = (c->>'id')::uuid and user_id = actor
        returning id into v_id;
      if not found then raise exception 'Saved search not found'; end if;
    else
      insert into public.saved_searches(user_id, name, target, filters)
        values (actor, btrim(c->>'name'), c->>'target', coalesce(c->'filters', '{}'::jsonb))
        returning id into v_id;
    end if;
    result := jsonb_build_object('id', v_id, 'ok', true);

  elsif op = 'touch_saved_search' then
    update public.saved_searches set last_checked_at = now()
      where id = (c->>'id')::uuid and user_id = actor returning id into v_id;
    if not found then raise exception 'Saved search not found'; end if;
    result := jsonb_build_object('id', v_id, 'ok', true);

  elsif op = 'delete_saved_search' then
    delete from public.saved_searches where id = (c->>'id')::uuid and user_id = actor returning id into v_id;
    if not found then raise exception 'Saved search not found'; end if;
    result := jsonb_build_object('id', v_id, 'ok', true);

  -- Recently viewed records (private)
  elsif op = 'record_view' then
    insert into public.recent_views(user_id, entity_type, entity_id, viewed_at)
      values (actor, c->>'entity_type', (c->>'entity_id')::uuid, now())
      on conflict (user_id, entity_type, entity_id) do update set viewed_at = now()
      returning id into v_id;
    delete from public.recent_views
      where user_id = actor and id not in (
        select id from public.recent_views where user_id = actor order by viewed_at desc limit 40
      );
    result := jsonb_build_object('id', v_id, 'ok', true);

  elsif op = 'clear_recent_views' then
    if nullif(c->>'entity_type', '') is not null then
      delete from public.recent_views where user_id = actor and entity_type = c->>'entity_type';
    else
      delete from public.recent_views where user_id = actor;
    end if;
    result := jsonb_build_object('ok', true);

  -- Notification single-read & user preferences
  elsif op = 'mark_notification_read' then
    update public.notifications set read_at = now()
      where id = (c->>'id')::uuid and user_id = actor and read_at is null
      returning id into v_id;
    result := jsonb_build_object('id', coalesce(v_id, (c->>'id')::uuid), 'ok', true);

  elsif op = 'update_preferences' then
    v_prefs := coalesce(c->'notification_prefs', '{"APPLICATION":true,"PROPOSAL":true,"INVITATION":true,"NEGOTIATION":true,"MESSAGE":true,"DEPLOYMENT":true,"VERIFICATION":true,"ADMIN":true}'::jsonb)
      || '{"VERIFICATION":true,"ADMIN":true}'::jsonb;
    insert into public.user_preferences(user_id, notification_prefs, onboarding_dismissed, updated_at)
      values (actor, v_prefs, coalesce((c->>'onboarding_dismissed')::boolean, false), now())
      on conflict (user_id) do update set
        notification_prefs = case when c ? 'notification_prefs' then v_prefs else user_preferences.notification_prefs end,
        onboarding_dismissed = case when c ? 'onboarding_dismissed' then (c->>'onboarding_dismissed')::boolean else user_preferences.onboarding_dismissed end,
        updated_at = now();
    result := jsonb_build_object('ok', true);

  else
    raise exception 'Unknown operation';
  end if;

  if key_id is not null then
    delete from private.command_receipts r where r.actor_id = actor and r.created_at < now() - interval '1 day';
    insert into private.command_receipts(actor_id, request_id, input_fingerprint, result)
      values (actor, key_id, fingerprint, result);
  end if;
  return result;
end $$;

revoke all on function private.expansion_command(jsonb) from public,anon;
grant execute on function private.expansion_command(jsonb) to authenticated;

create or replace function public.run_command(command jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.expansion_command(command)
$$;

-- Keep private.expansion_command as the sole authenticated write dispatcher
revoke execute on function private.commercial_command(jsonb) from authenticated;
