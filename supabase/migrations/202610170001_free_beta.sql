-- Looplane free beta. Apply AFTER the email-only and bank-transfer migrations.
-- Run the entire file. Reapplication preserves all content and financial dates.
-- This changes app access; stop existing Paystack renewals with the rollout script.
begin;

-- Preserve the old paid plan and financial ledger for reconciliation only.
insert into private.plans(code,amount_minor,currency,mutual_limit,post_limit,trial_days)
values('free_beta',0,'NGN',null,null,0)
on conflict(code) do update set amount_minor=0,currency='NGN',
  mutual_limit=null,post_limit=null,trial_days=0;

drop trigger if exists looplane_start_email_trial on auth.users;
drop trigger if exists looplane_resume_email_trial on private.profiles;
create or replace function private.ensure_email_trial(u uuid) returns boolean
language sql security definer set search_path='' as $$select false$$;
create or replace function private.email_verified_trial() returns trigger
language plpgsql security definer set search_path='' as $$begin return new;end$$;
revoke all on function private.ensure_email_trial(uuid),private.email_verified_trial()
  from public,anon,authenticated,service_role;

-- One access rule for the queue, connections and every protected write.
-- Database/session validation still happens in private.current_user_id().
create or replace function private.access_for(u uuid,t timestamptz) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a auth.users%rowtype;p private.profiles%rowtype;
begin
  select * into p from private.profiles where id=u;
  select * into a from auth.users where id=u;
  if p.id is null or p.status<>'active' then
    return jsonb_build_object('policy','free_beta','state',coalesce(p.status,'unavailable'),
      'allowed',false,'ends_at',null);
  end if;
  if a.email_confirmed_at is null or nullif(btrim(a.email),'') is null then
    return jsonb_build_object('policy','free_beta','state','unverified','allowed',false,'ends_at',null);
  end if;
  return jsonb_build_object('policy','free_beta','state','free_beta','allowed',true,'ends_at',null);
end $$;
revoke all on function private.access_for(uuid,timestamptz) from public,anon,authenticated,service_role;

