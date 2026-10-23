-- Apply after 202610170001_free_beta.sql. Run the entire file.
-- Reapplication never re-enables imports, resets spending, or changes beta seats.
begin;
do $$begin
  if not exists(select 1 from private.plans where code='free_beta') then
    raise exception 'Apply the free-beta migration first';
  end if;
end$$;

create table if not exists private.tracking_settings(
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  monthly_cap_micro_usd bigint not null default 12000000
    check(monthly_cap_micro_usd between 0 and 12000000),
  lease_id uuid,lease_until timestamptz,last_run_at timestamptz,
  last_error text check(last_error in ('provider_error','provider_schema','budget','volume_limit','sync_error'))
);
insert into private.tracking_settings(singleton) values(true) on conflict do nothing;
create table if not exists private.tracking_members(
  user_id uuid primary key references auth.users(id) on delete cascade,
  active boolean not null default true,joined_at timestamptz not null default clock_timestamp()
);
create table if not exists private.tracking_accounts(
  id uuid primary key default gen_random_uuid(),
  handle text unique not null check(handle ~ '^[a-z0-9_]{1,15}$'),
  x_id text unique check(x_id ~ '^[1-9][0-9]{0,19}$'),
  name text not null default '' check(char_length(name)<=100),
  status text not null default 'pending' check(status in ('pending','active','unavailable')),
  profile_checked_at timestamptz,profile_due_at timestamptz not null default clock_timestamp(),
  checked_through timestamptz,due_at timestamptz not null default clock_timestamp(),
  last_error text,created_at timestamptz not null default clock_timestamp()
);
create table if not exists private.tracking_links(
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null references private.tracking_accounts(id) on delete cascade,
  added_at timestamptz not null default clock_timestamp(),
  primary key(user_id,account_id)
);
create index if not exists tracking_links_account on private.tracking_links(account_id,user_id);
create table if not exists private.tracked_posts(
  id text primary key check(id ~ '^[1-9][0-9]{0,19}$'),
  account_id uuid not null references private.tracking_accounts(id) on delete cascade,
  body text not null check(char_length(body)<=10000),
  published_at timestamptz not null,expires_at timestamptz not null,
  removed_at timestamptz,fetched_at timestamptz not null default clock_timestamp(),
  check(expires_at=published_at+interval '24 hours')
);
create index if not exists tracked_posts_queue on private.tracked_posts(account_id,expires_at,id) where removed_at is null;
create table if not exists private.tracking_progress(
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id text not null references private.tracked_posts(id) on delete cascade,
  opened_at timestamptz,completed_at timestamptz,skipped_at timestamptz,
  primary key(user_id,post_id)
);
create index if not exists tracking_progress_history on private.tracking_progress(user_id,completed_at desc) where completed_at is not null;
create table if not exists private.tracking_usage(
  month date primary key,used_micro_usd bigint not null default 0 check(used_micro_usd>=0),
  requests int not null default 0,posts_returned int not null default 0
);
create table if not exists private.tracking_batches(
  id uuid primary key default gen_random_uuid(),account_ids uuid[] not null,query_accounts jsonb not null,
  since_at timestamptz not null,until_at timestamptz not null,
  cursor text not null default '',seen_cursors text[] not null default '{}',
  pages int not null default 0,status text not null default 'pending' check(status in ('pending','done','blocked')),
  retry_at timestamptz not null default clock_timestamp(),created_at timestamptz not null default clock_timestamp(),
  check(until_at>since_at)
);
create table if not exists private.tracking_requests(
  id uuid primary key default gen_random_uuid(),month date not null references private.tracking_usage(month),
  kind text not null check(kind in ('profile','search')),context_id uuid not null,cursor text not null default '',
  reserved_micro_usd int not null,charged_micro_usd int not null,
  status text not null default 'pending' check(status in ('pending','settled','uncertain')),
  created_at timestamptz not null default clock_timestamp()
);
do $$declare n text;begin
  foreach n in array array['tracking_settings','tracking_members','tracking_accounts','tracking_links',
    'tracked_posts','tracking_progress','tracking_usage','tracking_batches','tracking_requests'] loop
    execute format('alter table private.%I enable row level security',n);
    execute format('revoke all on table private.%I from public,anon,authenticated,service_role',n);
  end loop;
