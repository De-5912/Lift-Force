-- Forward only. Preserve existing requirements, submissions and deployment IDs.
alter table public.jobs add column moderated_at timestamptz;
alter table public.deployments drop constraint deployments_status_check;
alter table public.deployments add constraint deployments_status_check
  check (status in ('SELECTED','CONFIRMED','COMPLETED','CANCELLED'));

create index deployments_active_applicant on public.deployments(applicant_id,job_id)
  where status in ('SELECTED','CONFIRMED');

-- Existing files remain readable. New uploads must meet the released web limit.
update storage.buckets set file_size_limit=4194304 where id='documents';
alter table public.attachments add constraint attachments_new_size_limit
  check (size_bytes<=4194304) not valid;

-- Preserve the recruiting state while a partial deployment starts. Pause and
-- close should survive confirmation, and a moderation closure stays closed.
create function private.guard_job_lifecycle() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.status='OPEN' and (tg_op='INSERT' or old.status is distinct from new.status or new.deadline is distinct from old.deadline) then
    if new.deadline<current_date and private.account_id() is not null then raise exception 'Set a current application deadline before publishing'; end if;
    if new.moderated_at is not null then raise exception 'A moderator must restore this requirement before it can be published'; end if;
    if tg_op='UPDATE' and not exists(select 1 from public.job_roles where job_id=old.id and filled<quantity) then
      raise exception 'All manpower roles are already filled';
    end if;
  end if;
  if tg_op='UPDATE' and new.status='IN_PROGRESS' and old.status in ('OPEN','PAUSED','CLOSED')
     and (old.status<>'OPEN' or exists(select 1 from public.job_roles where job_id=old.id and filled<quantity)) then
    new.status:=old.status;
  end if;
  return new;
end $$;
revoke all on function private.guard_job_lifecycle() from public,anon,authenticated;
create trigger guard_job_lifecycle before insert or update on public.jobs
for each row execute function private.guard_job_lifecycle();

create function private.guard_submission() returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select from public.jobs j join public.accounts a on a.id=j.owner_id
      where j.id=new.job_id and not a.suspended and j.moderated_at is null) then
    raise exception 'This requirement is not accepting submissions';
  end if;
  if new.start_date<current_date and private.account_id() is not null then raise exception 'Availability cannot start in the past'; end if;
  if tg_table_name='applications' then
    if not exists(select from public.job_roles where id=new.job_role_id and job_id=new.job_id and filled<quantity)
      then raise exception 'This manpower role is already filled';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.guard_submission() from public,anon,authenticated;
create trigger guard_application before insert on public.applications for each row execute function private.guard_submission();
create trigger guard_proposal before insert on public.proposals for each row execute function private.guard_submission();

-- The existing command locks the requirement. Also serialize across requirements
-- for this applicant, including suspension and vendor profile capacity changes.
create function private.guard_commitment() returns trigger language plpgsql set search_path='' as $$
declare
  requirement public.jobs;
  applicant_role public.account_role;
  inactive boolean;
begin
  select * into requirement from public.jobs where id=new.job_id for update;
  if requirement.moderated_at is not null or requirement.status not in ('OPEN','CLOSED','IN_PROGRESS')
     or requirement.end_date<current_date then
    raise exception 'Selection is unavailable for this requirement';
  end if;
  select role,suspended into applicant_role,inactive from public.accounts where id=new.applicant_id for update;
  if inactive is distinct from false or applicant_role not in ('WORKER','VENDOR') then
    raise exception 'This applicant is unavailable for selection';
  end if;
  if applicant_role='VENDOR' then
    perform 1 from public.profiles where id=new.applicant_id for update;
  end if;
  return new;
end $$;
revoke all on function private.guard_commitment() from public,anon,authenticated;
create trigger guard_commitment before insert on public.deployments for each row execute function private.guard_commitment();

-- Count the highest simultaneous headcount over the selected date range.
-- Listing quantities describe offers. The vendor's profile supplies the shared cap.
create function private.guard_commitment_quantity() returns trigger language plpgsql set search_path='' as $$
declare
  participant uuid;
  first_day date;
  last_day date;
  capacity integer;
  peak bigint;
  overlapping boolean;
