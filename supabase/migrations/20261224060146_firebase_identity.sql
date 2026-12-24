-- Run after requirement_role_isolation. Configure private.web_auth separately per environment.
-- Keep auth.users deletion protection for legacy accounts without creating synthetic users.
create table private.web_auth (
  singleton boolean primary key default true check (singleton),
  firebase_project text not null check (firebase_project ~ '^[a-z][a-z0-9-]{4,29}$'),
  supabase_issuer text not null
);
create table private.identities (
  account_id uuid primary key references public.accounts(id) on delete restrict,
  legacy_id uuid unique references auth.users(id) on delete restrict,
  email text unique check (email = lower(btrim(email)) and email <> ''),
  firebase_project text,
  firebase_uid text check (length(firebase_uid) between 1 and 128),
  unique (firebase_project, firebase_uid),
  check (legacy_id is null or legacy_id = account_id),
  check ((firebase_uid is null) = (firebase_project is null)),
  check (legacy_id is not null or firebase_uid is not null)
);
create table private.link_proofs (
  account_id uuid primary key references private.identities(account_id),
  proof uuid not null default gen_random_uuid(),
  target_uid text not null,
  expires_at timestamptz not null default now() + interval '3 minutes'
);
revoke all on private.identities, private.web_auth, private.link_proofs from public, anon, authenticated;
alter table private.identities enable row level security;
alter table private.web_auth enable row level security;
alter table private.link_proofs enable row level security;

-- Serialize the backfill with Android signups. Abort on ambiguous legacy data.
lock table auth.users in share row exclusive mode;
insert into private.identities(account_id,legacy_id,email)
select a.id,u.id,nullif(lower(btrim(u.email)),'')
from public.accounts a join auth.users u on u.id=a.id;
alter table public.accounts drop constraint accounts_id_fkey;

-- PostgreSQL orders AFTER triggers by name. user_created provisions the original UUID first.
create function private.sync_legacy() returns trigger language plpgsql security definer set search_path='' as $$
declare normalized text := nullif(lower(btrim(new.email)),'');
begin
  if tg_op='INSERT' then
    insert into private.identities(account_id,legacy_id,email) values(new.id,new.id,normalized);
  else
    update private.identities set email=normalized where legacy_id=new.id;
  end if;
  return new;
end $$;
revoke all on function private.sync_legacy() from public,anon,authenticated;
create trigger zz_sync_legacy after insert or update of email on auth.users
for each row execute function private.sync_legacy();

-- The API gateway verifies signatures. Also pin project, issuer and token shape before resolving sub.
create function private.firebase_uid() returns text language sql stable security definer set search_path='' as $$
  select j->>'sub' from private.web_auth w cross join lateral (select auth.jwt() j) claims
  where j->>'iss'='https://securetoken.google.com/'||w.firebase_project
    and j->>'aud'=w.firebase_project and j->>'role'='authenticated'
    and j->'email_verified'='true'::jsonb and length(btrim(j->>'email')) between 3 and 320
    and length(j->>'sub') between 1 and 128
    and j#>>'{firebase,sign_in_provider}' in ('password','google.com')
    and j#>>'{firebase,tenant}' is null and (j->>'exp')::bigint > extract(epoch from now())
$$;
revoke all on function private.firebase_uid() from public,anon,authenticated;

create function private.account_id() returns uuid language plpgsql stable security definer set search_path='' as $$
declare j jsonb:=auth.jwt(); subject text:=j->>'sub'; resolved uuid;
begin
  if subject is null or j->>'role' is distinct from 'authenticated' then return null; end if;
  if j->>'aud'='authenticated' and j->>'iss' like '%/auth/v1'
     and not (j ? 'firebase') and subject ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     and not exists(select from private.web_auth where supabase_issuer <> j->>'iss') then
    select account_id into resolved from private.identities where legacy_id=subject::uuid;
  elsif private.firebase_uid() is not null then
    select account_id into resolved from private.identities
    where firebase_project=j->>'aud' and firebase_uid=subject and email=lower(btrim(j->>'email'));
  end if;
  return (select id from public.accounts where id=resolved and not suspended);
end $$;
revoke all on function private.account_id() from public;
grant execute on function private.account_id() to authenticated,anon;

-- Rewrite only existing Liftwork helpers, preserving their bodies, ACLs and search paths.
-- Never replace the platform-owned auth.uid(). Deparse with schema-qualified names.
do $migration$
declare fn regprocedure; p record; definition text; old_path text:=current_setting('search_path');
begin
  perform set_config('search_path','','true');
  for fn in select oid::regprocedure from pg_proc where pronamespace='private'::regnamespace
    and proname in ('active_role','owns_job','has_submission','profile_visible','job_visible',
      'in_conversation','has_deployment','command','manpower_listing_visible',
      'manpower_command','complete_invited_proposal')
  loop
    definition:=pg_get_functiondef(fn);
    if position('auth.uid()' in definition)=0 then raise exception 'Review unexpected helper %',fn; end if;
    execute replace(definition,'auth.uid()','private.account_id()');
  end loop;
  for p in select * from pg_policies where
    (schemaname='public' and policyname in ('account_read','org_read','member_read',
       'application_read','proposal_read','deployment_read','notification_read','saved_read',
       'verification_read','report_read','attachment_read','invitation_read','vendor_invitation_read'))
    or (schemaname='storage' and tablename='objects' and policyname in
      ('document_upload','document_read','profile_media_upload'))
  loop
    execute format('alter policy %I on %I.%I',p.policyname,p.schemaname,p.tablename)
      || coalesce(' using ('||replace(p.qual,'auth.uid()','(select private.account_id())')||')','')
      || coalesce(' with check ('||replace(p.with_check,'auth.uid()','(select private.account_id())')||')','');
  end loop;
  if exists(select from pg_policies where schemaname='public' and
    concat(qual,with_check) like '%auth.uid()%') then raise exception 'Review remaining public identity policies'; end if;
  perform set_config('search_path',old_path,true);
