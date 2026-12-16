-- Per-admin Omni-Chat unread state (`chat_conversation_reads`).
-- Decouples each admin/staff member's unread badge and "ยังไม่อ่าน" tab state
-- from the shared `chat_conversations.unread_count` column so one admin
-- opening or replying to a room never clears unread indicators for other admins.
-- Preserves all existing `chat_conversations` updates in `tg_chat_message_inserted()`
-- including `bot_auto_resume_at = now() + interval '10 minutes'`.

CREATE TABLE IF NOT EXISTS public.chat_conversation_reads (
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  unread_count integer NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_read_at timestamptz NOT NULL DEFAULT 'epoch'::timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_conversation_reads_user_unread
  ON public.chat_conversation_reads (user_id, conversation_id)
  WHERE unread_count > 0;

REVOKE ALL ON TABLE public.chat_conversation_reads FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.chat_conversation_reads TO authenticated;
GRANT ALL ON TABLE public.chat_conversation_reads TO service_role;

ALTER TABLE public.chat_conversation_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chat_conversation_reads_own_all ON public.chat_conversation_reads;
CREATE POLICY chat_conversation_reads_own_all
  ON public.chat_conversation_reads
  FOR ALL
  TO authenticated
  USING (
    user_id = (select auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (select auth.uid())
        AND p.is_active = true
        AND p.role IN ('owner', 'admin', 'staff')
    )
  )
  WITH CHECK (
    user_id = (select auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (select auth.uid())
        AND p.is_active = true
        AND p.role IN ('owner', 'admin', 'staff')
    )
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'chat_conversation_reads'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_conversation_reads;
  END IF;
END $$;

INSERT INTO public.chat_conversation_reads (conversation_id, user_id, unread_count, last_read_at, updated_at)
SELECT
  c.id,
  p.id,
  GREATEST(c.unread_count, 1),
  'epoch'::timestamptz,
  now()
FROM public.chat_conversations c
CROSS JOIN public.profiles p
WHERE c.unread_count > 0
  AND p.is_active = true
  AND p.role IN ('owner', 'admin', 'staff')
ON CONFLICT (conversation_id, user_id) DO NOTHING;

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
      WHEN NEW.sender_type = 'agent' THEN now() + interval '10 minutes'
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

CREATE OR REPLACE FUNCTION public.get_my_chat_unread_counts(
  p_conversation_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = v_uid
      AND p.is_active = true
      AND p.role IN ('owner', 'admin', 'staff')
  ) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'supported', true,
    'counts', COALESCE(
      (
        SELECT jsonb_object_agg(conversation_id::text, unread_count)
        FROM public.chat_conversation_reads
        WHERE user_id = v_uid
          AND (
            (p_conversation_ids IS NULL AND unread_count > 0)
            OR (p_conversation_ids IS NOT NULL AND conversation_id = ANY(p_conversation_ids))
          )
      ),
      '{}'::jsonb
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_chat_unread_counts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_chat_unread_counts(uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.mark_conversation_read_for_me(
  p_conversation_id uuid,
  p_last_seen_customer_at timestamptz DEFAULT NULL,
  p_current_status text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_last_customer_at timestamptz;
  v_status text;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = v_uid
      AND p.is_active = true
      AND p.role IN ('owner', 'admin', 'staff')
  ) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;

  SELECT last_customer_message_at, status
  INTO v_last_customer_at, v_status
  FROM public.chat_conversations
  WHERE id = p_conversation_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF p_last_seen_customer_at IS NOT NULL
     AND v_last_customer_at IS NOT NULL
     AND v_last_customer_at > p_last_seen_customer_at THEN
    RETURN false;
  END IF;

  INSERT INTO public.chat_conversation_reads (
    conversation_id,
    user_id,
    unread_count,
    last_read_at,
    updated_at
  )
  VALUES (
    p_conversation_id,
    v_uid,
    0,
    COALESCE(v_last_customer_at, now()),
    now()
  )
  ON CONFLICT (conversation_id, user_id) DO UPDATE
  SET
    unread_count = 0,
    last_read_at = GREATEST(public.chat_conversation_reads.last_read_at, EXCLUDED.last_read_at),
    updated_at = now();

  IF v_status = 'open' AND (p_current_status IS NULL OR p_current_status = 'open') THEN
    UPDATE public.chat_conversations
    SET status = 'assigned'
    WHERE id = p_conversation_id
      AND status = 'open';
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_conversation_read_for_me(uuid, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_conversation_read_for_me(uuid, timestamptz, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.mark_all_conversations_read_for_me()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = v_uid
      AND p.is_active = true
      AND p.role IN ('owner', 'admin', 'staff')
  ) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;

  UPDATE public.chat_conversation_reads
  SET
    unread_count = 0,
    last_read_at = now(),
    updated_at = now()
  WHERE user_id = v_uid
    AND unread_count > 0;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_all_conversations_read_for_me() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_all_conversations_read_for_me() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.mark_conversation_unread_for_me(
  p_conversation_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = v_uid
      AND p.is_active = true
      AND p.role IN ('owner', 'admin', 'staff')
  ) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.chat_conversation_reads (
    conversation_id,
    user_id,
    unread_count,
    last_read_at,
    updated_at
  )
  VALUES (
    p_conversation_id,
    v_uid,
    1,
    'epoch'::timestamptz,
    now()
  )
  ON CONFLICT (conversation_id, user_id) DO UPDATE
  SET
    unread_count = GREATEST(public.chat_conversation_reads.unread_count, 1),
    updated_at = now();

  UPDATE public.chat_conversations
  SET status = 'open'
  WHERE id = p_conversation_id;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_conversation_unread_for_me(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_conversation_unread_for_me(uuid) TO authenticated, service_role;
