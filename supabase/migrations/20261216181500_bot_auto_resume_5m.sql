-- Reduce temporary staff-reply bot auto-resume window from 10 minutes to 5 minutes.
-- Preserves all per-admin `chat_conversation_reads` unread tracking in `tg_chat_message_inserted()`
-- and preserves manual permanent pauses (`bot_pause_reason = 'manual'`, `bot_auto_resume_at IS NULL`).

CREATE OR REPLACE FUNCTION public.tg_chat_message_inserted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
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
      WHEN NEW.sender_type = 'agent' THEN now() + interval '5 minutes'
      ELSE bot_auto_resume_at
    END
  WHERE id = NEW.conversation_id;

  IF NEW.sender_type = 'customer' THEN
    INSERT INTO public.chat_conversation_reads (
      conversation_id,
      user_id,
      unread_count,
      last_read_at,
      updated_at
    )
    SELECT
      NEW.conversation_id,
      p.id,
      1,
      'epoch'::timestamptz,
      now()
    FROM public.profiles p
    WHERE p.is_active = true
      AND p.role IN ('owner', 'admin', 'staff')
    ON CONFLICT (conversation_id, user_id) DO UPDATE
    SET
      unread_count = public.chat_conversation_reads.unread_count + 1,
      updated_at = now();
  ELSIF NEW.sender_type = 'agent' AND NEW.sender_id IS NOT NULL THEN
    INSERT INTO public.chat_conversation_reads (
      conversation_id,
      user_id,
      unread_count,
      last_read_at,
      updated_at
    )
    VALUES (
      NEW.conversation_id,
      NEW.sender_id,
      0,
      COALESCE(NEW.created_at, now()),
      now()
    )
    ON CONFLICT (conversation_id, user_id) DO UPDATE
    SET
      unread_count = 0,
      last_read_at = GREATEST(public.chat_conversation_reads.last_read_at, EXCLUDED.last_read_at),
      updated_at = now();
  END IF;

  RETURN NEW;
END;
$$;

UPDATE public.chat_conversations
SET bot_auto_resume_at = LEAST(bot_auto_resume_at, COALESCE(bot_paused_at, now()) + interval '5 minutes')
WHERE bot_enabled = false
  AND bot_pause_reason = 'staff_reply'
  AND bot_auto_resume_at IS NOT NULL
  AND bot_auto_resume_at > COALESCE(bot_paused_at, now()) + interval '5 minutes';

DO $$
BEGIN
  IF to_regprocedure('public.resume_expired_bot_pauses()') IS NOT NULL THEN
    PERFORM public.resume_expired_bot_pauses();
  END IF;
END $$;
