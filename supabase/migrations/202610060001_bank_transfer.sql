-- Apply after 202610050001_email_beta.sql. Safe to reapply.
-- Existing card subscriptions, trial dates and paid periods are preserved.
begin;

alter table private.checkouts add column if not exists payment_kind text not null default 'subscription'
  check (payment_kind in ('subscription','transfer'));
alter table private.checkouts add column if not exists provider_mode text
  check (provider_mode in ('test','live'));
alter table private.payments add column if not exists payment_kind text not null default 'subscription'
  check (payment_kind in ('subscription','transfer'));
alter table private.payments add column if not exists provider_mode text
  check (provider_mode in ('test','live'));
alter table private.payments add column if not exists period_start timestamptz;
alter table private.payments alter column subscription_code drop not null;

-- A signed refund/dispute may arrive before charge.success. Retain its reference
-- so a later success notification cannot activate already-reversed access.
create table if not exists private.payment_reversals (
  reference text primary key,
  created_at timestamptz not null default clock_timestamp()
);
alter table private.payment_reversals enable row level security;
revoke all on private.payment_reversals from public,anon,authenticated;

-- Preserve the existing card/event implementation behind a private boundary.
do $$
begin
  if to_regprocedure('private.legacy_card_billing(text,jsonb)') is null then
    alter function public.billing_service(text,jsonb) set schema private;
    alter function private.billing_service(text,jsonb) rename to legacy_card_billing;
  end if;
end $$;
revoke all on function private.legacy_card_billing(text,jsonb) from public,anon,authenticated,service_role;

