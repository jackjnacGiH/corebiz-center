-- Customer delivery & read-receipt tracking for Omni-Chat.
-- Adds `customer_last_read_at` to `chat_conversations` (already published on
-- `supabase_realtime`) plus monotonic, race-safe RPCs for Web Chat (`livechat`)
-- and Facebook Messenger (`message_reads` webhook watermarks).
-- Note: LINE Messaging API does not emit customer read webhooks, so LINE
-- stays at `✓ ส่งแล้ว` while livechat & messenger support `✓✓ อ่านแล้ว`.

ALTER TABLE public.chat_conversations
  ADD COLUMN IF NOT EXISTS customer_last_read_at timestamptz;

CREATE OR REPLACE FUNCTION public.mark_livechat_customer_read(
  p_session_id text,
  p_read_through timestamptz DEFAULT now()
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session text := left(trim(COALESCE(p_session_id, '')), 160);
  v_read_at timestamptz := LEAST(COALESCE(p_read_through, now()), now());
  v_result timestamptz;
BEGIN
  IF length(v_session) < 16 THEN
    RETURN NULL;
  END IF;

  UPDATE public.chat_conversations
  SET customer_last_read_at = GREATEST(COALESCE(customer_last_read_at, '-infinity'::timestamptz), v_read_at)
  WHERE channel = 'livechat'
    AND external_id = v_session
    AND (customer_last_read_at IS NULL OR customer_last_read_at < v_read_at)
  RETURNING customer_last_read_at INTO v_result;

  IF v_result IS NULL THEN
    SELECT customer_last_read_at
    INTO v_result
    FROM public.chat_conversations
    WHERE channel = 'livechat'
      AND external_id = v_session
    LIMIT 1;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_livechat_customer_read(text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_livechat_customer_read(text, timestamptz) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_customer_read_watermark(
  p_channel text,
  p_external_id text,
  p_read_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ext text := trim(COALESCE(p_external_id, ''));
  v_read_at timestamptz;
BEGIN
  IF p_channel NOT IN ('messenger', 'livechat')
     OR v_ext = ''
     OR p_read_at IS NULL THEN
    RETURN false;
  END IF;

  v_read_at := LEAST(p_read_at, now() + interval '5 seconds');

  UPDATE public.chat_conversations
  SET customer_last_read_at = v_read_at
  WHERE channel = p_channel
    AND external_id = v_ext
    AND (customer_last_read_at IS NULL OR customer_last_read_at < v_read_at);

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.record_customer_read_watermark(text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_customer_read_watermark(text, text, timestamptz) TO service_role;
