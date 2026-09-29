-- Looplane MVP. Apply once to a fresh Supabase project; all times are UTC instants.
create schema if not exists private;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create table private.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 name text not null check(char_length(name) between 1 and 80),
 username text unique not null check(username ~ '^[a-z0-9_]{3,25}$'),
 x_handle text not null default '' check(x_handle='' or x_handle ~ '^[a-z0-9_]{1,15}$'),
 timezone text not null default 'Africa/Lagos', notifications boolean not null default true,
 role text not null default 'member' check(role in ('member','admin')),
 status text not null default 'active' check(status in ('active','suspended','deleting')),
 onboarded boolean not null default false, created_at timestamptz not null default clock_timestamp()
);
create unique index profile_x_handle on private.profiles(x_handle) where x_handle<>'';
create table private.plans (code text primary key, amount_minor bigint not null, currency text not null, mutual_limit int not null, post_limit int not null, trial_days int not null);
insert into private.plans values ('creator',100000,'NGN',100,2,7);
create table private.secrets (name text primary key, value text not null);
insert into private.secrets values ('trial_hmac',encode(extensions.gen_random_bytes(32),'hex'));
create table private.trials (id uuid primary key default gen_random_uuid(), user_id uuid unique references auth.users(id) on delete set null, started_at timestamptz not null, ends_at timestamptz not null, check(ends_at>started_at));
create table private.trial_identities (phone_hmac text primary key, trial_id uuid not null references private.trials(id), claimed_at timestamptz not null default clock_timestamp());
create table private.mutuals (id uuid primary key default gen_random_uuid(), low_id uuid not null references auth.users(id) on delete cascade, high_id uuid not null references auth.users(id) on delete cascade, requester_id uuid not null references auth.users(id) on delete cascade, status text not null default 'pending' check(status in ('pending','accepted','removed')), created_at timestamptz not null default clock_timestamp(), accepted_at timestamptz, check(low_id<high_id), check(requester_id in (low_id,high_id)));
create unique index mutual_pair on private.mutuals(low_id,high_id) where status in ('pending','accepted');
create index mutual_low on private.mutuals(low_id,status);create index mutual_high on private.mutuals(high_id,status);
create table private.posts (id uuid primary key default gen_random_uuid(), creator_id uuid not null references auth.users(id) on delete cascade, x_id text unique not null check(x_id ~ '^[1-9][0-9]{0,19}$'), url text not null, note text not null default '' check(char_length(note)<=280), created_at timestamptz not null, expires_at timestamptz not null, removed_at timestamptz, check(expires_at=created_at+interval '24 hours'));
create index posts_quota on private.posts(creator_id,created_at desc);create index posts_expiry on private.posts(expires_at,id) where removed_at is null;
create table private.recipients (post_id uuid not null references private.posts(id) on delete cascade,user_id uuid not null references auth.users(id) on delete cascade,mutual_id uuid not null references private.mutuals(id) on delete cascade,opened_at timestamptz,skipped_at timestamptz,primary key(post_id,user_id));
create index recipients_user on private.recipients(user_id,post_id);
create table private.engagements (post_id uuid not null,user_id uuid not null,completed_at timestamptz not null default clock_timestamp(),primary key(post_id,user_id),foreign key(post_id,user_id) references private.recipients(post_id,user_id) on delete cascade);
create index history_user on private.engagements(user_id,completed_at desc);
create table private.billing (user_id uuid primary key references auth.users(id) on delete set null, customer_code text unique, subscription_code text unique, email_token text, status text not null default 'inactive',cancel_at_period_end boolean not null default false,next_billing_at timestamptz,updated_at timestamptz not null default clock_timestamp());
-- The billing record cascades on deletion; the anonymized financial ledger survives separately.
alter table private.billing drop constraint billing_user_id_fkey;
alter table private.billing add constraint billing_user_id_fkey foreign key(user_id) references auth.users(id) on delete cascade;
create table private.checkouts (reference text primary key,user_id uuid references auth.users(id) on delete set null,amount_minor bigint not null default 100000,currency text not null default 'NGN',url text,status text not null default 'pending',created_at timestamptz not null default clock_timestamp());
create index checkouts_owner on private.checkouts(user_id,created_at desc);
create table private.payments (transaction_id text primary key,reference text unique not null,user_id uuid references auth.users(id) on delete set null,subscription_code text not null,amount_minor bigint not null,currency text not null,paid_at timestamptz not null,period_end timestamptz not null,status text not null default 'success',check(period_end>paid_at));
create index payment_access on private.payments(user_id,period_end) where status='success';
create table private.webhook_events (event_key text primary key,event_type text not null,received_at timestamptz not null default clock_timestamp(),processed_at timestamptz,last_error text);
create table private.notifications(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,title text not null,created_at timestamptz not null default clock_timestamp());
create table private.rate_limits (key text primary key,window_start timestamptz not null,hits int not null);
create table private.audit_logs (id uuid primary key default gen_random_uuid(),actor_id uuid references auth.users(id) on delete set null,action text not null,target text,created_at timestamptz not null default clock_timestamp());
create table private.product_events (id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id) on delete set null,event_name text not null,created_at timestamptz not null default clock_timestamp());
-- No tables are exposed to ordinary database clients. Functions are the only application boundary.
do $$declare t record;begin for t in select tablename from pg_tables where schemaname='private' loop execute format('alter table private.%I enable row level security',t.tablename);end loop;end$$;
revoke all on all tables in schema private from public,anon,authenticated;