begin
  select d.applicant_id, greatest(j.start_date,coalesce(a.start_date,p.start_date)),j.end_date,
         case when a.id is not null then 1 else profile.team_size end
  into participant,first_day,last_day,capacity
  from public.deployments d join public.jobs j on j.id=d.job_id
  join public.profiles profile on profile.id=d.applicant_id
  left join public.applications a on a.id=d.application_id
  left join public.proposals p on p.id=d.proposal_id
  where d.id=new.deployment_id;

  with allocations as (
    select d.id, greatest(j.start_date,coalesce(a.start_date,p.start_date),first_day) begins,
           least(j.end_date,last_day) ends, sum(i.quantity) quantity
    from public.deployments d join public.jobs j on j.id=d.job_id
    join public.deployment_items i on i.deployment_id=d.id
    left join public.applications a on a.id=d.application_id
    left join public.proposals p on p.id=d.proposal_id
    where d.applicant_id=participant and d.status in ('SELECTED','CONFIRMED')
      and j.end_date>=first_day and greatest(j.start_date,coalesce(a.start_date,p.start_date))<=last_day
    group by d.id,j.start_date,j.end_date,a.start_date,p.start_date
  ), changes as (
    select begins as event_date, quantity as delta from allocations
    union all select ends+1, -quantity from allocations
  ), daily as (
    select event_date,sum(delta) as delta from changes group by event_date
  )
  select (select max(total)::bigint from (select sum(delta) over(order by event_date) total from daily) sums),
         exists(select from allocations where id<>new.deployment_id)
    into peak,overlapping;
  if (capacity>0 and peak>capacity) or (capacity=0 and overlapping) then
    raise exception 'Selection exceeds the applicant’s available capacity for these dates';
  end if;
  return new;
end $$;
revoke all on function private.guard_commitment_quantity() from public,anon,authenticated;
create trigger guard_commitment_quantity after insert on public.deployment_items
for each row execute function private.guard_commitment_quantity();

-- Close still-pending offers and invitations when a requirement is cancelled.
-- The existing command sends the cancellation notification to submitters.
create function private.close_cancelled_requirement() returns trigger language plpgsql set search_path='' as $$
begin
  update public.applications set status='REJECTED',updated_at=now()
    where job_id=new.id and status in ('APPLIED','UNDER_REVIEW','SHORTLISTED','INTERVIEW_REQUESTED');
  update public.proposals set status='REJECTED',updated_at=now()
    where job_id=new.id and status in ('SUBMITTED','UNDER_REVIEW','SHORTLISTED','NEGOTIATION');
  insert into public.notifications(user_id,title,href)
    select distinct vendor_id,'Invited requirement cancelled: '||new.title,'/dashboard/invitations'
    from public.vendor_requirement_invitations where requirement_id=new.id and status in ('PENDING','VIEWED');
  update public.vendor_requirement_invitations set status='CANCELLED',responded_at=now()
    where requirement_id=new.id and status in ('PENDING','VIEWED','PROPOSAL_SUBMITTED');
  return new;
end $$;
revoke all on function private.close_cancelled_requirement() from public,anon,authenticated;
create trigger close_cancelled_requirement after update of status on public.jobs
for each row when (old.status is distinct from new.status and new.status='CANCELLED')
execute function private.close_cancelled_requirement();

create function private.edit_requirement(c jsonb, actor uuid) returns uuid language plpgsql set search_path='' as $$
declare
  current_job public.jobs;
  edited public.jobs;
