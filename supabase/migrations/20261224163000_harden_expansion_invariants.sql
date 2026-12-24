-- Operation Liftwork III: Commercial Invariant Hardening (Migration #10)
-- Forward-only patch preserving Migrations #1-#9:
-- 1. Prevents commercial offers from altering already selected or confirmed deployments.
-- 2. Revalidates vendor declared team_size on offer acceptance alongside remaining role capacity.
-- 3. Restricts automatic worker invitation acceptance to matching job_role_id.
-- 4. Serializes retry receipt replay checks with pg_advisory_xact_lock prior to delegating.

create or replace function private.handle_offer_command(c jsonb, actor uuid, actor_role public.account_role)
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
      if app.status in ('SELECTED','DEPLOYMENT_CONFIRMED','REJECTED','WITHDRAWN','COMPLETED')
         or exists(select 1 from public.deployments where application_id = v_app_id and status <> 'CANCELLED') then
        raise exception 'Negotiation is closed once an application is selected, confirmed, or resolved';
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
      if prop.status in ('ACCEPTED','DEPLOYMENT_CONFIRMED','REJECTED','WITHDRAWN','COMPLETED')
         or exists(select 1 from public.deployments where proposal_id = v_prop_id and status <> 'CANCELLED') then
        raise exception 'Negotiation is closed once a proposal is accepted, confirmed, or resolved';
      end if;
      select * into job from public.jobs where id = prop.job_id for update;
      v_company := job.owner_id;
      v_counterparty := prop.applicant_id;
      v_job_id := job.id;

      if jsonb_typeof(c->'roles') = 'array' and jsonb_array_length(c->'roles') > 0 then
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
          if v_role_qty > (v_role_cap - v_role_filled) then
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

    if (v_app_id is not null and exists(select 1 from public.commercial_offers where application_id = v_app_id and status = 'ACCEPTED'))
       or (v_prop_id is not null and exists(select 1 from public.commercial_offers where proposal_id = v_prop_id and status = 'ACCEPTED')) then
      raise exception 'Commercial terms have already been accepted and locked';
    end if;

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
      if offer.application_id is not null then
        select * into app from public.applications where id = offer.application_id for update;
        if app.status in ('SELECTED','DEPLOYMENT_CONFIRMED','REJECTED','WITHDRAWN','COMPLETED')
           or exists(select 1 from public.deployments where application_id = offer.application_id and status <> 'CANCELLED') then
          raise exception 'Cannot accept a new offer after selection or deployment confirmation';
        end if;
        update public.applications
          set rate = offer.rate, rate_basis = offer.rate_basis, start_date = offer.mobilization_date, updated_at = now()
          where id = offer.application_id;
      else
        select * into prop from public.proposals where id = offer.proposal_id for update;
        if prop.status in ('ACCEPTED','DEPLOYMENT_CONFIRMED','REJECTED','WITHDRAWN','COMPLETED')
           or exists(select 1 from public.deployments where proposal_id = offer.proposal_id and status <> 'CANCELLED') then
          raise exception 'Cannot accept a new offer after proposal acceptance or deployment confirmation';
        end if;
        if jsonb_typeof(offer.roles_snapshot) = 'array' and jsonb_array_length(offer.roles_snapshot) > 0 then
          delete from public.proposal_items where proposal_id = offer.proposal_id;
          v_offer_total := 0;
          for v_item in select * from jsonb_array_elements(offer.roles_snapshot) loop
            v_job_role_id := (v_item->>'job_role_id')::uuid;
            v_role_qty := (v_item->>'quantity')::integer;
            select jr.quantity, jr.filled into v_role_cap, v_role_filled
              from public.job_roles jr where jr.id = v_job_role_id and jr.job_id = offer.job_id for update;
            if not found or v_role_qty < 1 or v_role_qty > (v_role_cap - v_role_filled) then
              raise exception 'Agreed manpower quantity exceeds currently available requirement capacity';
            end if;
            v_offer_total := v_offer_total + v_role_qty;
            insert into public.proposal_items(proposal_id, job_role_id, quantity)
              values (offer.proposal_id, v_job_role_id, v_role_qty);
          end loop;
          select team_size into v_vendor_team from public.profiles where id = offer.counterparty_id for update;
          if v_vendor_team > 0 and v_offer_total > v_vendor_team then
            raise exception 'Agreed manpower quantity exceeds vendor declared team size';
          end if;
        end if;
        update public.proposals
          set rate = offer.rate, rate_basis = offer.rate_basis, start_date = offer.mobilization_date,
              terms = offer.payment_terms || case when offer.additional_conditions <> '' then E'\n' || offer.additional_conditions else '' end,
              updated_at = now()
          where id = offer.proposal_id;
      end if;

      update public.commercial_offers set status = 'ACCEPTED', decided_at = now(), decided_by = actor where id = offer.id;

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

-- Patch expansion_command:
-- 1. Acquire advisory xact lock BEFORE checking was_replay on delegated existing ops.
-- 2. Match exact job_role_id when auto-accepting a direct worker invitation on application submit.
do $patch$
declare
  fn_def text;
  patched text;
begin
  fn_def := pg_get_functiondef('private.expansion_command(jsonb)'::regprocedure);

  if position('was_replay := exists(select 1 from private.command_receipts where actor_id = actor and request_id = key_id);' in fn_def) = 0 then
    raise exception 'Unexpected private.expansion_command replay block';
  end if;
  if position('where requirement_id = v_sub_job and worker_id = actor and status = ''PENDING'';' in fn_def) = 0 then
    raise exception 'Unexpected private.expansion_command worker invitation block';
  end if;

  patched := replace(
    fn_def,
    'was_replay := exists(select 1 from private.command_receipts where actor_id = actor and request_id = key_id);',
    'perform pg_advisory_xact_lock(hashtext(actor::text), hashtext(key_id::text)); was_replay := exists(select 1 from private.command_receipts where actor_id = actor and request_id = key_id);'
  );
  patched := replace(
    patched,
    'where requirement_id = v_sub_job and worker_id = actor and status = ''PENDING'';',
    'where requirement_id = v_sub_job and worker_id = actor and job_role_id = nullif(c->>''job_role_id'', '''')::uuid and status = ''PENDING'';'
  );
  execute patched;
end $patch$;