-- Rebuild only manual grants from the verified ledger. This makes early renewal,
-- reordered delivery and a refund of an earlier payment deterministic. Card
-- periods remain provider-owned. Each transfer buys one calendar month in UTC.
create or replace function private.recalculate_transfer_access(u uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r record; card record; boundary timestamptz; starts timestamptz; finishes timestamptz;
  cursor_at timestamptz; seconds_left double precision; gap_seconds double precision;
begin
  perform id from private.profiles where id=u for update;
  for r in select * from private.payments where user_id=u and status='success' and payment_kind='transfer'
    order by paid_at,transaction_id
  loop
    starts:=greatest(r.paid_at,boundary);
    -- Skip card time that already covers this manual grant's starting point.
    for card in select paid_at,period_end from private.payments where user_id=u
      and status='success' and payment_kind='subscription' and period_end>starts
      order by paid_at,period_end
    loop
      exit when card.paid_at>starts;
      starts:=greatest(starts,card.period_end);
    end loop;
    finishes:=((starts at time zone 'UTC')+interval '1 month') at time zone 'UTC';
    seconds_left:=extract(epoch from finishes-starts);
    cursor_at:=starts;
    -- A card charge from an older open checkout may arrive during a manual
    -- period. Keep unused manual credit after that card period. Card charges
    -- after manual time was consumed must never resurrect that time.
    for card in select paid_at,period_end from private.payments where user_id=u
      and status='success' and payment_kind='subscription' and period_end>starts
      order by paid_at,period_end
    loop
      continue when card.period_end<=cursor_at;
      gap_seconds:=greatest(0,extract(epoch from card.paid_at-cursor_at));
      exit when seconds_left<=gap_seconds;
      seconds_left:=seconds_left-gap_seconds;
      cursor_at:=greatest(cursor_at,card.period_end);
    end loop;
    finishes:=cursor_at+make_interval(secs=>seconds_left);
    update private.payments set period_start=starts,period_end=finishes
      where transaction_id=r.transaction_id
      and (period_start is distinct from starts or period_end is distinct from finishes);
    boundary:=finishes;
  end loop;
end $$;
revoke all on function private.recalculate_transfer_access(uuid) from public,anon,authenticated,service_role;

create or replace function public.billing_service(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  u uuid; r private.checkouts%rowtype; old_payment private.payments%rowtype;
  kind text:=coalesce(payload->>'payment_kind','subscription');
  mode text:=payload->>'provider_mode';
  paid timestamptz; t timestamptz; v jsonb; was_reversed boolean;
begin
  if action='prepare' then
    if kind not in ('subscription','transfer') or
       (mode is not null and mode not in ('test','live')) or
       (kind='transfer' and mode is null) then raise exception 'INVALID_REQUEST'; end if;
    u:=(payload->>'user_id')::uuid;
    perform id from private.profiles where id=u for update;
    if not exists(select 1 from private.profiles where id=u and status='active') then
      raise exception 'ACCOUNT_RESTRICTED';
    end if;
    if not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then
      raise exception 'VERIFY_ACCOUNT';
    end if;
    t:=clock_timestamp();
    if kind='transfer' then
      if exists(select 1 from private.billing where user_id=u and subscription_code is not null
        and not cancel_at_period_end and status in ('active','attention')) then
        raise exception 'CANCEL_CARD_RENEWAL';
      end if;
    else
      if exists(select 1 from private.billing where user_id=u and subscription_code is not null
        and status in ('active','non-renewing','attention')) then
        raise exception 'SUBSCRIPTION_EXISTS';
      end if;
      if exists(select 1 from private.payments where user_id=u and status='success'
        and payment_kind='transfer' and period_end>t) then
        raise exception 'MANUAL_ACCESS_ACTIVE';
      end if;
    end if;
    select * into r from private.checkouts where user_id=u and status='pending'
      and payment_kind=kind and provider_mode is not distinct from mode
      and created_at>t-interval '30 minutes' order by created_at desc limit 1;
    if r.reference is null then
      insert into private.checkouts(reference,user_id,payment_kind,provider_mode)
        values('ll-'||replace(gen_random_uuid()::text,'-',''),u,kind,mode) returning * into r;
    end if;
    return to_jsonb(r);

  elsif action='lookup' then
    -- A deleted checkout must never be reassigned by the customer's email/code.
    select * into r from private.checkouts where reference=payload->>'reference';
    if r.reference is not null and r.user_id is null then return null; end if;
    return private.legacy_card_billing(action,payload);

  elsif action in ('complete','complete_transfer') then
    perform pg_advisory_xact_lock(hashtextextended(payload->>'reference',0));
    u:=(payload->>'user_id')::uuid;
    perform id from private.profiles where id=u for update;
    if not exists(select 1 from private.profiles where id=u and status='active') then
      raise exception 'ACCOUNT_RESTRICTED';
    end if;
    -- Check duplicates before touching subscription state or extending access.
    select * into old_payment from private.payments
      where reference=payload->>'reference' or transaction_id=payload->>'transaction_id' limit 1;
    if old_payment.transaction_id is not null then
      if old_payment.user_id is distinct from u or
         old_payment.reference is distinct from payload->>'reference' or
         old_payment.transaction_id is distinct from payload->>'transaction_id' or
         old_payment.payment_kind is distinct from
           (case when action='complete_transfer' then 'transfer' else 'subscription' end) then
        raise exception 'PAYMENT_MISMATCH';
      end if;
      return jsonb_build_object('ok',true,'duplicate',true);
    end if;
    select * into r from private.checkouts where reference=payload->>'reference' for update;
    if r.reference is not null and (r.user_id is distinct from u or
      (r.provider_mode is not null and r.provider_mode is distinct from mode)) then
      raise exception 'PAYMENT_MISMATCH';
    end if;
    select exists(select 1 from private.payment_reversals where reference=payload->>'reference') into was_reversed;

    if action='complete' then
      if r.reference is not null and r.payment_kind<>'subscription' then
        raise exception 'PAYMENT_MISMATCH';
      end if;
      v:=private.legacy_card_billing(action,payload);
      update private.payments set provider_mode=mode where reference=payload->>'reference';
      if was_reversed then
        update private.payments set status='reversed' where reference=payload->>'reference';
        update private.checkouts set status='reversed' where reference=payload->>'reference';
      end if;
      perform private.recalculate_transfer_access(u);
      return v;
    end if;

    paid:=(payload->>'paid_at')::timestamptz;
    if r.reference is null or r.payment_kind<>'transfer' or r.status<>'pending' or
      mode is null or mode not in ('test','live') or
      (payload->>'amount')::bigint is distinct from r.amount_minor or
      r.amount_minor<>100000 or payload->>'currency' is distinct from r.currency or r.currency<>'NGN' or
      payload->>'channel' is distinct from 'bank_transfer' or
      nullif(payload->>'transaction_id','') is null or
      paid is null or not isfinite(paid) or paid>clock_timestamp()+interval '5 minutes' or
      -- Paystack temporary transfer accounts can remain usable for roughly
      -- 25 minutes; allow a small margin while still rejecting stale claims.
      paid<r.created_at-interval '30 minutes' then
      raise exception 'PAYMENT_MISMATCH';
    end if;
    insert into private.payments(transaction_id,reference,user_id,subscription_code,
      amount_minor,currency,paid_at,period_start,period_end,payment_kind,provider_mode,status)
    values(payload->>'transaction_id',r.reference,u,null,r.amount_minor,r.currency,paid,paid,
      ((paid at time zone 'UTC')+interval '1 month') at time zone 'UTC','transfer',mode,
      case when was_reversed then 'reversed' else 'success' end);
    perform private.recalculate_transfer_access(u);
    update private.checkouts set status=case when was_reversed then 'reversed' else 'success' end where reference=r.reference;
    if not was_reversed then
      insert into private.product_events(user_id,event_name) values(u,'transfer_purchased');
      insert into private.notifications(user_id,title)
        values(u,'Your bank transfer is confirmed. One month of Creator access has been added.');
    end if;
    update private.profiles set onboarded=true where id=u and x_handle<>'';
    return jsonb_build_object('ok',true);

  elsif action='reverse' then
    if nullif(payload->>'reference','') is null then raise exception 'PAYMENT_MISMATCH'; end if;
    perform pg_advisory_xact_lock(hashtextextended(payload->>'reference',0));
    select user_id into u from private.payments where reference=payload->>'reference';
    if u is null then select user_id into u from private.checkouts where reference=payload->>'reference'; end if;
    perform id from private.profiles where id=u for update;
    insert into private.payment_reversals(reference) values(payload->>'reference') on conflict do nothing;
    v:=private.legacy_card_billing(action,payload);
    if u is not null then perform private.recalculate_transfer_access(u); end if;
    return v;
  end if;
  return private.legacy_card_billing(action,payload);
end $$;
revoke all on function public.billing_service(text,jsonb) from public,anon,authenticated;
grant execute on function public.billing_service(text,jsonb) to service_role;

-- Expose only the signed-in user's billing display fields, never provider tokens.
create or replace function private.payment_snapshot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.current_user_id(); result jsonb; b private.billing%rowtype;
  has_card boolean; auto_renews boolean; has_manual boolean; pending_ref text;
begin
  result:=private.snapshot();
  select * into b from private.billing where user_id=u;
  has_card:=coalesce(b.subscription_code is not null and b.status in ('active','attention','non-renewing'),false);
  auto_renews:=has_card and b.status in ('active','attention') and not coalesce(b.cancel_at_period_end,false);
  select exists(select 1 from private.payments where user_id=u and payment_kind='transfer'
    and status='success' and period_end>clock_timestamp()) into has_manual;
  select reference into pending_ref from private.checkouts where user_id=u and payment_kind='transfer'
    and status='pending' and created_at>clock_timestamp()-interval '2 days'
    and created_at=(select max(created_at) from private.checkouts where user_id=u and payment_kind='transfer')
    order by created_at desc limit 1;
  return jsonb_set(result,'{billing}',(result->'billing')||jsonb_build_object(
    'has_card_subscription',has_card,'auto_renews',auto_renews,
    'manual_access',has_manual,'pending_transfer_reference',pending_ref));
end $$;
revoke all on function private.payment_snapshot() from public,anon;
grant execute on function private.payment_snapshot() to authenticated;
create or replace function public.app_snapshot() returns jsonb
language sql security invoker set search_path='' as $$select private.payment_snapshot()$$;
revoke all on function public.app_snapshot() from public,anon;
grant execute on function public.app_snapshot() to authenticated;

notify pgrst,'reload schema';
commit;
