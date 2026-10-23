-- Read-only. Expect twelve PASS rows after BOTH tracking migrations.
with f as(select to_regprocedure('public.app_tracking(text,jsonb)') as app,
 to_regprocedure('public.app_tracking_admin(text,jsonb)') as admin,
 to_regprocedure('public.app_tracking_refresh(text,jsonb)') as refresh,
 to_regprocedure('public.tracking_service(text,jsonb)') as service), checks as(
 select 'Automatic refresh migration is installed' as check_name,
   coalesce((select position('on_demand' in pg_get_functiondef(app))>0 and refresh is not null from f),false) as ok
 union all select 'Shared API cap is at most USD 5 per UTC month',
   exists(select 1 from private.tracking_settings where singleton and sync_mode='on_demand' and monthly_cap_micro_usd between 0 and 5000000)
 union all select 'All ten tracking tables have RLS and no ordinary direct access',
   (select count(*)=10 and bool_and(c.relrowsecurity and not has_table_privilege('anon',c.oid,'SELECT') and not has_table_privilege('authenticated',c.oid,'SELECT'))
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname in('tracking_settings','tracking_members','tracking_accounts','tracking_links','tracked_posts','tracking_progress','tracking_usage','tracking_batches','tracking_requests','tracking_refreshes'))
 union all select 'Refresh creation requires an authenticated eligible user',
   coalesce((select has_function_privilege('authenticated',refresh,'EXECUTE') and not has_function_privilege('anon',refresh,'EXECUTE')
    and not has_function_privilege('service_role',refresh,'EXECUTE') and position('private.current_user_id()' in pg_get_functiondef(refresh))>0
    and position('private.tracking_eligible(u)' in pg_get_functiondef(refresh))>0 from f),false)
 union all select 'Five refresh cycles per UTC day are enforced in the database',
   coalesce((select position('>=5' in pg_get_functiondef(refresh))>0 and position('UTC' in pg_get_functiondef(refresh))>0 from f),false)
 union all select 'Ten beta seats and 100 accounts per tester are enforced',
   position('>=10' in pg_get_functiondef('private.tracking_admin_v1(text,jsonb)'::regprocedure))>0
   and position('>=100' in pg_get_functiondef('private.tracking_app_v1(text,jsonb)'::regprocedure))>0
 union all select 'Workers are service-only and need a user-owned refresh',
   coalesce((select has_function_privilege('service_role',service,'EXECUTE') and not has_function_privilege('authenticated',service,'EXECUTE')
    and not has_function_privilege('anon',service,'EXECUTE') and position('tracking_refresh_allowed' in pg_get_functiondef(service))>0 from f),false)
 union all select 'Every provider request reserves the fixed tariff before fetching',
   coalesce((select position('used_micro_usd=used_micro_usd+100' in pg_get_functiondef(service))>0
    and position('reserved_micro_usd' in pg_get_functiondef(service))>0 from f),false)
 union all select 'Legacy helpers cannot bypass the new controls',
   not has_function_privilege('authenticated','private.tracking_app_v1(text,jsonb)','EXECUTE')
   and not has_function_privilege('service_role','private.tracking_admin_v1(text,jsonb)','EXECUTE')
   and not has_function_privilege('authenticated','private.tracking_refresh_allowed(uuid)','EXECUTE')
 union all select 'Private completion history cannot be read directly',
   not has_table_privilege('authenticated','private.tracking_progress','SELECT')
 union all select 'Expiry stays fixed to 24 hours after X publication',
   exists(select 1 from pg_constraint where conrelid='private.tracked_posts'::regclass and contype='c' and pg_get_constraintdef(oid) like '%expires_at%published_at%24:00:00%')
 union all select 'Free beta remains available without trials or checkout',
   exists(select 1 from private.plans where code='free_beta' and amount_minor=0)
   and not exists(select 1 from pg_trigger where tgname='looplane_start_email_trial' and not tgisinternal)
)
select check_name,case when coalesce(ok,false) then 'PASS' else 'FAIL' end as status from checks;
