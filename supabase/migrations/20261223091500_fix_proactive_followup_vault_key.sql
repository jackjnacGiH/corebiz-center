-- Follow-up fix for Proactive LINE Follow-up ("ติดตามแชท (AI)"):
-- 1. Create PROACTIVE_FOLLOWUP_KEY in Vault using the hosted 4-arg
--    vault.create_secret(text, text, text, uuid) signature (the previous
--    migration checked 3-arg to_regprocedure which returned NULL on Supabase).
-- 2. Allow 'sending' status on proactive_followup_queue for atomic claims so
--    concurrent send_item / send_batch / cron_tick calls cannot double-push.
-- 3. Revoke anon privileges on the two tables and overview view so pg_graphql
--    does not expose them to anon (RLS already restricts access to is_staff()).

DO $$
BEGIN
  IF to_regclass('vault.secrets') IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'vault'
         AND p.proname = 'create_secret'
     )
  THEN
    IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'PROACTIVE_FOLLOWUP_KEY') THEN
      PERFORM vault.create_secret(
        replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
        'PROACTIVE_FOLLOWUP_KEY',
        'Shared key for proactive-followup pg_cron'
      );
    END IF;
  END IF;
END $$;

ALTER TABLE public.proactive_followup_queue
  DROP CONSTRAINT IF EXISTS proactive_followup_queue_status_check;

ALTER TABLE public.proactive_followup_queue
  ADD CONSTRAINT proactive_followup_queue_status_check
  CHECK (status IN ('pending', 'sending', 'sent', 'skipped', 'cancelled', 'failed'));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.proactive_followup_settings,
                  public.proactive_followup_queue,
                  public.proactive_followup_queue_overview
      FROM anon;
  END IF;
END $$;