end $migration$;

-- Only the authenticated, confirmed legacy owner can mint a single-use proof.
create function private.prepare_link(target_uid text) returns uuid language plpgsql security definer set search_path='' as $$
declare owner uuid:=private.account_id(); nonce uuid;
begin
  if private.firebase_uid() is not null or owner is null or length(target_uid) not between 1 and 128
    or not exists(select from private.identities i join auth.users u on i.legacy_id=u.id
      where i.account_id=owner and i.firebase_uid is null and u.email_confirmed_at is not null) then
    raise exception 'Unable to verify original account' using errcode='42501';
  end if;
  insert into private.link_proofs(account_id,target_uid) values(owner,target_uid)
  on conflict (account_id) do update set proof=excluded.proof,target_uid=excluded.target_uid,expires_at=excluded.expires_at
  returning proof into nonce;
  return nonce;
end $$;

create function private.firebase_account(chosen_role text,display_name text,link_proof uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid text:=private.firebase_uid(); project text:=auth.jwt()->>'aud';
  address text:=lower(btrim(auth.jwt()->>'email')); member private.identities;
  new_id uuid; r public.account_role; org uuid; n text:=btrim(display_name);
begin
  if uid is null then raise exception 'Verified Firebase sign-in required' using errcode='42501'; end if;
  -- Locks serialize first use by UID and racing signups by normalized email. Unique keys
  -- also protect against legacy inserts and concurrent changes at higher isolation.
  perform pg_advisory_xact_lock(hashtext('firebase'),hashtext(uid));
  perform pg_advisory_xact_lock(hashtext('email'),hashtext(address));
  select * into member from private.identities where firebase_project=project and firebase_uid=uid for update;
  if found then
    if member.email is distinct from address then return '{"state":"conflict"}'; end if;
  else
    select * into member from private.identities where email=address for update;
    if found then
      if member.firebase_uid is not null or not exists(select from auth.users
          where id=member.legacy_id and email_confirmed_at is not null and lower(btrim(email))=address)
        then return '{"state":"conflict"}'; end if;
      if link_proof is null then return '{"state":"link"}'; end if;
      delete from private.link_proofs where account_id=member.account_id and proof=link_proof
        and target_uid=uid and expires_at>now();
      if not found then raise exception 'Invalid link proof' using errcode='42501'; end if;
      update private.identities set firebase_project=project,firebase_uid=uid where account_id=member.account_id;
    else
      if exists(select from auth.users where lower(btrim(email))=address) or link_proof is not null
        then return '{"state":"conflict"}'; end if;
      if chosen_role is null or n is null then return '{"state":"onboard"}'; end if;
      if chosen_role not in ('WORKER','VENDOR','COMPANY') or length(n) not between 2 and 180
        then raise exception 'Choose a valid account type and name'; end if;
      r:=chosen_role::public.account_role;
      new_id:=gen_random_uuid();
      insert into public.accounts(id,role) values(new_id,r);
      insert into private.identities(account_id,email,firebase_project,firebase_uid) values(new_id,address,project,uid);
      insert into public.profiles(id,kind,name) values(new_id,r,n);
      if r in ('VENDOR','COMPANY') then
        insert into public.organizations(owner_id,name) values(new_id,n) returning id into org;
        insert into public.organization_members(organization_id,user_id) values(org,new_id);
      end if;
      return jsonb_build_object('id',new_id,'state','created');
    end if;
  end if;
  if not exists(select from public.accounts where id=member.account_id and not suspended)
    then raise exception 'Account suspended' using errcode='42501'; end if;
  return jsonb_build_object('id',member.account_id,'state','ready');
end $$;

create function public.prepare_link(target_uid text) returns uuid language sql security invoker set search_path=''
as $$ select private.prepare_link(target_uid) $$;
create function public.firebase_account(chosen_role text default null,display_name text default null,link_proof uuid default null)
returns jsonb language sql security invoker set search_path=''
as $$ select private.firebase_account(chosen_role,display_name,link_proof) $$;
create function public.current_account_id() returns uuid language sql stable security invoker set search_path=''
as $$ select private.account_id() $$;
revoke all on function private.prepare_link(text),public.prepare_link(text),
  private.firebase_account(text,text,uuid),public.firebase_account(text,text,uuid),public.current_account_id() from public,anon;
grant execute on function private.prepare_link(text),public.prepare_link(text),
  private.firebase_account(text,text,uuid),public.firebase_account(text,text,uuid),public.current_account_id() to authenticated;