end$$;

create or replace function private.tracking_eligible(u uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.tracking_members m where m.user_id=u and m.active)
   and coalesce((private.access_for(u,clock_timestamp())->>'allowed')::boolean,false)
$$;
create or replace function private.tracking_watched(a uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.tracking_links l where l.account_id=a and private.tracking_eligible(l.user_id))
$$;

create or replace function public.app_tracking(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.current_user_id();t timestamptz:=clock_timestamp();s private.tracking_settings%rowtype;
  account uuid;pid text;v text;result jsonb;items jsonb;total int;off int;view_name text;post_row private.tracked_posts%rowtype;
begin
  if not coalesce((private.access_for(u,t)->>'allowed')::boolean,false) then raise exception 'ACCESS_EXPIRED';end if;
  select * into s from private.tracking_settings where singleton;
  if action='status' then
    return jsonb_build_object('version',1,'enabled',s.enabled,'enrolled',private.tracking_eligible(u),
      'limit',100,'count',(select count(*) from private.tracking_links where user_id=u),'interval_minutes',60,
      'last_run_at',s.last_run_at,'paused_reason',case when not s.enabled then 'paused'
        when coalesce((select used_micro_usd from private.tracking_usage where month=date_trunc('month',t at time zone 'UTC')::date),0)>=s.monthly_cap_micro_usd-15000 then 'budget'
        when exists(select 1 from private.tracking_batches where status='blocked') then 'volume_limit'
        when exists(select 1 from private.tracking_batches where status='pending' and retry_at>t)
          or exists(select 1 from private.tracking_accounts where last_error='provider_error' and private.tracking_watched(id)) then 'provider_error'
        else s.last_error end,'server_now',t);
  end if;
  if action='history' then
    off:=coalesce((payload->>'offset')::int,0);v:=lower(coalesce(payload->>'q',''));
    if off<0 or off>100000 or char_length(v)>80 then raise exception 'INVALID_REQUEST';end if;
    with rows as(
      select p.id,a.id as creator_id,a.name,a.handle,'https://x.com/'||a.handle||'/status/'||p.id as url,
        ''::text as note,p.published_at as created_at,p.expires_at,g.completed_at,'tracked'::text as source
      from private.tracking_progress g join private.tracked_posts p on p.id=g.post_id
      join private.tracking_accounts a on a.id=p.account_id
      where g.user_id=u and g.completed_at>t-interval '30 days'
        and position(v in lower(a.handle||' '||a.name))>0
      order by g.completed_at desc,p.id desc limit 26 offset off
    )select jsonb_build_object('posts',(select coalesce(jsonb_agg(x),'[]') from(select * from rows limit 25)x),
      'has_more',(select count(*)>25 from rows),'server_now',t) into result;
    return result;
  end if;
  if not private.tracking_eligible(u) then raise exception 'TRACKING_INVITE_REQUIRED';end if;
  if action='accounts' then
    select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'handle',a.handle,'name',a.name,'status',a.status,
      'last_checked_at',a.checked_through,'profile_checked_at',a.profile_checked_at,'last_error',a.last_error)
      order by l.added_at desc),'[]') into items
      from private.tracking_links l join private.tracking_accounts a on a.id=l.account_id where l.user_id=u;
    return jsonb_build_object('accounts',items,'limit',100,'server_now',t);
  elsif action='queue' then
    off:=coalesce((payload->>'offset')::int,0);view_name:=coalesce(payload->>'filter','pending');
    if off<0 or off>100000 or view_name not in ('pending','skipped') then raise exception 'INVALID_REQUEST';end if;
    with visible as(
      select p.id,a.id as creator_id,a.name,a.handle,'https://x.com/'||a.handle||'/status/'||p.id as url,
        p.body as note,p.published_at as created_at,p.expires_at,g.completed_at,g.skipped_at,'tracked'::text as source
      from private.tracking_links l join private.tracking_accounts a on a.id=l.account_id and a.status='active'
      join private.tracked_posts p on p.account_id=a.id and p.expires_at>t and p.removed_at is null
      left join private.tracking_progress g on g.post_id=p.id and g.user_id=u where l.user_id=u
    ), rows as(
      select * from visible where completed_at is null and (case when view_name='skipped' then skipped_at is not null else skipped_at is null end)
      order by expires_at,id limit 26 offset off
    )select jsonb_build_object('posts',(select coalesce(jsonb_agg(x order by x.expires_at,x.id),'[]') from(select * from rows limit 25)x),
      'has_more',(select count(*)>25 from rows),'server_now',t,'stats',jsonb_build_object(
        'remaining',(select count(*) from visible where completed_at is null and skipped_at is null),
        'skipped',(select count(*) from visible where completed_at is null and skipped_at is not null),
        'expiring',(select count(*) from visible where completed_at is null and skipped_at is null and expires_at<t+interval '2 hours'),
        'completed',(select count(*) from private.tracking_progress where user_id=u and completed_at>t-interval '24 hours'))) into result;
    return result;
  end if;
  -- Serialize seat/account changes and quota checks; clients cannot choose their own allowance.
  perform 1 from private.tracking_settings where singleton for update;
  if not private.tracking_eligible(u) then raise exception 'TRACKING_INVITE_REQUIRED';end if;
  select * into s from private.tracking_settings where singleton;
  if not private.rate('tracking:'||u::text,30,60) then raise exception 'RATE_LIMIT';end if;
  if action='add' then
    if not s.enabled then raise exception 'TRACKING_PAUSED';end if;
    v:=lower(regexp_replace(btrim(coalesce(payload->>'handle','')),'^@',''));
    if v!~'^[a-z0-9_]{1,15}$' then raise exception 'INVALID_HANDLE';end if;
    if exists(select 1 from private.tracking_links l join private.tracking_accounts a on a.id=l.account_id where l.user_id=u and a.handle=v) then raise exception 'TRACKING_DUPLICATE';end if;
    if (select count(*) from private.tracking_links where user_id=u)>=100 then raise exception 'TRACKING_LIMIT';end if;
    insert into private.tracking_accounts(handle) values(v) on conflict(handle) do nothing;
    select id into account from private.tracking_accounts where handle=v;
    insert into private.tracking_links(user_id,account_id) values(u,account);
    insert into private.product_events(user_id,event_name) values(u,'x_account_tracked');
  elsif action='remove' then
    delete from private.tracking_links where user_id=u and account_id=(payload->>'id')::uuid;
    if not found then raise exception 'NOT_FOUND';end if;
  elsif action in ('open','complete','skip','restore') then
    pid:=payload->>'id';
    select p.* into post_row from private.tracked_posts p
      join private.tracking_links l on l.account_id=p.account_id and l.user_id=u
      join private.tracking_accounts a on a.id=p.account_id and a.status='active'
      where p.id=pid for update of p;
    if post_row.id is null or post_row.removed_at is not null or post_row.expires_at<=clock_timestamp() then raise exception 'POST_UNAVAILABLE';end if;
    insert into private.tracking_progress(user_id,post_id) values(u,pid) on conflict do nothing;
    if action='complete' then
      update private.tracking_progress set completed_at=coalesce(completed_at,t),skipped_at=null where user_id=u and post_id=pid;
    elsif action='open' then
      update private.tracking_progress set opened_at=coalesce(opened_at,t) where user_id=u and post_id=pid;
    elsif action='skip' then
      update private.tracking_progress set skipped_at=t where user_id=u and post_id=pid and completed_at is null;
    else update private.tracking_progress set skipped_at=null where user_id=u and post_id=pid;end if;
  else raise exception 'UNKNOWN_ACTION';end if;
  return jsonb_build_object('ok',true);
