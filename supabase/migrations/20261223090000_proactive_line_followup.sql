-- Proactive LINE Follow-up & Personalized Product Showcase ("ติดตามแชท (AI)")
-- Safe rollout: starts with enabled = false, mode = 'queue' so zero unsolicited
-- LINE Push messages are sent until Boss Jack previews/tests and enables it.

ALTER TABLE public.chat_conversations
  ADD COLUMN IF NOT EXISTS proactive_followup_muted boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.proactive_followup_settings (
  id                         boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  enabled                    boolean NOT NULL DEFAULT false,
  mode                       text NOT NULL DEFAULT 'queue' CHECK (mode IN ('queue', 'auto')),
  interval_days              integer NOT NULL DEFAULT 3 CHECK (interval_days BETWEEN 1 AND 60),
  max_quiet_days             integer NOT NULL DEFAULT 30 CHECK (max_quiet_days BETWEEN 3 AND 180),
  max_attempts_per_cycle     integer NOT NULL DEFAULT 3 CHECK (max_attempts_per_cycle BETWEEN 1 AND 10),
  daily_cap                  integer NOT NULL DEFAULT 30 CHECK (daily_cap BETWEEN 1 AND 500),
  send_hour_start            integer NOT NULL DEFAULT 9 CHECK (send_hour_start BETWEEN 0 AND 23),
  send_hour_end              integer NOT NULL DEFAULT 18 CHECK (send_hour_end BETWEEN 1 AND 24),
  allow_high_stock_spotlight boolean NOT NULL DEFAULT true,
  high_stock_min_qty         integer NOT NULL DEFAULT 20 CHECK (high_stock_min_qty >= 1),
  product_variants           jsonb NOT NULL DEFAULT '[
    "สวัสดีค่ะคุณ{ชื่อ} 😊 คุณลูกค้ายังสนใจ {สินค้า} ตัวนี้อยู่ไหมคะ มีข้อมูลสเปกหรือการใช้งานส่วนไหนให้เอยช่วยเพิ่มเติม แจ้งได้เลยนะคะ",
    "คุณ{ชื่อ}คะ 🙏 เอยขออนุญาตติดตามรายการ {สินค้า} ที่เคยสอบถามไว้นะคะ ถ้าต้องการเช็กสเปกหรือให้แนะนำการใช้งาน กดปุ่มด้านล่างได้เลยค่ะ",
    "สวัสดีค่ะคุณ{ชื่อ} หากยังกำลังพิจารณา {สินค้า} อยู่ เอยพร้อมช่วยดูรายละเอียดและเปรียบเทียบรุ่นให้เพิ่มเติมนะคะ ✨",
    "คุณ{ชื่อ}คะ 😊 มีคำถามเพิ่มเติมเกี่ยวกับ {สินค้า} หรืออยากให้เอยช่วยแนะนำเบอร์ที่เหมาะกับชิ้นงานไหมคะ ทักมาได้เลยค่ะ"
  ]'::jsonb,
  spotlight_variants         jsonb NOT NULL DEFAULT '[
    "สวัสดีค่ะคุณ{ชื่อ} 😊 วันนี้เอยขอแนะนำสินค้าพร้อมส่งในสต็อกอย่าง {สินค้า} ค่ะ เผื่อเหมาะกับงานที่กำลังดูแลอยู่ สนใจดูรายละเอียดเพิ่มเติมกดได้เลยนะคะ",
    "คุณ{ชื่อ}คะ ✨ แวะมาแนะนำสินค้ากลุ่มที่เกี่ยวข้องพร้อมส่งค่ะ {สินค้า} งานคุณภาพพร้อมจัดส่งไว หากสนใจสอบถามสเปกทักเอยได้เลยนะคะ",
    "สวัสดีค่ะคุณ{ชื่อ} 🙏 ช่วงนี้ {สินค้า} มีของพร้อมส่งครบนะคะ หากต้องการข้อมูลการใช้งานหรือให้ช่วยคัดรุ่นที่เหมาะกับงาน กดปุ่มสอบถามได้เลยค่ะ"
  ]'::jsonb,
  generic_variants           jsonb NOT NULL DEFAULT '[
    "สวัสดีค่ะคุณ{ชื่อ} มีอะไรให้เอยช่วยเพิ่มเติมไหมคะ 😊",
    "สวัสดีค่ะคุณ{ชื่อ} 🙏 หากต้องการสอบถามสินค้า งานขัด หรือขอคำแนะนำรุ่นที่เหมาะกับหน้างาน ทักเอยได้ตลอดเลยนะคะ",
    "คุณ{ชื่อ}คะ 😊 ช่วงนี้มีงานขัดหรืองานผลิตส่วนไหนให้เอยช่วยดูสินค้าให้เพิ่มเติมไหมคะ"
  ]'::jsonb,
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  updated_by                 uuid REFERENCES auth.users(id),
  CONSTRAINT proactive_followup_hours_chk CHECK (send_hour_end > send_hour_start)
);

