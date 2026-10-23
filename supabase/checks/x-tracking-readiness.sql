-- Read-only. Run after the X tracking migration. Expect ten PASS rows.
with functions as(select
  to_regprocedure('public.app_tracking(text,jsonb)') as app,
  to_regprocedure('public.app_tracking_admin(text,jsonb)') as admin,
  to_regprocedure('public.tracking_service(text,jsonb)') as service),
checks as(
select 'Tracking tables are installed' as check_name,
  (select count(*)=9 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private'
   and c.relname in('tracking_settings','tracking_members','tracking_accounts','tracking_links','tracked_posts','tracking_progress','tracking_usage','tracking_batches','tracking_requests')) as ok
union all select 'Tracking tables have RLS and no ordinary table access',
  (select count(*)=9 and bool_and(c.relrowsecurity and not has_table_privilege('anon',c.oid,'SELECT') and not has_table_privilege('authenticated',c.oid,'SELECT'))
   from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private'
   and c.relname in('tracking_settings','tracking_members','tracking_accounts','tracking_links','tracked_posts','tracking_progress','tracking_usage','tracking_batches','tracking_requests'))
union all select 'User RPC requires an authenticated session',
  coalesce((select has_function_privilege('authenticated',app,'EXECUTE') and not has_function_privilege('anon',app,'EXECUTE')
    and position('private.current_user_id()' in pg_get_functiondef(app))>0 from functions),false)
union all select 'Tester approval is admin-only',
  coalesce((select not has_function_privilege('anon',admin,'EXECUTE') and position('ADMIN_REQUIRED' in pg_get_functiondef(admin))>0 from functions),false)
union all select 'Importer RPC is service-only',
  coalesce((select has_function_privilege('service_role',service,'EXECUTE') and not has_function_privilege('authenticated',service,'EXECUTE')
    and not has_function_privilege('anon',service,'EXECUTE') from functions),false)
union all select 'Ten tester places and 100 tracked accounts are enforced',
  coalesce((select position('>=10' in pg_get_functiondef(admin))>0 and position('>=100' in pg_get_functiondef(app))>0 from functions),false)
union all select 'Private progress cannot be read directly',
  not coalesce(has_table_privilege('authenticated',to_regclass('private.tracking_progress'),'SELECT'),true)
union all select 'Post expiry is fixed to 24 hours after publication',
  exists(select 1 from pg_constraint where conrelid=to_regclass('private.tracked_posts') and contype='c'
    and pg_get_constraintdef(oid) like '%expires_at%published_at%24:00:00%')
union all select 'Budget uses reservations and UTC calendar months',
  coalesce((select position('reserved_micro_usd' in pg_get_functiondef(service))>0 and position('UTC' in pg_get_functiondef(service))>0 from functions),false)
union all select 'Automatic trial creation remains retired',
  not exists(select 1 from pg_trigger where tgname='looplane_start_email_trial' and not tgisinternal)
)
select check_name,case when coalesce(ok,false) then 'PASS' else 'FAIL' end as status from checks;
