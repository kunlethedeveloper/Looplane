-- Looplane: email-only authentication, automatic seven-day trials, unlimited Creator plan.
-- Apply this entire file AFTER 202609180001_looplane.sql. Safe to reapply.
-- Existing trial/payment dates are preserved; no invitations or SMS are required.
begin;

-- NULL is an unlimited entitlement; request-rate controls remain independent.
alter table private.plans alter column mutual_limit drop not null;
alter table private.plans alter column post_limit drop not null;
update private.plans set mutual_limit = null, post_limit = null where code = 'creator';

create table if not exists private.trial_email_claims (
  email_hmac text primary key check (length(email_hmac) = 64),
  trial_id uuid not null references private.trials(id),
  claimed_at timestamptz not null default clock_timestamp()
);
alter table private.trial_email_claims enable row level security;
revoke all on private.trial_email_claims from public, anon, authenticated;

create or replace function private.email_trial_key(address text) returns text
language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac('email:' || lower(btrim(address)),
    (select value from private.secrets where name = 'trial_hmac'), 'sha256'), 'hex')
$$;
revoke all on function private.email_trial_key(text) from public, anon, authenticated;

-- Count all existing trials, including expired ones, without restarting them.
insert into private.trial_email_claims(email_hmac, trial_id, claimed_at)
select private.email_trial_key(a.email), t.id, t.started_at
from private.trials t join auth.users a on a.id = t.user_id
where nullif(btrim(a.email), '') is not null
order by t.started_at, t.id
on conflict (email_hmac) do nothing;

