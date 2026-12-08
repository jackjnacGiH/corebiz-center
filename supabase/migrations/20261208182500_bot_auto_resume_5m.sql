-- Auto-resume paused conversations 5 minutes after the last staff reply
-- (previously 24 hours). Manual pause and escalation pauses remain manual unless
-- explicitly resumed or the conversation is marked resolved.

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
      WHEN NEW.sender_type = 'agent' THEN now() + interval '5 minutes'
      ELSE bot_auto_resume_at
    END
  WHERE id = NEW.conversation_id;

  RETURN NEW;
END;
$$;
