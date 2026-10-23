-- Run after 202610170002_x_tracking_beta.sql. Apply the entire file.
-- Switches the beta to TwittrAPI and user-triggered, resumable imports.
-- Historical content, progress and charged usage are preserved on reapplication.
begin;
do $$begin
  if to_regclass('private.tracking_settings') is null then
    raise exception 'Install 202610170002_x_tracking_beta.sql first';
  end if;
end$$;

alter table private.tracking_settings add column if not exists sync_mode text not null default 'scheduled';
alter table private.tracking_settings add column if not exists lease_refresh_id uuid;
alter table private.tracking_settings alter column sync_mode set default 'on_demand';
alter table private.tracking_settings alter column monthly_cap_micro_usd set default 5000000;
update private.tracking_settings set enabled=false,monthly_cap_micro_usd=least(monthly_cap_micro_usd,5000000),
  lease_id=null,lease_until=null,lease_refresh_id=null,last_error=null,sync_mode='on_demand'
  where sync_mode<>'on_demand';
alter table private.tracking_settings drop constraint if exists tracking_settings_monthly_cap_micro_usd_check;
do $$begin
  if not exists(select 1 from pg_constraint where conrelid='private.tracking_settings'::regclass and conname='tracking_budget_v2_check') then
    alter table private.tracking_settings add constraint tracking_budget_v2_check check(monthly_cap_micro_usd between 0 and 5000000);
  end if;
end$$;

create table if not exists private.tracking_refreshes(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references auth.sessions(id) on delete set null,
  account_ids uuid[] not null,
  day date not null default (clock_timestamp() at time zone 'UTC')::date,
  status text not null default 'pending' check(status in('pending','done','blocked','cancelled')),
  retry_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp()+interval '24 hours',
  finished_at timestamptz,last_error text
);
create index if not exists tracking_refreshes_day on private.tracking_refreshes(user_id,day);
create index if not exists tracked_posts_expiry on private.tracked_posts(expires_at);
create unique index if not exists tracking_refreshes_active on private.tracking_refreshes(user_id) where status in('pending','blocked');
alter table private.tracking_refreshes enable row level security;
revoke all on table private.tracking_refreshes from public,anon,authenticated,service_role;
alter table private.tracking_batches add column if not exists refresh_id uuid references private.tracking_refreshes(id) on delete set null;
alter table private.tracking_requests add column if not exists refresh_id uuid references private.tracking_refreshes(id) on delete set null;
-- Legacy background windows cannot be resumed with a new provider's cursor.
-- No account watermark is advanced by retiring these windows.
update private.tracking_batches set status='done' where refresh_id is null and status in('pending','blocked');

-- Keep the existing queue, identity, consent and private-progress implementation.
-- The old entry points become private helpers without any client/service grants.
do $$begin
  if to_regprocedure('private.tracking_app_v1(text,jsonb)') is null then
    alter function public.app_tracking(text,jsonb) set schema private;
    alter function private.app_tracking(text,jsonb) rename to tracking_app_v1;
  end if;
  if to_regprocedure('private.tracking_admin_v1(text,jsonb)') is null then
    alter function public.app_tracking_admin(text,jsonb) set schema private;
    alter function private.app_tracking_admin(text,jsonb) rename to tracking_admin_v1;
  end if;
end$$;
revoke all on function private.tracking_app_v1(text,jsonb),private.tracking_admin_v1(text,jsonb) from public,anon,authenticated,service_role;

create or replace function private.tracking_refresh_allowed(j uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.tracking_refreshes r join auth.sessions a on a.id=r.session_id and a.user_id=r.user_id
   where r.id=j and r.status='pending' and r.expires_at>clock_timestamp() and private.tracking_eligible(r.user_id))
$$;
create or replace function private.tracking_refresh_state(j uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',r.id,'status',case when r.status='blocked' then 'volume_limit'
   when r.status='pending' and r.retry_at>clock_timestamp() then 'retry_later' else r.status end,
   'retry_at',r.retry_at,'last_error',r.last_error,'server_now',clock_timestamp(),
   'refreshes_used',(select count(*) from private.tracking_refreshes where user_id=r.user_id and day=(clock_timestamp() at time zone 'UTC')::date),
   'daily_limit',5) from private.tracking_refreshes r where r.id=j