end$$;

create or replace function public.app_tracking_admin(action text default 'report',payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.current_user_id();s private.tracking_settings%rowtype;target uuid;v text;result jsonb;
begin
  if not exists(select 1 from private.profiles where id=u and role='admin' and status='active')
    or not coalesce((private.access_for(u,clock_timestamp())->>'allowed')::boolean,false) then raise exception 'ADMIN_REQUIRED';end if;
  select * into s from private.tracking_settings where singleton for update;
  if action='enroll' then
    v:=lower(btrim(coalesce(payload->>'username','')));
    select p.id into target from private.profiles p join auth.users a on a.id=p.id
      where p.username=v and p.status='active' and a.email_confirmed_at is not null;
    if target is null then raise exception 'TRACKING_USER_NOT_READY';end if;
    if not exists(select 1 from private.tracking_members where user_id=target and active)
      and (select count(*) from private.tracking_members where active)>=10 then raise exception 'TRACKING_SEATS_FULL';end if;
    insert into private.tracking_members(user_id,active) values(target,true) on conflict(user_id) do update set active=true;
  elsif action='revoke' then
    target:=(payload->>'id')::uuid;
    update private.tracking_members set active=false where user_id=target;
    if not found then raise exception 'NOT_FOUND';end if;
  elsif action='toggle' then
    if jsonb_typeof(payload->'enabled')<>'boolean' then raise exception 'INVALID_REQUEST';end if;
    update private.tracking_settings set enabled=(payload->>'enabled')::boolean,last_error=null where singleton;
  elsif action='remove_post' then
    update private.tracked_posts set removed_at=clock_timestamp(),body='' where id=payload->>'id';
    if not found then raise exception 'NOT_FOUND';end if;
  elsif action='retry_imports' then
    update private.tracking_batches set status='pending',cursor='',seen_cursors='{}',pages=0,retry_at=clock_timestamp() where status='blocked';
    update private.tracking_settings set last_error=null where singleton;
  elsif action<>'report' then raise exception 'UNKNOWN_ACTION';end if;
  if action<>'report' then
    insert into private.audit_logs(actor_id,action,target) values(u,'tracking_'||action,coalesce(target::text,payload->>'id'));
  end if;
  select * into s from private.tracking_settings where singleton;
  select jsonb_build_object('enabled',s.enabled,'seat_limit',10,'account_limit',100,
    'monthly_cap_usd',s.monthly_cap_micro_usd/1000000.0,
    'used_usd',coalesce((select used_micro_usd/1000000.0 from private.tracking_usage where month=date_trunc('month',clock_timestamp() at time zone 'UTC')::date),0),
    'last_run_at',s.last_run_at,'last_error',case when exists(select 1 from private.tracking_batches where status='blocked') then 'volume_limit' else s.last_error end,
    'members',coalesce((select jsonb_agg(x order by x.joined_at) from(
      select m.user_id as id,m.active,m.joined_at,p.name,p.username,
        (select count(*) from private.tracking_links where user_id=m.user_id) as tracked
      from private.tracking_members m join private.profiles p on p.id=m.user_id)x),'[]')) into result;
  return result;
end$$;

-- A single lease and atomic per-request reservations prevent overlapping cron
-- invocations, browser refreshes and retries from spending around the limit.
create or replace function public.tracking_service(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare t timestamptz:=clock_timestamp();s private.tracking_settings%rowtype;token uuid;
  month_key date:=date_trunc('month',clock_timestamp() at time zone 'UTC')::date;
  a private.tracking_accounts%rowtype;b private.tracking_batches%rowtype;r private.tracking_requests%rowtype;
  ids uuid[];result jsonb;row_json jsonb;cost int;returned_count int;target uuid;old_account uuid;lower_bound timestamptz;upper_bound timestamptz;v text;
begin
  select * into s from private.tracking_settings where singleton for update;
  if action='lease' then
    if not s.enabled then return jsonb_build_object('status','paused');end if;
    if s.lease_until>t then return jsonb_build_object('status','busy');end if;
    insert into private.tracking_usage(month) values(month_key) on conflict do nothing;
    if (select used_micro_usd from private.tracking_usage where month=month_key)>=s.monthly_cap_micro_usd-15000 then
      update private.tracking_settings set last_error='budget' where singleton;
      return jsonb_build_object('status','budget');end if;
    token:=gen_random_uuid();
    update private.tracking_settings set lease_id=token,lease_until=t+interval '4 minutes' where singleton;
    -- Expired content is not retained in history. Identifiers/progress last 30 days.
    update private.tracked_posts set body='' where expires_at<=t and body<>'';
    delete from private.tracked_posts where expires_at<t-interval '30 days';
    delete from private.tracking_batches where status='done' and created_at<t-interval '2 days';
    delete from private.tracking_requests where created_at<t-interval '90 days';
    return jsonb_build_object('status','ready','lease',token,'server_now',t);
  end if;
  token:=(payload->>'lease')::uuid;
  if token is null or s.lease_id is distinct from token or s.lease_until<=t then raise exception 'TRACKING_LEASE_REQUIRED';end if;
  if action='release' then
    update private.tracking_settings set lease_id=null,lease_until=null,last_run_at=t,
      last_error=nullif(payload->>'error','') where singleton;
    return jsonb_build_object('ok',true);
  elsif action='next_profile' then
    if not s.enabled then return null;end if;
    select * into a from private.tracking_accounts x where x.profile_due_at<=t and private.tracking_watched(x.id)
      order by x.profile_due_at,x.id limit 1;
    if a.id is null then return null;end if;
    return jsonb_build_object('id',a.id,'handle',a.handle,'x_id',a.x_id);
  elsif action='next_batch' then
    if not s.enabled then return null;end if;
    -- A provider cursor belongs to a frozen query. If the cohort changes, restart
    -- its window without advancing any watermark; cached post IDs deduplicate.
    update private.tracking_batches j set status='done' where j.status='pending'
      and exists(select 1 from jsonb_array_elements(j.query_accounts) q where not exists(
        select 1 from private.tracking_accounts x where x.id=(q->>'id')::uuid and x.status='active'
          and x.x_id=q->>'x_id' and x.handle=q->>'handle' and private.tracking_watched(x.id)));
    select * into b from private.tracking_batches where status='pending' and retry_at<=t order by created_at,id limit 1;
    if b.id is null then
      select array_agg(x.id order by x.due_at,x.id),greatest(t-interval '24 hours',min(coalesce(x.checked_through-interval '2 minutes',t-interval '24 hours')))
        into ids,lower_bound from(select z.* from private.tracking_accounts z
          where z.status='active' and z.due_at<=t and private.tracking_watched(z.id)
            and not exists(select 1 from private.tracking_batches j where j.status in ('pending','blocked') and z.id=any(j.account_ids))
          order by z.due_at,z.id limit 10)x;
      upper_bound:=t-interval '90 seconds';
      if ids is null or lower_bound>=upper_bound then return null;end if;
      insert into private.tracking_batches(account_ids,query_accounts,since_at,until_at)
        values(ids,(select jsonb_agg(jsonb_build_object('id',x.id,'handle',x.handle,'x_id',x.x_id) order by x.id)
          from private.tracking_accounts x where x.id=any(ids)),lower_bound,upper_bound) returning * into b;
    end if;
    -- Discard an unfinished window that has fallen outside the 24-hour queue.
    if b.until_at<t-interval '24 hours' then
      update private.tracking_batches set status='done' where id=b.id;
      return jsonb_build_object('retry',true);
    end if;
    result:=jsonb_build_object('id',b.id,'since_at',b.since_at,'until_at',b.until_at,'cursor',b.cursor,'accounts',b.query_accounts);
    return result;
  elsif action='reserve' then
    if not s.enabled then return jsonb_build_object('status','paused');end if;
    v:=payload->>'kind';target:=(payload->>'context_id')::uuid;
    if v='profile' then
      if not exists(select 1 from private.tracking_accounts where id=target and private.tracking_watched(id)) then raise exception 'NOT_FOUND';end if;
      cost:=180;
    elsif v='search' then
      if not exists(select 1 from private.tracking_batches where id=target and status='pending' and cursor=coalesce(payload->>'cursor','')) then raise exception 'NOT_FOUND';end if;
      -- Reserve 100 results, above the documented 20-result search page size.
      cost:=15000;
    else raise exception 'INVALID_REQUEST';end if;
    insert into private.tracking_usage(month) values(month_key) on conflict do nothing;
    if (select used_micro_usd from private.tracking_usage where month=month_key)+cost>s.monthly_cap_micro_usd then
      return jsonb_build_object('status','budget');end if;
    update private.tracking_usage set used_micro_usd=used_micro_usd+cost,requests=requests+1 where month=month_key;
    insert into private.tracking_requests(month,kind,context_id,cursor,reserved_micro_usd,charged_micro_usd)
      values(month_key,v,target,coalesce(payload->>'cursor',''),cost,cost) returning * into r;
    return jsonb_build_object('status','reserved','id',r.id);
  elsif action in ('profile_result','page_result','request_failed') then
    select * into r from private.tracking_requests where id=(payload->>'request_id')::uuid for update;
    if r.id is null then raise exception 'NOT_FOUND';end if;
    if r.status<>'pending' then return jsonb_build_object('ok',true,'duplicate',true);end if;
    if action='request_failed' then
      update private.tracking_requests set status='uncertain' where id=r.id;
      if r.kind='profile' then
        update private.tracking_accounts set profile_due_at=t+interval '30 minutes',last_error='provider_error' where id=r.context_id;
      else update private.tracking_batches set retry_at=t+interval '30 minutes' where id=r.context_id;end if;
      return jsonb_build_object('ok',true);
    elsif action='profile_result' then
      if r.kind<>'profile' then raise exception 'INVALID_REQUEST';end if;
      select * into a from private.tracking_accounts where id=r.context_id;
      if coalesce((payload->>'available')::boolean,false) then
        v:=payload->>'x_id';
        if v!~'^[1-9][0-9]{0,19}$' or lower(payload->>'handle')<>a.handle then raise exception 'INVALID_REQUEST';end if;
        if a.x_id is not null and a.x_id<>v then
          update private.tracking_accounts set status='unavailable',last_error='identity_changed',profile_due_at=t+interval '7 days' where id=a.id;
          update private.tracked_posts set removed_at=t,body='' where account_id=a.id;
        else
          select id into old_account from private.tracking_accounts where x_id=v and id<>a.id;
          if old_account is not null then
            insert into private.tracking_links(user_id,account_id,added_at) select user_id,old_account,added_at from private.tracking_links where account_id=a.id on conflict do nothing;
            delete from private.tracking_accounts where id=a.id;
            update private.tracking_accounts set handle=lower(payload->>'handle'),name=left(payload->>'name',100),status='active',
              profile_checked_at=t,profile_due_at=t+interval '7 days',last_error=null where id=old_account;
          else update private.tracking_accounts set x_id=v,name=left(payload->>'name',100),status='active',
            profile_checked_at=t,profile_due_at=t+interval '7 days',last_error=null where id=a.id;end if;
        end if;
      else
        update private.tracking_accounts set status='unavailable',profile_checked_at=t,profile_due_at=t+interval '7 days',last_error='not_public_or_unavailable' where id=a.id;
        update private.tracked_posts set removed_at=t,body='' where account_id=a.id;
      end if;
      cost:=180;
    else
      if r.kind<>'search' then raise exception 'INVALID_REQUEST';end if;
      select * into b from private.tracking_batches where id=r.context_id for update;
      if b.status<>'pending' or b.cursor<>r.cursor then raise exception 'INVALID_REQUEST';end if;
      returned_count:=(payload->>'returned_count')::int;
      if returned_count<0 or returned_count>100 or jsonb_typeof(payload->'posts')<>'array'
        or jsonb_array_length(payload->'posts')>returned_count then raise exception 'INVALID_REQUEST';end if;
      cost:=greatest(1,returned_count)*150;
      for v in select jsonb_array_elements_text(coalesce(payload->'unavailable_accounts','[]')) loop
        target:=v::uuid;
        if target=any(b.account_ids) then
          update private.tracking_accounts set status='unavailable',last_error='not_public_or_unavailable',
            profile_due_at=t+interval '7 days' where id=target;
          update private.tracked_posts set removed_at=t,body='' where account_id=target;
        end if;
      end loop;
      for row_json in select value from jsonb_array_elements(payload->'posts') loop
        target:=(row_json->>'account_id')::uuid;
        if not target=any(b.account_ids) or not exists(select 1 from private.tracking_accounts where id=target and x_id=row_json->>'author_id' and status='active' and private.tracking_watched(id)) then continue;end if;
        if row_json->>'id' !~ '^[1-9][0-9]{0,19}$' or char_length(row_json->>'text')>10000
          or (row_json->>'published_at')::timestamptz>least(t+interval '1 minute',b.until_at)
          or (row_json->>'published_at')::timestamptz<greatest(t-interval '24 hours',b.since_at) then continue;end if;
        insert into private.tracked_posts(id,account_id,body,published_at,expires_at)
          values(row_json->>'id',target,row_json->>'text',(row_json->>'published_at')::timestamptz,(row_json->>'published_at')::timestamptz+interval '24 hours')
          on conflict(id) do update set body=excluded.body,fetched_at=t
            where private.tracked_posts.account_id=excluded.account_id and private.tracked_posts.removed_at is null
              and private.tracked_posts.published_at=excluded.published_at;
      end loop;
      if (payload->>'has_more')::boolean then
        v:=payload->>'next_cursor';
        if v is null or v='' or v=b.cursor or v=any(b.seen_cursors) or b.pages>=499 then
          update private.tracking_batches set status='blocked' where id=b.id;
          update private.tracking_settings set last_error='volume_limit' where singleton;
        else update private.tracking_batches set cursor=v,seen_cursors=array_append(seen_cursors,b.cursor),pages=pages+1 where id=b.id;end if;
      else
        update private.tracking_batches set status='done',pages=pages+1 where id=b.id;
        update private.tracking_accounts set checked_through=b.until_at,due_at=t+interval '60 minutes',last_error=null
          where id=any(b.account_ids) and status='active';
      end if;
      update private.tracking_usage set posts_returned=posts_returned+returned_count where month=r.month;
    end if;
    update private.tracking_usage set used_micro_usd=used_micro_usd-(r.reserved_micro_usd-cost) where month=r.month;
    update private.tracking_requests set status='settled',charged_micro_usd=cost where id=r.id;
    return jsonb_build_object('ok',true);
  else raise exception 'UNKNOWN_ACTION';end if;
end$$;

revoke all on function private.tracking_eligible(uuid),private.tracking_watched(uuid) from public,anon,authenticated,service_role;
revoke all on function public.app_tracking(text,jsonb),public.app_tracking_admin(text,jsonb) from public,anon,service_role;
grant execute on function public.app_tracking(text,jsonb),public.app_tracking_admin(text,jsonb) to authenticated;
revoke all on function public.tracking_service(text,jsonb) from public,anon,authenticated;
grant execute on function public.tracking_service(text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