begin
  select * into current_job from public.jobs where id=(c->>'id')::uuid and owner_id=actor for update;
  if not found then raise exception 'Requirement access denied'; end if;
  if current_job.updated_at is distinct from (c->>'updated_at')::timestamptz then
    raise exception 'This requirement changed. Reload before saving.';
  end if;
  if current_job.moderated_at is not null or current_job.status not in ('DRAFT','OPEN','PAUSED','CLOSED','EXPIRED')
     or exists(select 1 from public.applications where job_id=current_job.id)
     or exists(select 1 from public.proposals where job_id=current_job.id)
     or exists(select 1 from public.vendor_requirement_invitations where requirement_id=current_job.id) then
    raise exception 'Requirements with responses, invitations or moderation history cannot be edited. Duplicate to start a revised requirement.';
  end if;
  if coalesce(jsonb_array_length(c->'lines'),0) not between 1 and 20 then raise exception 'Add 1–20 manpower roles'; end if;
  edited:=jsonb_populate_record(current_job,c);
  update public.jobs set
    (category_id,title,description,scope,city,state,site_name,start_date,end_date,deadline,duration,shift,hours,
     rate_basis,min_rate,max_rate,payment_terms,individuals,vendors,accommodation,food,travel,ppe,tools,safety,
     project_type,elevator_type,elevator_count,overtime,overtime_rate,uniform,local_transport,
     certifications,documents_required,preferred_locations,min_team_size,max_team_size,updated_at)=
    (edited.category_id,edited.title,edited.description,edited.scope,edited.city,edited.state,edited.site_name,
     edited.start_date,edited.end_date,edited.deadline,edited.duration,edited.shift,edited.hours,edited.rate_basis,
     edited.min_rate,edited.max_rate,edited.payment_terms,edited.individuals,edited.vendors,edited.accommodation,
     edited.food,edited.travel,edited.ppe,edited.tools,edited.safety,edited.project_type,edited.elevator_type,
     edited.elevator_count,edited.overtime,edited.overtime_rate,edited.uniform,edited.local_transport,
     edited.certifications,edited.documents_required,edited.preferred_locations,edited.min_team_size,edited.max_team_size,clock_timestamp())
    where id=current_job.id;
  insert into public.job_private(job_id,address) values(current_job.id,coalesce(c->>'address',''))
    on conflict(job_id) do update set address=excluded.address;
  delete from public.job_roles where job_id=current_job.id and not exists(
    select from jsonb_array_elements(c->'lines') line where (line->>'role_id')::uuid=job_roles.role_id);
  insert into public.job_roles(job_id,role_id,quantity,min_experience,certifications,desired_skills,budget)
    select current_job.id,l.role_id,l.quantity,l.min_experience,coalesce(l.certifications,''),
      coalesce(l.desired_skills,''),coalesce(l.budget,0)
    from jsonb_to_recordset(c->'lines') l(role_id uuid,quantity integer,min_experience integer,certifications text,desired_skills text,budget numeric)
    on conflict(job_id,role_id) do update set quantity=excluded.quantity,min_experience=excluded.min_experience,
      certifications=excluded.certifications,desired_skills=excluded.desired_skills,budget=excluded.budget;
  delete from public.job_skills where job_id=current_job.id;
  insert into public.job_skills select current_job.id,value::uuid from jsonb_array_elements_text(c->'skills');
  return current_job.id;
end $$;
revoke all on function private.edit_requirement(jsonb,uuid) from public,anon,authenticated;

create function private.release_selection(c jsonb,actor uuid) returns uuid
language plpgsql set search_path='' as $$
declare
  allocation public.deployments;
  requirement public.jobs;
begin
  select * into allocation from public.deployments where id=(c->>'id')::uuid for update;
  if not found then raise exception 'Deployment access denied'; end if;
  select * into requirement from public.jobs where id=allocation.job_id for update;
  if actor not in (allocation.applicant_id,requirement.owner_id) then raise exception 'Deployment access denied'; end if;
  if allocation.status='CANCELLED' then return allocation.id; end if;
  if allocation.status<>'SELECTED' then raise exception 'Only an unconfirmed selection may be released'; end if;
  perform 1 from public.accounts where id=allocation.applicant_id for update;
  update public.job_roles j set filled=j.filled-i.quantity
    from public.deployment_items i where j.id=i.job_role_id and i.deployment_id=allocation.id;
  update public.deployments set status='CANCELLED',updated_at=now() where id=allocation.id;
  update public.applications
    set status=case when actor=allocation.applicant_id then 'WITHDRAWN' else 'REJECTED' end::public.application_status,updated_at=now()
    where id=allocation.application_id;
  update public.proposals
    set status=case when actor=allocation.applicant_id then 'WITHDRAWN' else 'REJECTED' end::public.proposal_status,updated_at=now()
    where id=allocation.proposal_id;
  update public.jobs set status='CLOSED',updated_at=now() where id=requirement.id and status='FILLED';
  perform private.notify(case when actor=requirement.owner_id then allocation.applicant_id else requirement.owner_id end,
    'Selection cancelled: '||requirement.title,'/dashboard/deployments');
  return allocation.id;
end $$;
revoke all on function private.release_selection(jsonb,uuid) from public,anon,authenticated;