INSERT INTO public.proactive_followup_settings (id)
VALUES (true)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.proactive_followup_queue (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id      uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  customer_id          uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  cycle_anchor_at      timestamptz NOT NULL,
  attempt_number       integer NOT NULL DEFAULT 1 CHECK (attempt_number >= 1),
  strategy             text NOT NULL CHECK (strategy IN ('interested_product', 'group_high_stock', 'high_stock_spotlight', 'generic_checkin')),
  product_id           uuid REFERENCES public.products(id) ON DELETE SET NULL,
  product_sku          text,
  product_name         text,
  product_image_url    text,
  product_spec_summary text,
  message_text         text NOT NULL,
  quick_replies        jsonb NOT NULL DEFAULT '[]'::jsonb,
  status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'skipped', 'cancelled', 'failed')),
  skip_reason          text,
  error_message        text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  sent_at              timestamptz,
  sent_by              uuid REFERENCES auth.users(id),
  UNIQUE (conversation_id, cycle_anchor_at, attempt_number)
);

CREATE INDEX IF NOT EXISTS proactive_followup_queue_status_idx
  ON public.proactive_followup_queue (status, created_at DESC);
CREATE INDEX IF NOT EXISTS proactive_followup_queue_conv_idx
  ON public.proactive_followup_queue (conversation_id, created_at DESC);

ALTER TABLE public.proactive_followup_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS proactive_followup_settings_staff_all ON public.proactive_followup_settings;
CREATE POLICY proactive_followup_settings_staff_all
  ON public.proactive_followup_settings
  FOR ALL TO authenticated
  USING (public.is_staff())
  WITH CHECK (public.is_staff());

ALTER TABLE public.proactive_followup_queue ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS proactive_followup_queue_staff_all ON public.proactive_followup_queue;
CREATE POLICY proactive_followup_queue_staff_all
  ON public.proactive_followup_queue
  FOR ALL TO authenticated
  USING (public.is_staff())
  WITH CHECK (public.is_staff());

CREATE OR REPLACE VIEW public.proactive_followup_queue_overview
WITH (security_invoker = true) AS
SELECT
  q.id,
  q.conversation_id,
  q.customer_id,
  q.cycle_anchor_at,
  q.attempt_number,
  q.strategy,
  q.product_id,
  q.product_sku,
  q.product_name,
  q.product_image_url,
  q.product_spec_summary,
  q.message_text,
  q.quick_replies,
  q.status,
  q.skip_reason,
  q.error_message,
  q.created_at,
  q.sent_at,
  q.sent_by,
  c.display_name,
  c.alias_name,
  c.avatar_url,
  c.last_customer_message_at,
  c.last_message_at,
  c.proactive_followup_muted,
  c.bot_enabled,
  cust.name AS customer_name,
  cust.code AS customer_code,
  cust.tier AS customer_tier
FROM public.proactive_followup_queue q
JOIN public.chat_conversations c ON c.id = q.conversation_id
LEFT JOIN public.customers cust ON cust.id = COALESCE(q.customer_id, c.customer_id);

GRANT SELECT ON public.proactive_followup_queue_overview TO authenticated;

-- Vault secret for pg_cron → proactive-followup Edge Function (guarded for PGlite tests)
DO $$
BEGIN
  IF to_regprocedure('vault.create_secret(text,text,text)') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'vault' AND table_name = 'secrets')
  THEN
    IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'PROACTIVE_FOLLOWUP_KEY') THEN
      PERFORM vault.create_secret(
        encode(gen_random_bytes(32), 'hex'),
        'PROACTIVE_FOLLOWUP_KEY',
        'Shared key for proactive-followup pg_cron'
      );
    END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.trigger_proactive_followup_internal()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_key text;
  v_enabled boolean;
BEGIN
  SELECT enabled INTO v_enabled
    FROM public.proactive_followup_settings
   WHERE id = true;
  IF COALESCE(v_enabled, false) IS NOT TRUE THEN
    RETURN;
  END IF;

  SELECT decrypted_secret
    INTO v_key
    FROM vault.decrypted_secrets
   WHERE name = 'PROACTIVE_FOLLOWUP_KEY'
   ORDER BY created_at DESC
   LIMIT 1;
  IF v_key IS NULL OR v_key = '' THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://owoedccmuqnzdtxvywgt.supabase.co/functions/v1/proactive-followup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-followup-key', v_key
    ),
    body := jsonb_build_object('action', 'cron_tick')
  );
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.trigger_proactive_followup_internal() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'proactive-followup-hourly') THEN
      PERFORM cron.unschedule('proactive-followup-hourly');
    END IF;
    PERFORM cron.schedule(
      'proactive-followup-hourly',
      '15 * * * *',
      'SELECT public.trigger_proactive_followup_internal();'
    );
  END IF;
END $$;
