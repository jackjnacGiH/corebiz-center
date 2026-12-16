-- Auto-resume paused conversations 10 minutes after the last staff reply
-- (previously 5 minutes, and previously only lazy-resumed on next customer message).
-- Adds a scheduled pg_cron sweep every minute so rooms return to bot_enabled = true
-- cleanly in DB and Realtime UI even when the customer has not messaged again yet.
-- Manual pauses (bot_pause_reason = 'manual' / bot_auto_resume_at IS NULL) stay paused.

CREATE OR REPLACE FUNCTION public.tg_chat_message_inserted()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  UPDATE public.chat_conversations
  SET
    last_message_at = CASE
      WHEN last_message_at IS NULL OR NEW.created_at >= last_message_at
      THEN NEW.created_at
      ELSE last_message_at
    END,
    last_message_preview = CASE
      WHEN last_message_at IS NULL OR NEW.created_at >= last_message_at
      THEN left(NEW.content, 200)
      ELSE last_message_preview
    END,
    unread_count = CASE
      WHEN NEW.sender_type = 'customer' THEN unread_count + 1
      WHEN NEW.sender_type = 'agent'
       AND (
         last_customer_message_at IS NULL
         OR NEW.created_at >= last_customer_message_at
       )
      THEN 0
      ELSE unread_count
    END,
    status = CASE
      WHEN NEW.sender_type = 'customer' THEN 'open'
      ELSE status
    END,
    last_customer_message_at = CASE
      WHEN NEW.sender_type = 'customer'
       AND (
         last_customer_message_at IS NULL
         OR last_customer_message_at < NEW.created_at
       )
      THEN NEW.created_at
      ELSE last_customer_message_at
    END,
    bot_enabled = CASE
      WHEN NEW.sender_type = 'agent' THEN false
      ELSE bot_enabled
    END,
    bot_paused_at = CASE
      WHEN NEW.sender_type = 'agent' THEN now()
      ELSE bot_paused_at
    END,
    bot_pause_reason = CASE
      WHEN NEW.sender_type = 'agent' THEN 'staff_reply'
      ELSE bot_pause_reason
    END,
    bot_auto_resume_at = CASE
      WHEN NEW.sender_type = 'agent' THEN now() + interval '10 minutes'
      ELSE bot_auto_resume_at
    END
  WHERE id = NEW.conversation_id;

  RETURN NEW;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_chat_conversations_bot_auto_resume_due
  ON public.chat_conversations (bot_auto_resume_at)
  WHERE bot_enabled = false AND bot_auto_resume_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.resume_expired_bot_pauses()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.chat_conversations
  SET
    bot_enabled = true,
    bot_paused_at = NULL,
    bot_pause_reason = NULL,
    bot_auto_resume_at = NULL
  WHERE bot_enabled = false
    AND bot_auto_resume_at IS NOT NULL
    AND bot_auto_resume_at <= now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.resume_expired_bot_pauses() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resume_expired_bot_pauses() TO service_role;

SELECT public.resume_expired_bot_pauses();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bot-auto-resume-1m') THEN
      PERFORM cron.unschedule('bot-auto-resume-1m');
    END IF;
    PERFORM cron.schedule(
      'bot-auto-resume-1m',
      '* * * * *',
      'SELECT public.resume_expired_bot_pauses();'
    );
  END IF;
END $$;
