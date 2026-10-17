-- Run AFTER 202610170001_free_beta.sql. Expect eight PASS rows.
-- These checks do not cancel Paystack renewals: run the rollout script too.
select 'Free beta: zero price, no trial, unlimited mutuals and posts' as check_name,
  case when exists(select 1 from private.plans where code='free_beta' and amount_minor=0
    and trial_days=0 and mutual_limit is null and post_limit is null) then 'PASS' else 'FAIL' end as status
union all
select 'Verified active users have free access without an expiry',
  case when private.access_for(null,clock_timestamp())->>'policy'='free_beta'
    and not exists(select 1 from private.profiles p join auth.users a on a.id=p.id
      where p.status='active' and a.email_confirmed_at is not null and nullif(btrim(a.email),'') is not null
      and (private.access_for(p.id,clock_timestamp())->>'state' is distinct from 'free_beta'
        or private.access_for(p.id,clock_timestamp())->>'allowed' is distinct from 'true'
        or private.access_for(p.id,clock_timestamp())->>'ends_at' is not null))
    then 'PASS' else 'FAIL' end
union all
select 'Automatic trial creation is retired',
  case when not exists(select 1 from pg_trigger where not tgisinternal
      and tgname in ('looplane_start_email_trial','looplane_resume_email_trial'))
    and private.ensure_email_trial(null)=false then 'PASS' else 'FAIL' end
union all
select 'New checkout creation and checkout URL storage are blocked',
  case when position('BILLING_DISABLED' in pg_get_functiondef('public.billing_service(text,jsonb)'::regprocedure))>0
    and position('checkout_url' in pg_get_functiondef('public.billing_service(text,jsonb)'::regprocedure))>0
    then 'PASS' else 'FAIL' end
union all
select 'Legacy billing processor cannot bypass the free-beta guard',
  case when not has_function_privilege('anon','private.paid_billing_service(text,jsonb)','EXECUTE')
    and not has_function_privilege('authenticated','private.paid_billing_service(text,jsonb)','EXECUTE')
    and not has_function_privilege('service_role','private.paid_billing_service(text,jsonb)','EXECUTE')
    then 'PASS' else 'FAIL' end
union all
select 'Billing and renewal inventory are service-only',
  case when not has_function_privilege('anon','public.billing_service(text,jsonb)','EXECUTE')
    and not has_function_privilege('authenticated','public.billing_service(text,jsonb)','EXECUTE')
    and has_function_privilege('service_role','public.billing_service(text,jsonb)','EXECUTE')
    and position('free_beta_subscriptions' in pg_get_functiondef('public.billing_service(text,jsonb)'::regprocedure))>0
    then 'PASS' else 'FAIL' end
union all
select 'Retired trial commands cannot grant access or start checkout',
  case when position('TRIAL_RETIRED' in pg_get_functiondef('private.command(text,jsonb)'::regprocedure))>0
    and position('BILLING_DISABLED' in pg_get_functiondef('private.command(text,jsonb)'::regprocedure))>0
    and not has_function_privilege('authenticated','private.ensure_email_trial(uuid)','EXECUTE')
    then 'PASS' else 'FAIL' end
union all
select 'Workspace billing display is free beta without purchase controls',
  case when position('free_beta' in pg_get_functiondef('private.payment_snapshot()'::regprocedure))>0
    and position('payments_enabled' in pg_get_functiondef('private.payment_snapshot()'::regprocedure))>0
    then 'PASS' else 'FAIL' end;