create or replace function private.command(op text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.current_user_id();t timestamptz;p private.profiles%rowtype;a auth.users%rowtype;ac jsonb;v text;dest uuid;mid uuid;pid uuid;row_m private.mutuals%rowtype;row_p private.posts%rowtype;used int;limits private.plans%rowtype;begin
 if op='trial' then raise exception 'TRIAL_RETIRED';end if;
 if op='billing_check' then raise exception 'BILLING_DISABLED';end if;
 -- A consistent user lock serializes quota use, with pair locking in ascending order for connection mutations.
 if op in ('accept_mutual','remove_mutual') then
  select * into row_m from private.mutuals where id=(payload->>'id')::uuid and u in(low_id,high_id);
  if row_m.id is null then raise exception 'NOT_FOUND';end if;
  perform id from private.profiles where id in(row_m.low_id,row_m.high_id) order by id for update;
 else perform id from private.profiles where id=u for update;end if;
 if not private.rate('command:'||u::text,120,60) then raise exception 'RATE_LIMIT';end if;
 t:=clock_timestamp();select * into p from private.profiles where id=u;select * into a from auth.users where id=u;select * into limits from private.plans where code='free_beta';ac:=private.access_for(u,t);
 if p.status<>'active' then raise exception 'ACCOUNT_RESTRICTED';end if;
 if op not in ('profile','remove_mutual','remove_post') and not (ac->>'allowed')::boolean then raise exception 'ACCESS_EXPIRED';end if;
 if op='profile' then
  v:=lower(replace(coalesce(payload->>'x_handle',p.x_handle),'@',''));if v<>'' and v!~'^[a-z0-9_]{1,15}$' then raise exception 'INVALID_HANDLE';end if;
  if payload ? 'timezone' and not exists(select 1 from pg_timezone_names where name=payload->>'timezone') then raise exception 'INVALID_TIMEZONE';end if;
  update private.profiles set name=coalesce(payload->>'name',name),username=lower(coalesce(payload->>'username',username)),x_handle=v,timezone=coalesce(payload->>'timezone',timezone),notifications=coalesce((payload->>'notifications')::boolean,notifications),onboarded=case when payload->>'onboarded'='true' then true else onboarded end where id=u;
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
 if op in ('add_mutual','add_post','complete') then insert into private.product_events(user_id,event_name) values(u,op);end if;
 return jsonb_build_object('ok',true);
 end$$;


-- Retain the verified-payment processor, but remove every route to a new checkout.
-- This also blocks a stale deployment from opening new card/transfer checkouts.
do $$begin
  if to_regprocedure('private.paid_billing_service(text,jsonb)') is null then
    if to_regprocedure('private.legacy_card_billing(text,jsonb)') is null then
      raise exception 'Apply 202610060001_bank_transfer.sql before the free-beta migration';
    end if;
    alter function public.billing_service(text,jsonb) set schema private;
    alter function private.billing_service(text,jsonb) rename to paid_billing_service;
  end if;
end $$;
revoke all on function private.paid_billing_service(text,jsonb) from public,anon,authenticated,service_role;

create or replace function public.billing_service(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare cursor_id uuid;result jsonb;
begin
  if action in ('prepare','checkout_url') then raise exception 'BILLING_DISABLED';end if;
  if action='free_beta_subscription_owner' then
    return (select jsonb_build_object('user_id',user_id) from private.billing
      where subscription_code=payload->>'subscription_code');
  end if;
  if action='free_beta_subscriptions' then
    cursor_id:=nullif(payload->>'after','')::uuid;
    with rows as (
      select b.user_id,b.subscription_code,b.status,b.cancel_at_period_end
      from private.billing b where b.subscription_code is not null
        and (cursor_id is null or b.user_id>cursor_id)
      order by b.user_id limit 101
    )
    select jsonb_build_object('mode','free_beta',
      'subscriptions',(select coalesce(jsonb_agg(x order by x.user_id),'[]')
        from(select * from rows order by user_id limit 100)x),
      'has_more',(select count(*)>100 from rows)) into result;
    return result;
  end if;
  -- Verification, reversals, signed-webhook retries, cancellation and deletion
  -- still operate on existing records. They cannot change free-beta access.
  return private.paid_billing_service(action,payload);
end $$;
revoke all on function public.billing_service(text,jsonb) from public,anon,authenticated;
grant execute on function public.billing_service(text,jsonb) to service_role;

-- Legacy billing display/cancellation stays available without purchase controls.
-- Provider email tokens and card data are never exposed by the snapshot.
create or replace function private.payment_snapshot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.current_user_id();result jsonb;b private.billing%rowtype;has_card boolean;
begin
  result:=private.snapshot();
  select * into b from private.billing where user_id=u;
  has_card:=coalesce(b.subscription_code is not null and b.status in ('active','attention','non-renewing'),false);
  return jsonb_set(result,'{billing}',jsonb_build_object('status','free_beta',
    'payments_enabled',false,'has_card_subscription',has_card,
    'auto_renews',has_card and b.status in ('active','attention') and not coalesce(b.cancel_at_period_end,false),
    'cancel_at_period_end',coalesce(b.cancel_at_period_end,false),
    'manual_access',false,'pending_transfer_reference',null,'next_billing_at',null));
end $$;
revoke all on function private.payment_snapshot() from public,anon;
grant execute on function private.payment_snapshot() to authenticated;

create or replace function private.admin_report(target uuid default null,new_status text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.current_user_id();v jsonb;
begin
  if not exists(select 1 from private.profiles where id=u and role='admin' and status='active') then
    raise exception 'ADMIN_REQUIRED';end if;
  if target is not null then
    if target=u or new_status is null or new_status not in ('active','suspended') then
      raise exception 'INVALID_REQUEST';end if;
    update private.profiles set status=new_status where id=target and role<>'admin';
    if not found then raise exception 'NOT_FOUND';end if;
    insert into private.audit_logs(actor_id,action,target) values(u,'account_'||new_status,target::text);
  end if;
  select jsonb_build_object('metrics',jsonb_build_object(
    'total_users',(select count(*) from private.profiles),
    'free_beta_users',(select count(*) from private.profiles p join auth.users a on a.id=p.id
      where p.status='active' and a.email_confirmed_at is not null and nullif(btrim(a.email),'') is not null),
    'suspended_users',(select count(*) from private.profiles where status='suspended'),
    'total_mutuals',(select count(*) from private.mutuals where status='accepted'),
    'total_posts',(select count(*) from private.posts),
    'total_completions',(select count(*) from private.engagements),
    'legacy_renewals_to_check',(select count(*) from private.billing where subscription_code is not null
      and status in ('active','attention') and not cancel_at_period_end),
    'historical_revenue_minor',coalesce((select sum(amount_minor) from private.payments where status='success'),0)),
    'users',coalesce((select jsonb_agg(x) from(select id,name,username,status,created_at
      from private.profiles order by created_at desc limit 200)x),'[]')) into v;
  return v;
end $$;
revoke all on function private.admin_report(uuid,text) from public,anon;
grant execute on function private.admin_report(uuid,text) to authenticated;

notify pgrst,'reload schema';
commit;