create function private.new_user() returns trigger language plpgsql security definer set search_path='' as $$begin
 insert into private.profiles(id,name,username) values(new.id,left(coalesce(nullif(new.raw_user_meta_data->>'name',''),'Creator'),80),lower(coalesce(nullif(new.raw_user_meta_data->>'username',''),'user_'||substr(replace(new.id::text,'-',''),1,16))));
 insert into private.product_events(user_id,event_name) values(new.id,'account_created');return new;end$$;
create trigger looplane_new_user after insert on auth.users for each row execute function private.new_user();
create function private.current_user_id() returns uuid language plpgsql security definer set search_path='' as $$declare u uuid:=auth.uid();s text:=auth.jwt()->>'session_id';begin
 if u is null or s is null or not exists(select 1 from auth.sessions where id::text=s and user_id=u) then raise exception 'AUTH_REQUIRED' using errcode='P0001';end if;return u;end$$;
create function private.access_for(u uuid,t timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$declare a auth.users%rowtype;p private.profiles%rowtype;e timestamptz;begin
 select * into a from auth.users where id=u;select * into p from private.profiles where id=u;
 if p.id is null or p.status<>'active' then return jsonb_build_object('state',coalesce(p.status,'unavailable'),'allowed',false,'ends_at',null);end if;
 if a.email_confirmed_at is null or a.phone_confirmed_at is null then return jsonb_build_object('state','unverified','allowed',false,'ends_at',null);end if;
 select max(period_end) into e from private.payments where user_id=u and status='success';
 if e>t then return jsonb_build_object('state','paid','allowed',true,'ends_at',e);end if;
 select ends_at into e from private.trials where user_id=u;
 return jsonb_build_object('state',case when e is null then 'eligible' when e>t then 'trialing' else 'expired' end,'allowed',coalesce(e>t,false),'ends_at',e);
 end$$;
create function private.rate(k text,lim int,secs int) returns boolean language plpgsql security definer set search_path='' as $$declare h int;t timestamptz:=clock_timestamp();begin
 insert into private.rate_limits values(k,t,1) on conflict(key) do update set hits=case when private.rate_limits.window_start<=t-make_interval(secs=>secs) then 1 else private.rate_limits.hits+1 end,window_start=case when private.rate_limits.window_start<=t-make_interval(secs=>secs) then t else private.rate_limits.window_start end returning hits into h;
 return h<=lim;end$$;
create function public.service_rate(bucket text,limit_count int,window_seconds int) returns boolean language sql security definer set search_path='' as $$select private.rate(bucket,limit_count,window_seconds)$$;
revoke all on function public.service_rate from public,anon,authenticated;grant execute on function public.service_rate to service_role;

create function private.snapshot() returns jsonb language plpgsql security definer set search_path='' as $$declare u uuid:=private.current_user_id();t timestamptz:=clock_timestamp();a jsonb:=private.access_for(u,t);p jsonb;q jsonb;h jsonb;o jsonb;m jsonb;n jsonb;b jsonb;begin
 select jsonb_build_object('id',id,'name',name,'username',username,'x_handle',x_handle,'timezone',timezone,'notifications',notifications,'role',role,'onboarded',onboarded) into p from private.profiles where id=u;
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'creator_id',x.creator_id,'name',pr.name,'handle',pr.x_handle,'url',x.url,'note',x.note,'created_at',x.created_at,'expires_at',x.expires_at,'completed_at',e.completed_at,'skipped_at',r.skipped_at) order by x.expires_at,x.id),'[]') into q from private.recipients r join private.posts x on x.id=r.post_id join private.mutuals mm on mm.id=r.mutual_id join private.profiles pr on pr.id=x.creator_id left join private.engagements e on e.post_id=r.post_id and e.user_id=u where r.user_id=u and x.expires_at>t and x.removed_at is null and mm.status='accepted' and pr.status='active' and (a->>'allowed')::boolean;
 select coalesce(jsonb_agg(v),'[]') into h from (select x.id,x.creator_id,pr.name,pr.x_handle as handle,x.url,x.note,x.created_at,x.expires_at,e.completed_at from private.engagements e join private.posts x on x.id=e.post_id join private.profiles pr on pr.id=x.creator_id where e.user_id=u order by e.completed_at desc limit 500) v;
 select coalesce(jsonb_agg(v),'[]') into o from(select x.id,x.creator_id,pr.name,pr.x_handle as handle,x.url,x.note,x.created_at,x.expires_at,x.removed_at from private.posts x join private.profiles pr on pr.id=u where x.creator_id=u order by x.created_at desc limit 200)v;
 select coalesce(jsonb_agg(jsonb_build_object('id',mm.id,'user_id',pr.id,'name',pr.name,'handle',pr.x_handle,'status',mm.status,'incoming',mm.requester_id<>u)),'[]') into m from private.mutuals mm join private.profiles pr on pr.id=case when mm.low_id=u then mm.high_id else mm.low_id end where u in(mm.low_id,mm.high_id) and mm.status in ('pending','accepted');
 select coalesce(jsonb_agg(v),'[]') into n from(select id,title,created_at from private.notifications where user_id=u and coalesce((p->>'notifications')::boolean,true) order by created_at desc limit 50)v;
 select jsonb_build_object('status',status,'next_billing_at',next_billing_at,'cancel_at_period_end',cancel_at_period_end) into b from private.billing where user_id=u;
 return jsonb_build_object('profile',p,'queue',q,'history',h,'posts',o,'mutuals',m,'notices',n,'access',a,'server_now',t,'billing',coalesce(b,jsonb_build_object('status',a->>'state')));end$$;
