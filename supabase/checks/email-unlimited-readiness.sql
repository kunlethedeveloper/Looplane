-- Read-only deployment check. Run AFTER 202610050001_email_beta.sql.
-- Expected result: six PASS rows. No customer information is returned.
-- This verifies database setup, not email delivery, CAPTCHA or payment providers.
select name as check_name,
       case when passed then 'PASS' else 'ACTION NEEDED' end as status
from (values
  ('Creator: NGN 1,000, seven-day trial, unlimited mutuals and posts',
    exists(select 1 from private.plans
      where code = 'creator' and currency = 'NGN' and amount_minor = 100000
        and trial_days = 7 and mutual_limit is null and post_limit is null)),
  ('Email trial claims are private',
    exists(select 1 from pg_class
      where oid = to_regclass('private.trial_email_claims') and relrowsecurity)
    and not coalesce(has_table_privilege('anon', to_regclass('private.trial_email_claims'), 'SELECT,INSERT,UPDATE,DELETE'), true)
    and not coalesce(has_table_privilege('authenticated', to_regclass('private.trial_email_claims'), 'SELECT,INSERT,UPDATE,DELETE'), true)),
  ('Trial starts after email verification',
    exists(select 1 from pg_trigger
      where tgrelid = to_regclass('auth.users') and tgname = 'looplane_start_email_trial'
        and not tgisinternal and tgenabled in ('O', 'A'))),
  ('Reactivation preserves trial eligibility',
    exists(select 1 from pg_trigger
      where tgrelid = to_regclass('private.profiles') and tgname = 'looplane_resume_email_trial'
        and not tgisinternal and tgenabled in ('O', 'A'))),
  ('Trial grant function is private',
    to_regprocedure('private.ensure_email_trial(uuid)') is not null
    and not coalesce(has_function_privilege('anon', to_regprocedure('private.ensure_email_trial(uuid)'), 'EXECUTE'), true)
    and not coalesce(has_function_privilege('authenticated', to_regprocedure('private.ensure_email_trial(uuid)'), 'EXECUTE'), true)),
  ('Post pagination is available to signed-in users only',
    coalesce(has_function_privilege('authenticated', to_regprocedure('public.app_posts(text,integer)'), 'EXECUTE'), false)
    and not coalesce(has_function_privilege('anon', to_regprocedure('public.app_posts(text,integer)'), 'EXECUTE'), true))
) as checks(name, passed);
