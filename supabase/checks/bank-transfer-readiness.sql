-- Read-only setup check. No customer records or secrets are returned.
with checks as (
  select 'Transfer checkout and payment fields exist' as check_name,
    (select count(*)=5 from information_schema.columns where table_schema='private' and
      ((table_name in ('checkouts','payments') and column_name in ('payment_kind','provider_mode')) or
       (table_name='payments' and column_name='period_start'))) as ready
  union all
  select 'Payment service is restricted to the backend',
    coalesce(has_function_privilege('service_role',to_regprocedure('public.billing_service(text,jsonb)'),'execute'),false)
    and not coalesce(has_function_privilege('anon',to_regprocedure('public.billing_service(text,jsonb)'),'execute'),true)
    and not coalesce(has_function_privilege('authenticated',to_regprocedure('public.billing_service(text,jsonb)'),'execute'),true)
    and position('complete_transfer' in coalesce(pg_get_functiondef(to_regprocedure('public.billing_service(text,jsonb)')),''))>0
  union all
  select 'Calendar-month grant helper is private',
    to_regprocedure('private.recalculate_transfer_access(uuid)') is not null
    and not coalesce(has_function_privilege('authenticated',to_regprocedure('private.recalculate_transfer_access(uuid)'),'execute'),true)
    and not coalesce(has_function_privilege('anon',to_regprocedure('private.recalculate_transfer_access(uuid)'),'execute'),true)
  union all
  select 'Legacy card helper is private',
    to_regprocedure('private.legacy_card_billing(text,jsonb)') is not null
    and not coalesce(has_function_privilege('authenticated',to_regprocedure('private.legacy_card_billing(text,jsonb)'),'execute'),true)
    and not coalesce(has_function_privilege('service_role',to_regprocedure('private.legacy_card_billing(text,jsonb)'),'execute'),true)
  union all
  select 'Refund ordering protection is private',
    coalesce((select relrowsecurity from pg_class where oid=to_regclass('private.payment_reversals')),false)
    and not coalesce(has_table_privilege('authenticated',to_regclass('private.payment_reversals'),'select'),true)
  union all
  select 'Subscription page receives manual-renewal fields',
    to_regprocedure('private.payment_snapshot()') is not null
    and position('private.payment_snapshot()' in coalesce(pg_get_functiondef(to_regprocedure('public.app_snapshot()')),''))>0
)
select check_name,case when ready then 'PASS' else 'ACTION NEEDED' end as status from checks;