create function public.app_snapshot() returns jsonb language sql security invoker set search_path='' as $$select private.snapshot()$$;

create function private.command(op text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
 if op='billing_check' then if a.email_confirmed_at is null or a.phone_confirmed_at is null then raise exception 'VERIFY_ACCOUNT';end if;return ac;
 elsif op='profile' then
  v:=lower(replace(coalesce(payload->>'x_handle',p.x_handle),'@',''));if v<>'' and v!~'^[a-z0-9_]{1,15}$' then raise exception 'INVALID_HANDLE';end if;
  if payload ? 'timezone' and not exists(select 1 from pg_timezone_names where name=payload->>'timezone') then raise exception 'INVALID_TIMEZONE';end if;
  update private.profiles set name=coalesce(payload->>'name',name),username=lower(coalesce(payload->>'username',username)),x_handle=v,timezone=coalesce(payload->>'timezone',timezone),notifications=coalesce((payload->>'notifications')::boolean,notifications),onboarded=case when payload->>'onboarded'='true' then true else onboarded end where id=u;
 elsif op='trial' then
  if a.email_confirmed_at is null or a.phone_confirmed_at is null or a.phone is null then raise exception 'VERIFY_ACCOUNT';end if;
  if exists(select 1 from private.trials where user_id=u) then return private.access_for(u,t);end if;
  fp:=encode(extensions.hmac(regexp_replace(a.phone,'[^0-9]','','g'),(select value from private.secrets where name='trial_hmac'),'sha256'),'hex');
  if exists(select 1 from private.trial_identities where phone_hmac=fp) then raise exception 'TRIAL_USED';end if;
  insert into private.trials(user_id,started_at,ends_at) values(u,t,t+make_interval(days=>limits.trial_days)) returning id into trialid;
  insert into private.trial_identities(phone_hmac,trial_id) values(fp,trialid);
  update private.profiles set onboarded=true where id=u;
 elsif op='add_mutual' then
  if not private.rate('mutual_request:'||u::text,25,86400) then raise exception 'RATE_LIMIT';end if;
  v:=lower(replace(payload->>'handle','@',''));select id into dest from private.profiles where x_handle=v and status='active';
  if dest is null then raise exception 'MEMBER_NOT_FOUND';end if;if dest=u then raise exception 'SELF_MUTUAL';end if;
  if(select count(*) from private.mutuals where requester_id=u and status='pending')>=20 then raise exception 'PENDING_LIMIT';end if;
  if(select count(*) from private.mutuals where u in(low_id,high_id) and status='accepted')>=limits.mutual_limit then raise exception 'MUTUAL_LIMIT';end if;
  insert into private.mutuals(low_id,high_id,requester_id) values(least(u,dest),greatest(u,dest),u);
  insert into private.notifications(user_id,title) values(dest,p.name||' sent you a connection request.');
 elsif op='accept_mutual' then
  select * into row_m from private.mutuals where id=row_m.id for update;
  if row_m.status<>'pending' or row_m.requester_id=u then raise exception 'INVALID_REQUEST';end if;
  dest:=row_m.requester_id;if not (private.access_for(dest,t)->>'allowed')::boolean then raise exception 'OTHER_ACCESS_EXPIRED';end if;
  if(select count(*) from private.mutuals where u in(low_id,high_id) and status='accepted')>=limits.mutual_limit or(select count(*) from private.mutuals where dest in(low_id,high_id) and status='accepted')>=limits.mutual_limit then raise exception 'MUTUAL_LIMIT';end if;
  update private.mutuals set status='accepted',accepted_at=t where id=row_m.id;
  insert into private.notifications(user_id,title) values(dest,p.name||' accepted your connection request.');
 elsif op='remove_mutual' then update private.mutuals set status='removed' where id=row_m.id;
 elsif op='add_post' then
  v:=payload->>'x_id';if v!~'^[1-9][0-9]{0,19}$' or p.x_handle='' or payload->>'handle'<>p.x_handle or payload->>'url'<>'https://x.com/'||p.x_handle||'/status/'||v then raise exception 'INVALID_POST';end if;
  select count(*) into used from private.posts where creator_id=u and created_at>t-interval '24 hours';if used>=limits.post_limit then raise exception 'POST_LIMIT';end if;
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
create function public.app_command(operation text,payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select private.command(operation,payload)$$;
revoke all on function private.snapshot(),private.command(text,jsonb),private.current_user_id(),private.access_for(uuid,timestamptz),private.rate(text,int,int),private.new_user() from public,anon,authenticated;
grant usage on schema private to authenticated;
grant execute on function private.snapshot(),private.command(text,jsonb) to authenticated;
revoke all on function public.app_command(text,jsonb),public.app_snapshot() from public,anon;
grant execute on function public.app_command(text,jsonb),public.app_snapshot() to authenticated;

-- Trusted payment adapter only. Never grant this function to browser roles.
create function public.billing_service(action text,payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$declare u uuid;v jsonb;r private.checkouts%rowtype;begin
 if action='prepare' then
  u:=(payload->>'user_id')::uuid;perform id from private.profiles where id=u for update;
  if exists(select 1 from private.billing where user_id=u and subscription_code is not null and status in ('active','non-renewing')) then raise exception 'SUBSCRIPTION_EXISTS';end if;
  select * into r from private.checkouts where user_id=u and status='pending' and created_at>clock_timestamp()-interval '30 minutes' order by created_at desc limit 1;
  if r.reference is null then insert into private.checkouts(reference,user_id) values('ll-'||replace(gen_random_uuid()::text,'-',''),u) returning * into r;end if;return to_jsonb(r);
 elsif action='checkout_url' then update private.checkouts set url=payload->>'url' where reference=payload->>'reference';
 elsif action='lookup' then
  select user_id into u from private.checkouts where reference=payload->>'reference';
  if u is null then select user_id into u from private.billing where customer_code=payload->>'customer_code' and subscription_code is not null;end if;
  if u is null then return null;end if;
  select jsonb_build_object('user_id',u,'billing',to_jsonb(b),'checkout',(select to_jsonb(c) from private.checkouts c where c.reference=payload->>'reference'),'already_processed',exists(select 1 from private.payments where reference=payload->>'reference')) into v from (select 1) seed left join private.billing b on b.user_id=u;return v;
 elsif action='own' then select to_jsonb(b) into v from private.billing b where user_id=(payload->>'user_id')::uuid;return v;
 elsif action='complete' then
  u:=(payload->>'user_id')::uuid;perform id from private.profiles where id=u for update;
  if not exists(select 1 from private.profiles where id=u and status='active') then raise exception 'ACCOUNT_RESTRICTED';end if;
  if (payload->>'amount')::bigint<>100000 or payload->>'currency'<>'NGN' or (payload->>'period_end')::timestamptz>(payload->>'paid_at')::timestamptz+interval '32 days' then raise exception 'PAYMENT_MISMATCH';end if;
  insert into private.billing(user_id,customer_code,subscription_code,email_token,status,next_billing_at,cancel_at_period_end) values(u,payload->>'customer_code',payload->>'subscription_code',payload->>'email_token',payload->>'status',(payload->>'period_end')::timestamptz,coalesce((payload->>'cancelled')::boolean,false)) on conflict(user_id) do update set customer_code=excluded.customer_code,subscription_code=excluded.subscription_code,email_token=excluded.email_token,status=excluded.status,next_billing_at=excluded.next_billing_at,cancel_at_period_end=excluded.cancel_at_period_end,updated_at=clock_timestamp();
  insert into private.payments(transaction_id,reference,user_id,subscription_code,amount_minor,currency,paid_at,period_end) values(payload->>'transaction_id',payload->>'reference',u,payload->>'subscription_code',(payload->>'amount')::bigint,payload->>'currency',(payload->>'paid_at')::timestamptz,(payload->>'period_end')::timestamptz) on conflict do nothing;
  if found then insert into private.product_events(user_id,event_name) values(u,'subscription_purchased');end if;
  update private.checkouts set status='success' where reference=payload->>'reference';
  update private.profiles set onboarded=true where id=u and x_handle<>'';
 elsif action='sync' then update private.billing set status=payload->>'status',cancel_at_period_end=coalesce((payload->>'cancelled')::boolean,false),updated_at=clock_timestamp() where subscription_code=payload->>'subscription_code';
 elsif action='reverse' then update private.payments set status='reversed' where reference=payload->>'reference';
 elsif action='event' then insert into private.webhook_events(event_key,event_type) values(payload->>'key',payload->>'type') on conflict do nothing;return jsonb_build_object('processed',exists(select 1 from private.webhook_events where event_key=payload->>'key' and processed_at is not null));
 elsif action='event_done' then update private.webhook_events set processed_at=clock_timestamp(),last_error=null where event_key=payload->>'key';
 elsif action='event_failed' then update private.webhook_events set last_error='Provider processing failed; awaiting retry.' where event_key=payload->>'key';
 elsif action='deleting' then update private.profiles set status='deleting' where id=(payload->>'user_id')::uuid;insert into private.audit_logs(actor_id,action) values((payload->>'user_id')::uuid,'deletion_requested');
 else raise exception 'UNKNOWN_ACTION';end if;
 return jsonb_build_object('ok',true);end$$;
revoke all on function public.billing_service(text,jsonb) from public,anon,authenticated;grant execute on function public.billing_service(text,jsonb) to service_role;

create function private.admin_report(target uuid default null,new_status text default null) returns jsonb language plpgsql security definer set search_path='' as $$declare u uuid:=private.current_user_id();v jsonb;begin
 if not exists(select 1 from private.profiles where id=u and role='admin' and status='active') then raise exception 'ADMIN_REQUIRED';end if;
 if target is not null then
  if target=u or new_status not in ('active','suspended') then raise exception 'INVALID_REQUEST';end if;
  update private.profiles set status=new_status where id=target and role<>'admin';insert into private.audit_logs(actor_id,action,target) values(u,'account_'||new_status,target::text);
 end if;
 select jsonb_build_object('metrics',jsonb_build_object('total_users',(select count(*) from private.profiles),'trial_users',(select count(*) from private.trials where ends_at>clock_timestamp()),'paid_subscribers',(select count(distinct user_id) from private.payments where status='success' and period_end>clock_timestamp()),'total_posts',(select count(*) from private.posts),'total_completions',(select count(*) from private.engagements),'revenue_minor',coalesce((select sum(amount_minor) from private.payments where status='success'),0)),'users',coalesce((select jsonb_agg(x) from(select id,name,username,status,created_at from private.profiles order by created_at desc limit 200)x),'[]')) into v;return v;
 end$$;
create function public.app_admin(target uuid default null,new_status text default null) returns jsonb language sql security invoker set search_path='' as $$select private.admin_report(target,new_status)$$;
revoke all on function private.admin_report(uuid,text),public.app_admin(uuid,text) from public,anon;
grant execute on function private.admin_report(uuid,text),public.app_admin(uuid,text) to authenticated;
-- Maintenance (schedule hourly through Supabase cron): prune rate_limit rows older than two days;
-- reconcile unprocessed events, and monitor webhook/provider failures. Expiry never depends on this job.

create function public.app_session() returns uuid language sql security invoker set search_path='' as $$select private.current_user_id()$$;
revoke all on function public.app_session() from public,anon;
grant execute on function private.current_user_id(),public.app_session() to authenticated;

-- History is paginated independently from the compact dashboard snapshot.
create function private.history_page(period text,search_query text,page_offset int) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.current_user_id();t timestamptz:=clock_timestamp();z text;start_at timestamptz;end_at timestamptz;result jsonb;begin
 if period not in ('today','yesterday','7','30') or length(search_query)>80 or page_offset<0 or page_offset>100000 then raise exception 'INVALID_REQUEST';end if;
 select timezone into z from private.profiles where id=u;
 if period in ('today','yesterday') then
  start_at:=((t at time zone z)::date-case when period='yesterday' then 1 else 0 end)::timestamp at time zone z;
  end_at:=(((t at time zone z)::date+case when period='today' then 1 else 0 end)::timestamp at time zone z);
 else start_at:=t-make_interval(days=>period::int);end_at:=t;end if;
 with rows as (select x.id,x.creator_id,pr.name,pr.x_handle as handle,x.url,x.note,x.created_at,x.expires_at,e.completed_at
 from private.engagements e join private.posts x on x.id=e.post_id join private.profiles pr on pr.id=x.creator_id
 where e.user_id=u and e.completed_at>=start_at and e.completed_at<end_at and strpos(lower(pr.x_handle||' '||pr.name),lower(search_query))>0
 order by e.completed_at desc,x.id limit 101 offset page_offset)
 select jsonb_build_object('posts',(select coalesce(jsonb_agg(v),'[]') from(select * from rows limit 100)v),'has_more',(select count(*)>100 from rows)) into result;return result;end$$;
create function public.app_history(period text default '7',search_query text default '',page_offset int default 0) returns jsonb language sql security invoker set search_path='' as $$select private.history_page(period,search_query,page_offset)$$;
revoke all on function private.history_page(text,text,int),public.app_history(text,text,int) from public,anon;
grant execute on function private.history_page(text,text,int),public.app_history(text,text,int) to authenticated;