$$;

create or replace function public.app_tracking(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.current_user_id();t timestamptz:=clock_timestamp();s private.tracking_settings%rowtype;v jsonb;
begin
  if action='status' then
    -- Cleanup is independent of provider credit and needs no paid API call.
    update private.tracked_posts set body='' where expires_at<=t and body<>'';
    delete from private.tracked_posts where expires_at<t-interval '30 days';
  end if;
  if action='add' and char_length(regexp_replace(btrim(coalesce(payload->>'handle','')),'^@',''))<2 then
    raise exception 'TRACKING_HANDLE_UNSUPPORTED';
  end if;
  v:=private.tracking_app_v1(action,payload);
  if action<>'status' then return v;end if;
  select * into s from private.tracking_settings where singleton;
  return v||jsonb_build_object('version',2,'provider','twittrapi','mode','on_demand','daily_refresh_limit',5,
    'refreshes_used',(select count(*) from private.tracking_refreshes where user_id=u and day=(t at time zone 'UTC')::date),
    'refresh_resets_at',(date_trunc('day',t at time zone 'UTC') at time zone 'UTC')+interval '1 day',
    'active_refresh',(select private.tracking_refresh_state(id) from private.tracking_refreshes where user_id=u and status in('pending','blocked') order by created_at desc limit 1),
    'paused_reason',case when not s.enabled then 'paused'
      when coalesce((select used_micro_usd from private.tracking_usage where month=date_trunc('month',t at time zone 'UTC')::date),0)+100>s.monthly_cap_micro_usd then 'budget'
      when exists(select 1 from private.tracking_refreshes where user_id=u and status='blocked') then 'volume_limit'
      when exists(select 1 from private.tracking_refreshes where user_id=u and status='pending' and retry_at>t) then 'provider_error'
      else null end);
end$$;

create or replace function public.app_tracking_admin(action text default 'report',payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare v jsonb;
begin
  v:=private.tracking_admin_v1(action,payload);
  if action='retry_imports' then
    update private.tracking_refreshes set status='pending',retry_at=clock_timestamp(),last_error=null
      where status='blocked' and expires_at>clock_timestamp();
  end if;
  return v||jsonb_build_object('version',2,'provider','twittrapi','mode','on_demand','daily_refresh_limit',5,
    'requests_this_month',coalesce((select requests from private.tracking_usage where month=date_trunc('month',clock_timestamp() at time zone 'UTC')::date),0));
end$$;

-- This authenticated entry point is the only way to create paid work. It binds
-- every refresh to the real user/session and never accepts a client-chosen cap.
create or replace function public.app_tracking_refresh(action text default 'begin',payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.current_user_id();t timestamptz:=clock_timestamp();s private.tracking_settings%rowtype;
  j private.tracking_refreshes%rowtype;ids uuid[];sid uuid:=(auth.jwt()->>'session_id')::uuid;
begin
  if not private.tracking_eligible(u) then raise exception 'TRACKING_INVITE_REQUIRED';end if;
  select * into s from private.tracking_settings where singleton for update;
  if not private.tracking_eligible(u) then raise exception 'TRACKING_INVITE_REQUIRED';end if;
  if not private.rate('tracking-refresh:'||u::text,60,60) then raise exception 'RATE_LIMIT';end if;
  if action not in('begin','resume') then raise exception 'INVALID_REQUEST';end if;
  if not s.enabled then return jsonb_build_object('status','paused');end if;
  update private.tracking_refreshes set status='cancelled',finished_at=t where user_id=u and status in('pending','blocked') and expires_at<=t;
  select * into j from private.tracking_refreshes where user_id=u and status in('pending','blocked')
    and (action='begin' or id=(payload->>'id')::uuid) order by created_at desc limit 1;
  if j.id is not null then
    -- Reauthentication can resume the same cycle; it cannot reset its counter.
    update private.tracking_refreshes set session_id=sid where id=j.id;
    return private.tracking_refresh_state(j.id);
  end if;
  if action='resume' then
    if exists(select 1 from private.tracking_refreshes where id=(payload->>'id')::uuid and user_id=u and status in('done','cancelled')) then
      return private.tracking_refresh_state((payload->>'id')::uuid);
    end if;
    raise exception 'NOT_FOUND';
  end if;
  select array_agg(a.id order by a.id) into ids from private.tracking_links l join private.tracking_accounts a on a.id=l.account_id
    where l.user_id=u and (a.profile_due_at<=t or (a.status='active' and a.due_at<=t));
  if ids is null then return jsonb_build_object('status','fresh','server_now',t);end if;
  if coalesce((select used_micro_usd from private.tracking_usage where month=date_trunc('month',t at time zone 'UTC')::date),0)+100>s.monthly_cap_micro_usd then
    return jsonb_build_object('status','budget');end if;
  if (select count(*) from private.tracking_refreshes where user_id=u and day=(t at time zone 'UTC')::date)>=5 then
    return jsonb_build_object('status','daily_limit','refreshes_used',5,'daily_limit',5,
      'resets_at',(date_trunc('day',t at time zone 'UTC') at time zone 'UTC')+interval '1 day');end if;
  insert into private.tracking_refreshes(user_id,session_id,account_ids) values(u,sid,ids) returning * into j;
  return private.tracking_refresh_state(j.id);
end$$;

-- Service-only worker. Each request reserves exactly $0.0001 BEFORE network
-- access, including empty pages and failures. Unknown/refunded charges are kept
-- conservatively; no browser or concurrent request can spend around the cap.
create or replace function public.tracking_service(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare t timestamptz:=clock_timestamp();s private.tracking_settings%rowtype;token uuid;
  month_key date:=date_trunc('month',clock_timestamp() at time zone 'UTC')::date;
  a private.tracking_accounts%rowtype;b private.tracking_batches%rowtype;r private.tracking_requests%rowtype;j private.tracking_refreshes%rowtype;
  ids uuid[];result jsonb;row_json jsonb;returned_count int;target uuid;old_account uuid;lower_bound timestamptz;upper_bound timestamptz;v text;
begin
  select * into s from private.tracking_settings where singleton for update;
  if action='lease' then
    if not s.enabled or s.sync_mode<>'on_demand' then return jsonb_build_object('status','paused');end if;
    if s.lease_until>t then return jsonb_build_object('status','busy');end if;
    select * into j from private.tracking_refreshes where id=(payload->>'refresh_id')::uuid;
    if j.id is null or not private.tracking_refresh_allowed(j.id) then return jsonb_build_object('status','cancelled');end if;
    if j.retry_at>t then return jsonb_build_object('status','retry_later');end if;
    insert into private.tracking_usage(month) values(month_key) on conflict do nothing;
    if (select used_micro_usd from private.tracking_usage where month=month_key)+100>s.monthly_cap_micro_usd then
      update private.tracking_settings set last_error='budget' where singleton;
      return jsonb_build_object('status','budget');end if;
    token:=gen_random_uuid();
    update private.tracking_settings set lease_id=token,lease_until=t+interval '2 minutes',lease_refresh_id=j.id where singleton;
    update private.tracked_posts set body='' where expires_at<=t and body<>'';
    delete from private.tracked_posts where expires_at<t-interval '30 days';
    delete from private.tracking_batches where status='done' and created_at<t-interval '2 days';
    delete from private.tracking_requests where created_at<t-interval '90 days';
    delete from private.tracking_refreshes where day<(t at time zone 'UTC')::date-30;
    return jsonb_build_object('status','ready','lease',token,'server_now',t);
  end if;
  token:=(payload->>'lease')::uuid;
  if token is null or s.lease_id is distinct from token or s.lease_until<=t then raise exception 'TRACKING_LEASE_REQUIRED';end if;
  if action='release' then
    update private.tracking_settings set lease_id=null,lease_until=null,lease_refresh_id=null,last_run_at=t,
      last_error=nullif(payload->>'error','') where singleton;
    return jsonb_build_object('ok',true);
  end if;
  select * into j from private.tracking_refreshes where id=s.lease_refresh_id;
  if not private.tracking_refresh_allowed(j.id) then
    if j.status='blocked' and private.tracking_eligible(j.user_id) then return private.tracking_refresh_state(j.id);end if;
    return jsonb_build_object('status','cancelled');
  end if;
  if action in('next_profile','next_batch','reserve') and not s.enabled then return null;end if;
  if action='next_profile' then
    select x.* into a from private.tracking_accounts x join private.tracking_links l on l.account_id=x.id and l.user_id=j.user_id
      where x.id=any(j.account_ids) and x.profile_due_at<=t order by x.profile_due_at,x.id limit 1;
    if a.id is null then return null;end if;
    return jsonb_build_object('id',a.id,'handle',a.handle,'x_id',a.x_id);
  elsif action='next_batch' then
    update private.tracking_batches z set status='done' where z.refresh_id=j.id and z.status='pending'
      and exists(select 1 from jsonb_array_elements(z.query_accounts) q where not exists(
        select 1 from private.tracking_accounts x join private.tracking_links l on l.account_id=x.id and l.user_id=j.user_id
          where x.id=(q->>'id')::uuid and x.status='active' and x.x_id=q->>'x_id' and x.handle=q->>'handle'));
    select * into b from private.tracking_batches where refresh_id=j.id and status='pending' and retry_at<=t order by created_at,id limit 1;
    if b.id is null then
      select array_agg(x.id order by x.due_at,x.id),greatest(t-interval '24 hours',min(coalesce(x.checked_through-interval '2 minutes',t-interval '24 hours')))
        into ids,lower_bound from(select z.* from private.tracking_accounts z join private.tracking_links l on l.account_id=z.id and l.user_id=j.user_id
          where z.id=any(j.account_ids) and z.status='active' and z.due_at<=t
            and not exists(select 1 from private.tracking_batches w where w.refresh_id=j.id and w.status in('pending','blocked') and z.id=any(w.account_ids))
          order by z.due_at,z.id limit 10)x;
      upper_bound:=t-interval '90 seconds';
      if ids is null or lower_bound>=upper_bound then return null;end if;
      insert into private.tracking_batches(refresh_id,account_ids,query_accounts,since_at,until_at)
        values(j.id,ids,(select jsonb_agg(jsonb_build_object('id',x.id,'handle',x.handle,'x_id',x.x_id) order by x.id)
          from private.tracking_accounts x where x.id=any(ids)),lower_bound,upper_bound) returning * into b;
    end if;
    if b.until_at<t-interval '24 hours' then
      update private.tracking_batches set status='done' where id=b.id;
      return jsonb_build_object('retry',true);
    end if;
    return jsonb_build_object('id',b.id,'since_at',b.since_at,'until_at',b.until_at,'cursor',b.cursor,'accounts',b.query_accounts);
  elsif action='reserve' then
    v:=payload->>'kind';target:=(payload->>'context_id')::uuid;
    if v='profile' then
      if not exists(select 1 from private.tracking_links where user_id=j.user_id and account_id=target and target=any(j.account_ids)) then return jsonb_build_object('status','cancelled');end if;
    elsif v='search' then
      if not exists(select 1 from private.tracking_batches where id=target and refresh_id=j.id and status='pending' and cursor=coalesce(payload->>'cursor','')) then raise exception 'NOT_FOUND';end if;
    else raise exception 'INVALID_REQUEST';end if;
    insert into private.tracking_usage(month) values(month_key) on conflict do nothing;
    if (select used_micro_usd from private.tracking_usage where month=month_key)+100>s.monthly_cap_micro_usd then return jsonb_build_object('status','budget');end if;
    update private.tracking_usage set used_micro_usd=used_micro_usd+100,requests=requests+1 where month=month_key;
    insert into private.tracking_requests(month,kind,context_id,cursor,reserved_micro_usd,charged_micro_usd,refresh_id)
      values(month_key,v,target,coalesce(payload->>'cursor',''),100,100,j.id) returning * into r;
    return jsonb_build_object('status','reserved','id',r.id);
  elsif action in('profile_result','page_result','request_failed') then
    select * into r from private.tracking_requests where id=(payload->>'request_id')::uuid and refresh_id=j.id for update;
    if r.id is null then raise exception 'NOT_FOUND';end if;
    if r.status<>'pending' then return jsonb_build_object('ok',true,'duplicate',true);end if;
    if action='request_failed' then
      update private.tracking_requests set status='uncertain' where id=r.id;
      update private.tracking_refreshes set retry_at=t+interval '30 minutes',last_error='provider_error' where id=j.id;
      if r.kind='profile' then
        update private.tracking_accounts set profile_due_at=t+interval '30 minutes',last_error='provider_error' where id=r.context_id;
      else update private.tracking_batches set retry_at=t+interval '30 minutes' where id=r.context_id;end if;
      return jsonb_build_object('ok',true);
    elsif action='profile_result' then
      if r.kind<>'profile' then raise exception 'INVALID_REQUEST';end if;
      select * into a from private.tracking_accounts where id=r.context_id;
      if coalesce((payload->>'available')::boolean,false) then
        v:=payload->>'x_id';
        if v is null or v!~'^[1-9][0-9]{0,19}$' or lower(payload->>'handle') is distinct from a.handle then raise exception 'INVALID_REQUEST';end if;
        if a.x_id is not null and a.x_id<>v then
          update private.tracking_accounts set status='unavailable',last_error='identity_changed',profile_due_at=t+interval '7 days' where id=a.id;
          update private.tracked_posts set removed_at=t,body='' where account_id=a.id;
        else
          select id into old_account from private.tracking_accounts where x_id=v and id<>a.id;
          if old_account is not null then
            insert into private.tracking_links(user_id,account_id,added_at) select user_id,old_account,added_at from private.tracking_links where account_id=a.id on conflict do nothing;
            -- A stable ID survives a rename. Update each unfinished cycle's scope.
            update private.tracking_refreshes set account_ids=array_replace(account_ids,a.id,old_account) where a.id=any(account_ids) and status='pending';
            delete from private.tracking_accounts where id=a.id;
            update private.tracking_accounts set handle=lower(payload->>'handle'),name=left(payload->>'name',100),status='active',
              profile_checked_at=t,profile_due_at=t+interval '7 days',due_at=least(due_at,t),last_error=null where id=old_account;
          else update private.tracking_accounts set x_id=v,name=left(payload->>'name',100),status='active',
            profile_checked_at=t,profile_due_at=t+interval '7 days',last_error=null where id=a.id;end if;
        end if;
      else
        update private.tracking_accounts set status='unavailable',profile_checked_at=t,profile_due_at=t+interval '7 days',last_error='not_public_or_unavailable' where id=a.id;
        update private.tracked_posts set removed_at=t,body='' where account_id=a.id;
      end if;
    else
      if r.kind<>'search' then raise exception 'INVALID_REQUEST';end if;
      select * into b from private.tracking_batches where id=r.context_id and refresh_id=j.id for update;
      if b.status<>'pending' or b.cursor<>r.cursor then raise exception 'INVALID_REQUEST';end if;
      returned_count:=(payload->>'returned_count')::int;
      if returned_count is null or returned_count<0 or returned_count>100 or jsonb_typeof(payload->'posts') is distinct from 'array'
        or jsonb_array_length(payload->'posts')>returned_count then raise exception 'INVALID_REQUEST';end if;
      for v in select jsonb_array_elements_text(coalesce(payload->'unavailable_accounts','[]')) loop
        target:=v::uuid;
        if target=any(b.account_ids) then
          update private.tracking_accounts set status='unavailable',last_error='not_public_or_unavailable',profile_due_at=t+interval '7 days' where id=target;
          update private.tracked_posts set removed_at=t,body='' where account_id=target;
        end if;
      end loop;
      for row_json in select value from jsonb_array_elements(payload->'posts') loop
        target:=(row_json->>'account_id')::uuid;
        if not target=any(b.account_ids) or not exists(select 1 from private.tracking_accounts x join private.tracking_links l on l.account_id=x.id and l.user_id=j.user_id
          where x.id=target and x.x_id=row_json->>'author_id' and x.status='active') then continue;end if;
        if not coalesce(row_json->>'id' ~ '^[1-9][0-9]{0,19}$',false) or row_json->>'text' is null or char_length(row_json->>'text')>10000
          or row_json->>'published_at' is null or (row_json->>'published_at')::timestamptz>least(t+interval '1 minute',b.until_at)
          or (row_json->>'published_at')::timestamptz<greatest(t-interval '24 hours',b.since_at) then continue;end if;
        insert into private.tracked_posts(id,account_id,body,published_at,expires_at)
          values(row_json->>'id',target,row_json->>'text',(row_json->>'published_at')::timestamptz,(row_json->>'published_at')::timestamptz+interval '24 hours')
          on conflict(id) do update set body=excluded.body,fetched_at=t where private.tracked_posts.account_id=excluded.account_id
            and private.tracked_posts.removed_at is null and private.tracked_posts.published_at=excluded.published_at;
      end loop;
      update private.tracked_posts set removed_at=t,body='' where account_id=any(b.account_ids)
        and id in(select jsonb_array_elements_text(coalesce(payload->'removed_posts','[]')));
      if jsonb_typeof(payload->'has_more') is distinct from 'boolean' then raise exception 'INVALID_REQUEST';end if;
      if (payload->>'has_more')::boolean then
        v:=payload->>'next_cursor';
        if v is null or v='' or char_length(v)>4000 or v=b.cursor or v=any(b.seen_cursors) or b.pages>=499 then
          update private.tracking_batches set status='blocked' where id=b.id;
          update private.tracking_refreshes set status='blocked',last_error='volume_limit' where id=j.id;
          update private.tracking_settings set last_error='volume_limit' where singleton;
        else update private.tracking_batches set cursor=v,seen_cursors=array_append(seen_cursors,b.cursor),pages=pages+1 where id=b.id;end if;
      else
        update private.tracking_batches set status='done',pages=pages+1 where id=b.id;
        update private.tracking_accounts set checked_through=greatest(coalesce(checked_through,b.until_at),b.until_at),due_at=t+interval '60 minutes',last_error=null
          where id=any(b.account_ids) and status='active';
      end if;
      update private.tracking_usage set posts_returned=posts_returned+returned_count where month=r.month;
    end if;
    update private.tracking_requests set status='settled',charged_micro_usd=100 where id=r.id;
    return jsonb_build_object('ok',true);
  elsif action='finish' then
    if not exists(select 1 from private.tracking_batches where refresh_id=j.id and status in('pending','blocked'))
      and not exists(select 1 from private.tracking_accounts x join private.tracking_links l on l.account_id=x.id and l.user_id=j.user_id
        where x.id=any(j.account_ids) and (x.profile_due_at<=t or (x.status='active' and x.due_at<=t))) then
      update private.tracking_refreshes set status='done',finished_at=t,last_error=null where id=j.id;
    end if;
    return private.tracking_refresh_state(j.id);
  else raise exception 'UNKNOWN_ACTION';end if;
end$$;

revoke all on function private.tracking_refresh_allowed(uuid),private.tracking_refresh_state(uuid) from public,anon,authenticated,service_role;
revoke all on function public.app_tracking(text,jsonb),public.app_tracking_admin(text,jsonb),public.app_tracking_refresh(text,jsonb) from public,anon,service_role;
grant execute on function public.app_tracking(text,jsonb),public.app_tracking_admin(text,jsonb),public.app_tracking_refresh(text,jsonb) to authenticated;
revoke all on function public.tracking_service(text,jsonb) from public,anon,authenticated;
grant execute on function public.tracking_service(text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