-- Former participants retain submission/deployment history, while cancelled
-- selections no longer grant a future site address or company document access.
create or replace function private.has_deployment(j uuid) returns boolean language sql stable
security definer set search_path='' as $$
  select exists(select from public.deployments
    where job_id=j and applicant_id=(select private.account_id()) and status<>'CANCELLED')
$$;

-- The app's public endpoint remains an invoker. This private dispatcher also
-- canonicalizes retries and logs successful staff actions without free text.
create table public.moderation_history (
  id bigint generated always as identity primary key,
  actor_id uuid not null references public.accounts,
  operation text not null,
  target_id uuid,
  decision text,
  created_at timestamptz not null default now()
);
alter table public.moderation_history enable row level security;
revoke all on public.moderation_history from public,anon,authenticated;
grant select on public.moderation_history to authenticated;
create policy staff_history on public.moderation_history for select to authenticated using ((select private.is_admin()));

create table private.command_receipts (
  actor_id uuid not null references public.accounts,
  request_id uuid not null,
  input_fingerprint text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(actor_id,request_id)
);
alter table private.command_receipts enable row level security;
revoke all on private.command_receipts from public,anon,authenticated;
create index command_receipts_actor_date on private.command_receipts(actor_id,created_at);

create function private.commercial_command(c jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=private.account_id();
  actor_role public.account_role:=private.active_role();
  op text:=c->>'op';
  key_id uuid:=(c->>'request_id')::uuid;
  fingerprint text;
  receipt private.command_receipts;
  result jsonb;
  target uuid;
  action text;
  hits integer;
  requirement public.jobs;
begin
  if actor is null or actor_role is null then raise exception 'Authentication required or account suspended'; end if;
  if octet_length(c::text)>100000 then raise exception 'Request too large'; end if;

  if key_id is not null then
    fingerprint:=encode(sha256(convert_to((c-'request_id')::text,'UTF8')),'hex');
    -- Serialize a retry without reversing the requirement/applicant lock order.
    perform pg_advisory_xact_lock(hashtext(actor::text),hashtext(key_id::text));
    select * into receipt from private.command_receipts r where r.actor_id=actor and r.request_id=key_id;
    if found then
      if receipt.input_fingerprint<>fingerprint then raise exception 'This request was already used for a different operation'; end if;
      return receipt.result;
    end if;
  end if;
  if op='verification' then
    perform pg_advisory_xact_lock(hashtext('verification'),hashtext(actor::text));
    if exists(select from public.verification_requests where user_id=actor and status='PENDING') then
      raise exception 'A verification request is already pending';
    end if;
  elsif op='report' then
    if nullif(c->>'job_id','') is not null and not private.job_visible((c->>'job_id')::uuid) then
      raise exception 'Requirement not available';
    end if;
    if nullif(c->>'profile_id','') is not null and not private.profile_visible((c->>'profile_id')::uuid) then
      raise exception 'Profile not available';
    end if;
  end if;

  if op in ('edit_requirement','release_selection','restore_requirement')
     or (op='moderate' and c->>'action'='close_job')
     or (op='job_status' and c->>'status' in ('OPEN','CANCELLED','COMPLETED')) then
    insert into private.rate_limits(user_id,window_start,hits) values(actor,now(),1)
      on conflict(user_id) do update set
        hits=case when rate_limits.window_start<now()-interval '1 minute' then 1 else rate_limits.hits+1 end,
        window_start=case when rate_limits.window_start<now()-interval '1 minute' then now() else rate_limits.window_start end
      returning rate_limits.hits into hits;
    if hits>60 then raise exception 'Too many requests. Please wait a minute.'; end if;
  end if;
  if op='edit_requirement' and actor_role='COMPANY' then
    result:=jsonb_build_object('id',private.edit_requirement(c,actor),'ok',true);
  elsif op='release_selection' then
    result:=jsonb_build_object('id',private.release_selection(c,actor),'ok',true);
  elsif op in ('restore_requirement','moderate') and actor_role='ADMIN'
       and (op='restore_requirement' or c->>'action'='close_job') then
    target:=(c->>'id')::uuid;
    if op='restore_requirement' then
      update public.jobs set moderated_at=null,updated_at=now() where id=target and moderated_at is not null;
    else
      update public.jobs set status='CLOSED',moderated_at=clock_timestamp(),updated_at=now()
        where id=target and moderated_at is null and status in ('DRAFT','OPEN','PAUSED','CLOSED','FILLED','IN_PROGRESS');
    end if;
    if not found then raise exception 'No eligible requirement found'; end if;
    result:=jsonb_build_object('id',target,'ok',true);
  elsif op in ('manpower_listing','manpower_status','duplicate_manpower','invite_vendor','invitation_status') then
    result:=private.manpower_command(c);
  elsif op='job_status' and c->>'status'='OPEN' then
    target:=(c->>'id')::uuid;
    update public.jobs set status='OPEN',updated_at=now()
      where id=target and owner_id=actor and status in ('DRAFT','PAUSED','CLOSED','EXPIRED');
    if not found then raise exception 'This requirement cannot be published'; end if;
    result:=jsonb_build_object('id',target,'ok',true);
  elsif op='job_status' and c->>'status' in ('CANCELLED','COMPLETED') then
    target:=(c->>'id')::uuid;
    select * into requirement from public.jobs where id=target and owner_id=actor for update;
    if not found then raise exception 'Requirement access denied'; end if;
    if c->>'status'='COMPLETED' then
      if requirement.status not in ('OPEN','PAUSED','CLOSED','FILLED','IN_PROGRESS')
        or not exists(select from public.deployments where job_id=target and status='COMPLETED')
        or exists(select from public.deployments where job_id=target and status in ('SELECTED','CONFIRMED')) then
        raise exception 'Complete all active deployments before closing the engagement';
      end if;
      update public.jobs set status='COMPLETED',updated_at=now() where id=target;
      update public.profiles set completed_count=completed_count+1 where id=actor;
      return jsonb_build_object('id',target,'ok',true);
    end if;
    update public.jobs set status='CANCELLED',updated_at=now()
      where id=target and owner_id=actor and status in ('DRAFT','OPEN','CLOSED','PAUSED','EXPIRED')
      and not exists(select from public.deployments where job_id=target and status<>'CANCELLED');
    if not found then raise exception 'Resolve active deployments before cancellation, or check requirement access'; end if;
    insert into public.notifications(user_id,title,href)
      select recipient,'Requirement cancelled: '||j.title,'/dashboard/applications'
      from public.jobs j cross join lateral (
        select applicant_id recipient from public.applications where job_id=target
        union select applicant_id from public.proposals where job_id=target
      ) recipients where j.id=target;
    result:=jsonb_build_object('id',target,'ok',true);
  else
    result:=private.command(c);
    if op='submit' and c->>'kind'='proposal' then perform private.complete_invited_proposal((c->>'job_id')::uuid); end if;
  end if;

  if actor_role='ADMIN' and op in ('moderate','taxonomy','manpower_status','restore_requirement') then
    action:=coalesce(c->>'action',op);
    insert into public.moderation_history(actor_id,operation,target_id,decision)
    values(actor,action,coalesce(nullif(c->>'id','')::uuid,(result->>'id')::uuid),
      case action when 'verify' then case when (c->>'approve')::boolean then 'APPROVED' else 'REJECTED' end
      when 'suspend' then case when (c->>'suspended')::boolean then 'SUSPENDED' else 'RESTORED' end
      when 'manpower_status' then c->>'status' when 'taxonomy' then c->>'table' else null end);
  end if;
  if key_id is not null then
    delete from private.command_receipts r where r.actor_id=actor and r.created_at<now()-interval '1 day';
    insert into private.command_receipts(actor_id,request_id,input_fingerprint,result)
      values(actor,key_id,fingerprint,result);
  end if;
  return result;
end $$;
revoke all on function private.commercial_command(jsonb) from public,anon;
grant execute on function private.commercial_command(jsonb) to authenticated;
create or replace function public.run_command(command jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select private.commercial_command(command)
$$;
-- The dispatcher is now the sole application write entry point.
revoke execute on function private.command(jsonb),private.manpower_command(jsonb),
  private.complete_invited_proposal(uuid) from authenticated;
create function public.unread_conversation_counts() returns table(conversation_id uuid, unread bigint)
language sql stable security invoker set search_path='' as $$
  select p.conversation_id,count(*)
  from public.conversation_participants p
  join public.messages m on m.conversation_id=p.conversation_id and m.created_at>p.last_read_at
  where p.user_id=(select private.account_id()) and m.sender_id<>p.user_id
  group by p.conversation_id
$$;
revoke all on function public.unread_conversation_counts() from public,anon;
grant execute on function public.unread_conversation_counts() to authenticated;