create or replace function private.ensure_email_trial(u uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  a auth.users%rowtype;
  p private.profiles%rowtype;
  fingerprint text;
  new_trial_id uuid := gen_random_uuid();
  t timestamptz;
  days int;
begin
  select * into p from private.profiles where id = u for update;
  if p.id is null or p.status <> 'active' then return false; end if;
  select * into a from auth.users where id = u;
  if a.email_confirmed_at is null or nullif(btrim(a.email), '') is null then return false; end if;
  if exists(select 1 from private.trials where user_id = u)
    or exists(select 1 from private.payments where user_id = u) then return false; end if;
  fingerprint := private.email_trial_key(a.email);
  if exists(select 1 from private.trial_email_claims where email_hmac = fingerprint) then return false; end if;
  t := clock_timestamp();
  select trial_days into days from private.plans where code = 'creator';
  insert into private.trials(id, user_id, started_at, ends_at)
    values(new_trial_id, u, t, t + make_interval(days => days));
  -- The unique claim also handles concurrent accounts claiming the same email.
  insert into private.trial_email_claims(email_hmac, trial_id, claimed_at)
    values(fingerprint, new_trial_id, t) on conflict (email_hmac) do nothing;
  if not found then
    delete from private.trials where id = new_trial_id;
    return false;
  end if;
  insert into private.product_events(user_id, event_name) values(u, 'trial');
  return true;
end $$;
revoke all on function private.ensure_email_trial(uuid) from public, anon, authenticated;

-- Starts on verified email, even when a client uses Supabase Auth directly.
-- On INSERT, looplane_new_user runs first (trigger names execute alphabetically).
create or replace function private.email_verified_trial() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.ensure_email_trial(new.id);
  return new;
end $$;
revoke all on function private.email_verified_trial() from public, anon, authenticated;
drop trigger if exists looplane_start_email_trial on auth.users;
create trigger looplane_start_email_trial
  after insert or update of email, email_confirmed_at on auth.users
  for each row when (new.email_confirmed_at is not null)
  execute function private.email_verified_trial();

-- If an account was suspended before verification, restoring it can grant its
-- first trial. Previously claimed or expired trials are never extended.
drop trigger if exists looplane_resume_email_trial on private.profiles;
create trigger looplane_resume_email_trial
  after update of status on private.profiles
  for each row when (old.status <> 'active' and new.status = 'active')
  execute function private.email_verified_trial();

-- Existing verified accounts blocked by the old phone step get a trial now if
-- they have never had a trial or payment. Claimed trials and paid dates stay intact.
select private.ensure_email_trial(a.id)
from auth.users a join private.profiles p on p.id = a.id
where a.email_confirmed_at is not null and p.status = 'active'
  and not exists(select 1 from private.trials t where t.user_id = a.id)
  and not exists(select 1 from private.payments pay where pay.user_id = a.id);

create or replace function private.access_for(u uuid, t timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a auth.users%rowtype; p private.profiles%rowtype; e timestamptz;
begin
  select * into a from auth.users where id = u;
  select * into p from private.profiles where id = u;
  if p.id is null or p.status <> 'active' then
    return jsonb_build_object('state', coalesce(p.status, 'unavailable'), 'allowed', false, 'ends_at', null);
  end if;
  if a.email_confirmed_at is null or nullif(btrim(a.email), '') is null then
    return jsonb_build_object('state', 'unverified', 'allowed', false, 'ends_at', null);
  end if;
  select max(period_end) into e from private.payments where user_id = u and status = 'success';
  if e > t then return jsonb_build_object('state', 'paid', 'allowed', true, 'ends_at', e); end if;
  select ends_at into e from private.trials where user_id = u;
  if e is not null then
    return jsonb_build_object('state', case when e > t then 'trialing' else 'expired' end,
      'allowed', e > t, 'ends_at', e);
  end if;
  if exists(select 1 from private.payments where user_id = u) then
    return jsonb_build_object('state', 'expired', 'allowed', false, 'ends_at', null);
  end if;
  if exists(select 1 from private.trial_email_claims where email_hmac = private.email_trial_key(a.email)) then
    return jsonb_build_object('state', 'trial_used', 'allowed', false, 'ends_at', null);
  end if;
  return jsonb_build_object('state', 'eligible', 'allowed', false, 'ends_at', null);
end $$;

create or replace function private.command(op text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.current_user_id();t timestamptz;p private.profiles%rowtype;a auth.users%rowtype;ac jsonb;v text;dest uuid;mid uuid;pid uuid;row_m private.mutuals%rowtype;row_p private.posts%rowtype;used int;fp text;trialid uuid;limits private.plans%rowtype;begin
 -- A consistent user lock serializes quota use, with pair locking in ascending order for connection mutations.
 if op in ('accept_mutual','remove_mutual') then
  select * into row_m from private.mutuals where id=(payload->>'id')::uuid and u in(low_id,high_id);
  if row_m.id is null then raise exception 'NOT_FOUND';end if;
  perform id from private.profiles where id in(row_m.low_id,row_m.high_id) order by id for update;
 else perform id from private.profiles where id=u for update;end if;
 if not private.rate('command:'||u::text,120,60) then raise exception 'RATE_LIMIT';end if;
 t:=clock_timestamp();select * into p from private.profiles where id=u;select * into a from auth.users where id=u;select * into limits from private.plans where code='creator';ac:=private.access_for(u,t);
 if p.status<>'active' then raise exception 'ACCOUNT_RESTRICTED';end if;
 if op not in ('profile','trial','remove_mutual','remove_post','billing_check') and not (ac->>'allowed')::boolean then raise exception 'ACCESS_EXPIRED';end if;
 if op='billing_check' then if a.email_confirmed_at is null or nullif(btrim(a.email),'') is null then raise exception 'VERIFY_ACCOUNT';end if;return ac;
 elsif op='profile' then
  v:=lower(replace(coalesce(payload->>'x_handle',p.x_handle),'@',''));if v<>'' and v!~'^[a-z0-9_]{1,15}$' then raise exception 'INVALID_HANDLE';end if;
  if payload ? 'timezone' and not exists(select 1 from pg_timezone_names where name=payload->>'timezone') then raise exception 'INVALID_TIMEZONE';end if;
  update private.profiles set name=coalesce(payload->>'name',name),username=lower(coalesce(payload->>'username',username)),x_handle=v,timezone=coalesce(payload->>'timezone',timezone),notifications=coalesce((payload->>'notifications')::boolean,notifications),onboarded=case when payload->>'onboarded'='true' then true else onboarded end where id=u;
 elsif op='trial' then
  if a.email_confirmed_at is null or nullif(btrim(a.email),'') is null then raise exception 'VERIFY_ACCOUNT';end if;
  perform private.ensure_email_trial(u);
  ac:=private.access_for(u,clock_timestamp());
  if ac->>'state'='trial_used' then raise exception 'TRIAL_USED';end if;
  return ac;
 elsif op='add_mutual' then
  if not private.rate('mutual_request:'||u::text,10,60) then raise exception 'RATE_LIMIT';end if;
  v:=lower(replace(payload->>'handle','@',''));select id into dest from private.profiles where x_handle=v and status='active';
  if dest is null then raise exception 'MEMBER_NOT_FOUND';end if;if dest=u then raise exception 'SELF_MUTUAL';end if;
  if limits.mutual_limit is not null and (select count(*) from private.mutuals where u in(low_id,high_id) and status='accepted')>=limits.mutual_limit then raise exception 'MUTUAL_LIMIT';end if;
  insert into private.mutuals(low_id,high_id,requester_id) values(least(u,dest),greatest(u,dest),u);
  insert into private.notifications(user_id,title) values(dest,p.name||' sent you a connection request.');
 elsif op='accept_mutual' then
  select * into row_m from private.mutuals where id=row_m.id for update;
  if row_m.status<>'pending' or row_m.requester_id=u then raise exception 'INVALID_REQUEST';end if;
  dest:=row_m.requester_id;if not (private.access_for(dest,t)->>'allowed')::boolean then raise exception 'OTHER_ACCESS_EXPIRED';end if;
  if limits.mutual_limit is not null and ((select count(*) from private.mutuals where u in(low_id,high_id) and status='accepted')>=limits.mutual_limit or(select count(*) from private.mutuals where dest in(low_id,high_id) and status='accepted')>=limits.mutual_limit) then raise exception 'MUTUAL_LIMIT';end if;
  update private.mutuals set status='accepted',accepted_at=t where id=row_m.id;
  insert into private.notifications(user_id,title) values(dest,p.name||' accepted your connection request.');
 elsif op='remove_mutual' then update private.mutuals set status='removed' where id=row_m.id;
 elsif op='add_post' then
  if not private.rate('post_submit:'||u::text,10,60) then raise exception 'RATE_LIMIT';end if;
  v:=payload->>'x_id';if v!~'^[1-9][0-9]{0,19}$' or p.x_handle='' or payload->>'handle'<>p.x_handle or payload->>'url'<>'https://x.com/'||p.x_handle||'/status/'||v then raise exception 'INVALID_POST';end if;
  if limits.post_limit is not null then select count(*) into used from private.posts where creator_id=u and created_at>t-interval '24 hours';if used>=limits.post_limit then raise exception 'POST_LIMIT';end if;end if;
  insert into private.posts(creator_id,x_id,url,note,created_at,expires_at) values(u,v,payload->>'url',coalesce(payload->>'note',''),t,t+interval '24 hours') returning id into pid;
  insert into private.recipients(post_id,user_id,mutual_id) select pid,case when low_id=u then high_id else low_id end,id from private.mutuals where u in(low_id,high_id) and status='accepted' and (private.access_for(case when low_id=u then high_id else low_id end,t)->>'allowed')::boolean;
 elsif op='remove_post' then update private.posts set removed_at=t where id=(payload->>'id')::uuid and creator_id=u; if not found then raise exception 'NOT_FOUND';end if;
 elsif op in ('complete','skip','open') then
  pid:=(payload->>'id')::uuid;
  select x.* into row_p from private.posts x join private.recipients r on r.post_id=x.id and r.user_id=u where x.id=pid for update of x;
  if row_p.id is null then raise exception 'NOT_FOUND';end if;
  select mm.* into row_m from private.recipients r join private.mutuals mm on mm.id=r.mutual_id where r.post_id=pid and r.user_id=u for share of mm;
  t:=clock_timestamp();if row_m.status<>'accepted' or row_p.removed_at is not null or row_p.expires_at<=t or not(private.access_for(u,t)->>'allowed')::boolean or not exists(select 1 from private.profiles where id=row_p.creator_id and status='active') then raise exception 'POST_UNAVAILABLE';end if;
  if op='complete' then insert into private.engagements(post_id,user_id,completed_at) values(pid,u,t) on conflict do nothing;update private.recipients set skipped_at=null where post_id=pid and user_id=u;
  elsif op='skip' then update private.recipients set skipped_at=t where post_id=pid and user_id=u and not exists(select 1 from private.engagements where post_id=pid and user_id=u);
  else update private.recipients set opened_at=coalesce(opened_at,t) where post_id=pid and user_id=u;end if;
 else raise exception 'UNKNOWN_ACTION';end if;
 if op in ('trial','add_mutual','add_post','complete') then insert into private.product_events(user_id,event_name) values(u,op);end if;
 return jsonb_build_object('ok',true);
 end$$;

-- Own posts are paginated so older submissions remain reachable without a daily cap.
create or replace function private.posts_page(post_filter text, page_offset int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id(); t timestamptz := clock_timestamp(); result jsonb;
begin
  if post_filter is null or post_filter not in ('all', 'active', 'archived')
    or page_offset is null or page_offset < 0 then raise exception 'INVALID_REQUEST'; end if;
  with rows as (
    select x.id, x.creator_id, pr.name, pr.x_handle as handle, x.url, x.note,
      x.created_at, x.expires_at, x.removed_at
    from private.posts x join private.profiles pr on pr.id = x.creator_id
    where x.creator_id = u and (post_filter = 'all'
      or (post_filter = 'active' and x.removed_at is null and x.expires_at > t)
      or (post_filter = 'archived' and (x.removed_at is not null or x.expires_at <= t)))
    order by x.created_at desc, x.id desc limit 101 offset page_offset
  )
  select jsonb_build_object(
    'posts', (select coalesce(jsonb_agg(v order by v.created_at desc, v.id desc), '[]')
      from (select * from rows order by created_at desc, id desc limit 100) v),
    'has_more', (select count(*) > 100 from rows)) into result;
  return result;
end $$;
create or replace function public.app_posts(post_filter text default 'all', page_offset int default 0) returns jsonb
language sql security invoker set search_path = '' as $$select private.posts_page(post_filter, page_offset)$$;
revoke all on function private.posts_page(text,int), public.app_posts(text,int) from public, anon;
grant execute on function private.posts_page(text,int), public.app_posts(text,int) to authenticated;

notify pgrst, 'reload schema';
commit;
