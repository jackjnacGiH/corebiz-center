-- ============================================================================
-- 20261208110000_chatbot_v2_hybrid_rag_and_handoff.sql
--
-- Chatbot v2 upgrade (idempotent, additive, Postgres 17):
--   1. HNSW vector index on knowledge_chunks + pg_trgm indexes on products
--   2. Hybrid RAG RPC: public.match_knowledge_hybrid (vector + FTS + trigram + RRF)
--   3. Atomic KB replacement RPC: public.replace_knowledge_chunks_atomic
--   4. Hybrid product search RPC: public.search_products_hybrid (available stock)
--   5. Widen bot_conversation_memory summary cap 600 -> 1200
--   6. Rate limiting table + atomic RPC: chat_rate_limits / check_chat_rate_limit
--   7. Staff reply auto-pause & resolve auto-resume on chat_conversations
--   8. Feedback table (chat_message_feedback) & get_ai_observability_metrics RPC
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ── 1. Vector HNSW & Trigram Indexes ────────────────────────────────────────

ALTER TABLE public.knowledge_chunks
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'manual';

DO $$
BEGIN
  -- Ensure knowledge_chunks.embedding matches 1536-dim embeddings on fresh DBs
  -- while remaining a no-op on production where it is already vector(1536).
  IF EXISTS (
    SELECT 1
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'knowledge_chunks'
      AND a.attname = 'embedding'
      AND format_type(a.atttypid, a.atttypmod) <> 'vector(1536)'
  ) THEN
    ALTER TABLE public.knowledge_chunks
      ALTER COLUMN embedding TYPE vector(1536)
      USING NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_hnsw_idx
  ON public.knowledge_chunks
  USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS products_name_th_trgm_idx
  ON public.products USING gin (name_th gin_trgm_ops);

CREATE INDEX IF NOT EXISTS products_sku_trgm_idx
  ON public.products USING gin (sku gin_trgm_ops);

CREATE INDEX IF NOT EXISTS products_name_en_trgm_idx
  ON public.products USING gin (name_en gin_trgm_ops);

CREATE INDEX IF NOT EXISTS products_brand_trgm_idx
  ON public.products USING gin (brand gin_trgm_ops);

-- ── 2. Hybrid Knowledge Search (Vector + FTS + Trigram via RRF) ─────────────

CREATE OR REPLACE FUNCTION public.match_knowledge_hybrid(
  query_text text,
  query_embedding vector(1536) DEFAULT NULL,
  match_threshold double precision DEFAULT 0.3,
  match_count integer DEFAULT 5,
  filter_language text DEFAULT NULL,
  filter_visibility text DEFAULT 'public'
)
RETURNS TABLE (
  id uuid,
  title text,
  content text,
  source_path text,
  metadata jsonb,
  tags text[],
  similarity double precision,
  score double precision
)
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $$
DECLARE
  v_query text := btrim(coalesce(query_text, ''));
  v_limit integer := greatest(1, least(coalesce(match_count, 5), 50));
  v_cand_limit integer := greatest(v_limit * 4, 20);
  v_threshold double precision := coalesce(match_threshold, 0.3);
  v_plain_tsq tsquery;
  v_or_tsq tsquery;
BEGIN
  IF v_query <> '' THEN
    v_plain_tsq := plainto_tsquery('simple', v_query);
    IF v_plain_tsq IS NOT NULL AND numnode(v_plain_tsq) > 0 THEN
      v_or_tsq := replace(v_plain_tsq::text, ' & ', ' | ')::tsquery;
    END IF;
  END IF;

  RETURN QUERY
  WITH eligible AS (
    SELECT
      kc.id,
      kc.title,
      kc.content,
      kc.source_path,
      kc.metadata,
      kc.tags,
      kc.embedding,
      (
        coalesce(kc.title, '') || ' ' ||
        coalesce(kc.content, '') || ' ' ||
        coalesce(array_to_string(kc.tags, ' '), '')
      ) AS search_doc
    FROM public.knowledge_chunks kc
    WHERE (filter_visibility IS NULL OR kc.visibility = filter_visibility)
      AND (filter_language IS NULL OR kc.language = filter_language OR kc.language = 'mixed')
  ),
  vec_hits AS (
    SELECT
      e.id,
      (1.0 - (e.embedding <=> query_embedding))::double precision AS vec_sim,
      row_number() OVER (ORDER BY e.embedding <=> query_embedding ASC) AS rnk
    FROM eligible e
    WHERE query_embedding IS NOT NULL
      AND e.embedding IS NOT NULL
      AND (1.0 - (e.embedding <=> query_embedding)) >= v_threshold
    ORDER BY e.embedding <=> query_embedding ASC
    LIMIT v_cand_limit
  ),
  fts_hits AS (
    SELECT
      e.id,
      ts_rank_cd(to_tsvector('simple', e.search_doc), v_or_tsq)::double precision AS fts_rank,
      row_number() OVER (
        ORDER BY ts_rank_cd(to_tsvector('simple', e.search_doc), v_or_tsq) DESC
      ) AS rnk
    FROM eligible e
    WHERE v_or_tsq IS NOT NULL
      AND to_tsvector('simple', e.search_doc) @@ v_or_tsq
    ORDER BY fts_rank DESC
    LIMIT v_cand_limit
  ),
  trgm_hits AS (
    SELECT
      e.id,
      greatest(
        similarity(coalesce(e.title, ''), v_query),
        word_similarity(v_query, coalesce(e.title, '') || ' ' || coalesce(e.content, ''))
      )::double precision AS trgm_sim,
      row_number() OVER (
        ORDER BY greatest(
          similarity(coalesce(e.title, ''), v_query),
          word_similarity(v_query, coalesce(e.title, '') || ' ' || coalesce(e.content, ''))
        ) DESC
      ) AS rnk
    FROM eligible e
    WHERE v_query <> ''
      AND greatest(
        similarity(coalesce(e.title, ''), v_query),
        word_similarity(v_query, coalesce(e.title, '') || ' ' || coalesce(e.content, ''))
      ) >= 0.15
    ORDER BY trgm_sim DESC
    LIMIT v_cand_limit
  ),
  fused AS (
    SELECT
      coalesce(v.id, f.id, t.id) AS chunk_id,
      greatest(coalesce(v.vec_sim, 0.0), coalesce(t.trgm_sim, 0.0))::double precision AS sim,
      (
        coalesce(1.0 / (60.0 + v.rnk), 0.0) +
        coalesce(1.0 / (60.0 + f.rnk), 0.0) +
        coalesce(1.0 / (60.0 + t.rnk), 0.0)
      )::double precision AS rrf_score
    FROM vec_hits v
    FULL OUTER JOIN fts_hits f ON f.id = v.id
    FULL OUTER JOIN trgm_hits t ON t.id = coalesce(v.id, f.id)
  )
  SELECT
    e.id,
    e.title,
    e.content,
    e.source_path,
    e.metadata,
    e.tags,
    fused.sim AS similarity,
    fused.rrf_score AS score
  FROM fused
  JOIN eligible e ON e.id = fused.chunk_id
  ORDER BY fused.rrf_score DESC, fused.sim DESC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.match_knowledge_hybrid(text, vector, double precision, integer, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_knowledge_hybrid(text, vector, double precision, integer, text, text)
  TO authenticated, service_role;

-- ── 3. Atomic Knowledge Chunks Replacement ──────────────────────────────────

CREATE OR REPLACE FUNCTION public.replace_knowledge_chunks_atomic(
  p_source_path text,
  p_chunks jsonb
)
RETURNS TABLE (id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF p_source_path IS NULL OR btrim(p_source_path) = '' THEN
    RAISE EXCEPTION 'p_source_path is required' USING ERRCODE = '22023';
  END IF;

  IF p_chunks IS NULL OR jsonb_typeof(p_chunks) <> 'array' OR jsonb_array_length(p_chunks) = 0 THEN
    RAISE EXCEPTION 'p_chunks must be a non-empty JSON array' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.knowledge_chunks
  WHERE source_path = p_source_path;

  RETURN QUERY
  INSERT INTO public.knowledge_chunks (
    source_path,
    source_type,
    category,
    title,
    content,
    metadata,
    embedding,
    language,
    token_count,
    chunk_index,
    content_hash,
    tags,
    visibility,
    embedding_model,
    embedding_dimensions,
    embedding_version,
    embedded_at
  )
  SELECT
    coalesce(nullif(btrim(r->>'source_path'), ''), p_source_path),
    coalesce(nullif(btrim(r->>'source_type'), ''), 'manual'),
    coalesce(nullif(btrim(r->>'category'), ''), 'manual'),
    r->>'title',
    coalesce(r->>'content', ''),
    CASE
      WHEN jsonb_typeof(r->'metadata') = 'object' THEN r->'metadata'
      ELSE '{}'::jsonb
    END,
    CASE
      WHEN nullif(btrim(r->>'embedding'), '') IS NOT NULL
      THEN (r->>'embedding')::vector(1536)
      ELSE NULL
    END,
    coalesce(nullif(btrim(r->>'language'), ''), 'th'),
    NULLIF(r->>'token_count', '')::integer,
    coalesce(NULLIF(r->>'chunk_index', '')::integer, (ord - 1)::integer),
    coalesce(nullif(btrim(r->>'content_hash'), ''), md5(coalesce(r->>'content', ''))),
    CASE
      WHEN jsonb_typeof(r->'tags') = 'array' THEN coalesce(
        (SELECT array_agg(x) FROM jsonb_array_elements_text(r->'tags') AS x),
        '{}'::text[]
      )
      ELSE '{}'::text[]
    END,
    coalesce(nullif(btrim(r->>'visibility'), ''), 'public'),
    nullif(btrim(r->>'embedding_model'), ''),
    NULLIF(r->>'embedding_dimensions', '')::integer,
    nullif(btrim(r->>'embedding_version'), ''),
    coalesce(
      NULLIF(r->>'embedded_at', '')::timestamptz,
      CASE
        WHEN nullif(btrim(r->>'embedding'), '') IS NOT NULL THEN now()
        ELSE NULL
      END
    )
  FROM jsonb_array_elements(p_chunks) WITH ORDINALITY AS t(r, ord)
  RETURNING public.knowledge_chunks.id;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_knowledge_chunks_atomic(text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_knowledge_chunks_atomic(text, jsonb)
  TO service_role;

-- ── 4. Hybrid Product Search (Trigram + FTS + Available Stock) ──────────────

CREATE OR REPLACE FUNCTION public.search_products_hybrid(
  p_query text,
  p_limit integer DEFAULT 12
)
RETURNS TABLE (
  product_id uuid,
  sku text,
  name_th text,
  name_en text,
  brand text,
  unit text,
  min_order_qty integer,
  available_stock integer,
  sim double precision
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_raw text := btrim(coalesce(p_query, ''));
  v_norm text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 12), 50));
  v_plain_tsq tsquery;
  v_or_tsq tsquery;
BEGIN
  IF v_raw = '' THEN
    RETURN;
  END IF;

  v_norm := btrim(
    regexp_replace(
      regexp_replace(v_raw, '([ก-๙])([A-Za-z0-9])|([A-Za-z0-9])([ก-๙])', '\1\3 \2\4', 'g'),
      '\s+',
      ' ',
      'g'
    )
  );

  v_plain_tsq := plainto_tsquery('simple', v_norm);
  IF v_plain_tsq IS NOT NULL AND numnode(v_plain_tsq) > 0 THEN
    v_or_tsq := replace(v_plain_tsq::text, ' & ', ' | ')::tsquery;
  END IF;

  RETURN QUERY
  WITH inv_agg AS (
    SELECT
      inv.product_id,
      GREATEST(0, COALESCE(SUM(inv.quantity), 0) - COALESCE(SUM(inv.reserved), 0))::integer AS avail
    FROM public.inventory inv
    GROUP BY inv.product_id
  ),
  scored AS (
    SELECT
      p.id AS product_id,
      p.sku,
      p.name_th,
      p.name_en,
      p.brand,
      p.unit,
      COALESCE(p.min_order_qty, 1)::integer AS min_order_qty,
      COALESCE(ia.avail, 0)::integer AS available_stock,
      (
        CASE
          WHEN lower(p.sku) = lower(v_raw) THEN 2.0
          WHEN lower(p.sku) LIKE lower(v_raw) || '%' THEN 1.2
          ELSE 0.0
        END
        + greatest(
            similarity(coalesce(p.sku, ''), v_norm),
            similarity(coalesce(p.name_th, ''), v_norm),
            similarity(coalesce(p.name_en, ''), v_norm),
            similarity(coalesce(p.brand, ''), v_norm),
            word_similarity(
              v_norm,
              coalesce(p.sku, '') || ' ' || coalesce(p.name_th, '') || ' ' || coalesce(p.name_en, '') || ' ' || coalesce(p.brand, '')
            )
          )
        + CASE
            WHEN v_or_tsq IS NOT NULL THEN
              least(
                0.5,
                ts_rank_cd(
                  to_tsvector(
                    'simple',
                    regexp_replace(
                      coalesce(p.sku, '') || ' ' || coalesce(p.name_th, '') || ' ' || coalesce(p.name_en, '') || ' ' || coalesce(p.brand, ''),
                      '([ก-๙])([A-Za-z0-9])|([A-Za-z0-9])([ก-๙])',
                      '\1\3 \2\4',
                      'g'
                    )
                  ),
                  v_or_tsq
                )
              )
            ELSE 0.0
          END
      )::double precision AS calc_sim
    FROM public.products p
    LEFT JOIN inv_agg ia ON ia.product_id = p.id
    WHERE p.status = 'active'
      AND (
        lower(p.sku) = lower(v_raw)
        OR p.sku ILIKE '%' || v_raw || '%'
        OR p.name_th ILIKE '%' || v_raw || '%'
        OR p.name_en ILIKE '%' || v_raw || '%'
        OR p.brand ILIKE '%' || v_raw || '%'
        OR (
          v_or_tsq IS NOT NULL
          AND to_tsvector(
            'simple',
            regexp_replace(
              coalesce(p.sku, '') || ' ' || coalesce(p.name_th, '') || ' ' || coalesce(p.name_en, '') || ' ' || coalesce(p.brand, ''),
              '([ก-๙])([A-Za-z0-9])|([A-Za-z0-9])([ก-๙])',
              '\1\3 \2\4',
              'g'
            )
          ) @@ v_or_tsq
        )
        OR greatest(
          similarity(coalesce(p.sku, ''), v_norm),
          similarity(coalesce(p.name_th, ''), v_norm),
          similarity(coalesce(p.name_en, ''), v_norm),
          similarity(coalesce(p.brand, ''), v_norm),
          word_similarity(
            v_norm,
            coalesce(p.sku, '') || ' ' || coalesce(p.name_th, '') || ' ' || coalesce(p.name_en, '') || ' ' || coalesce(p.brand, '')
          )
        ) >= 0.12
      )
  )
  SELECT
    s.product_id,
    s.sku,
    s.name_th,
    s.name_en,
    s.brand,
    s.unit,
    s.min_order_qty,
    s.available_stock,
    s.calc_sim AS sim
  FROM scored s
  ORDER BY s.calc_sim DESC, s.available_stock DESC, s.sku ASC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.search_products_hybrid(text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_products_hybrid(text, integer)
  TO service_role;

-- ── 5. Widen bot_conversation_memory summary cap 600 -> 1200 ────────────────

ALTER TABLE public.bot_conversation_memory
  DROP CONSTRAINT IF EXISTS bot_conversation_memory_summary_check;

ALTER TABLE public.bot_conversation_memory
  ADD CONSTRAINT bot_conversation_memory_summary_check
  CHECK (char_length(summary) >= 1 AND char_length(summary) <= 1200);

CREATE OR REPLACE FUNCTION public.upsert_bot_conversation_memory_state(
  p_conversation_id uuid,
  p_summary text,
  p_topics text[],
  p_structured_state jsonb,
  p_source_channel text,
  p_expires_at timestamptz,
  p_turn_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_customer_id uuid;
  v_channel text;
  v_existing public.bot_conversation_memory%rowtype;
  v_merged_state jsonb;
  v_locked_key text;
  v_identity_changed_at timestamptz;
BEGIN
  IF p_conversation_id IS NULL
     OR p_summary IS NULL
     OR p_summary <> btrim(p_summary)
     OR char_length(p_summary) NOT BETWEEN 1 AND 1200
     OR p_summary ~ '[[:cntrl:]]'
     OR NOT pricing_private.memory_text_is_safe(p_summary)
     OR p_topics IS NULL
     OR NOT pricing_private.memory_topics_are_safe(p_topics)
     OR p_structured_state IS NULL
     OR NOT pricing_private.memory_state_is_safe(p_structured_state)
     OR p_source_channel IS NULL
     OR p_source_channel <> btrim(p_source_channel)
     OR char_length(p_source_channel) NOT BETWEEN 1 AND 32
     OR p_turn_at IS NULL
     OR p_expires_at IS NULL
     OR p_expires_at <= p_turn_at
     OR p_expires_at <= statement_timestamp()
     OR p_expires_at > p_turn_at + interval '365 days'
     OR p_turn_at > statement_timestamp() + interval '5 minutes' THEN
    RAISE EXCEPTION 'invalid_conversation_memory_state'
      USING errcode = '22023';
  END IF;

  SELECT conversation.customer_id, conversation.channel
    INTO v_customer_id, v_channel
  FROM public.chat_conversations AS conversation
  WHERE conversation.id = p_conversation_id
  FOR UPDATE;

  IF NOT FOUND OR v_channel IS DISTINCT FROM p_source_channel THEN
    RETURN false;
  END IF;

  SELECT epoch.identity_changed_at INTO v_identity_changed_at
  FROM pricing_private.bot_conversation_identity_epochs AS epoch
  WHERE epoch.conversation_id = p_conversation_id;
  IF FOUND AND p_turn_at <= v_identity_changed_at THEN
    RETURN false;
  END IF;

  SELECT memory.* INTO v_existing
  FROM public.bot_conversation_memory AS memory
  WHERE memory.conversation_id = p_conversation_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.expires_at <= statement_timestamp() THEN
      DELETE FROM public.bot_conversation_memory
      WHERE conversation_id = p_conversation_id;
      INSERT INTO public.bot_conversation_memory (
        conversation_id, customer_id, summary, topics, structured_state,
        source_channel, expires_at, last_turn_at
      ) VALUES (
        p_conversation_id, v_customer_id, p_summary, p_topics,
        p_structured_state, p_source_channel, p_expires_at, p_turn_at
      );
      RETURN true;
    END IF;

    IF v_existing.customer_id IS DISTINCT FROM v_customer_id
       AND v_existing.last_turn_at IS NOT NULL
       AND p_turn_at <= v_existing.last_turn_at THEN
      -- A reassigned conversation must never retain the previous customer's
      -- summary, state, staff note, or locks, even when a delayed turn arrives.
      DELETE FROM public.bot_conversation_memory
      WHERE conversation_id = p_conversation_id;
      RETURN false;
    END IF;

    IF v_existing.last_turn_at IS NOT NULL
       AND p_turn_at <= v_existing.last_turn_at THEN
      RETURN false;
    END IF;

    IF v_existing.customer_id IS NOT DISTINCT FROM v_customer_id
       AND v_existing.staff_locked THEN
      RETURN false;
    END IF;

    IF v_existing.customer_id IS DISTINCT FROM v_customer_id THEN
      UPDATE public.bot_conversation_memory
      SET customer_id = v_customer_id,
          summary = p_summary,
          topics = p_topics,
          structured_state = p_structured_state,
          locked_fields = '{}',
          last_turn_at = p_turn_at,
          staff_note = NULL,
          staff_locked = false,
          source_channel = p_source_channel,
          expires_at = p_expires_at,
          updated_at = statement_timestamp()
      WHERE conversation_id = p_conversation_id;
      RETURN true;
    END IF;

    v_merged_state := p_structured_state;
    FOREACH v_locked_key IN ARRAY v_existing.locked_fields
    LOOP
      IF v_existing.structured_state ? v_locked_key THEN
        v_merged_state := jsonb_set(
          v_merged_state,
          ARRAY[v_locked_key],
          v_existing.structured_state -> v_locked_key,
          true
        );
      ELSE
        v_merged_state := v_merged_state - v_locked_key;
      END IF;
    END LOOP;

    UPDATE public.bot_conversation_memory
    SET summary = p_summary,
        topics = p_topics,
        structured_state = v_merged_state,
        source_channel = p_source_channel,
        expires_at = p_expires_at,
        last_turn_at = p_turn_at,
        updated_at = statement_timestamp()
    WHERE conversation_id = p_conversation_id;
    RETURN true;
  END IF;

  INSERT INTO public.bot_conversation_memory (
    conversation_id, customer_id, summary, topics, structured_state,
    source_channel, expires_at, last_turn_at
  ) VALUES (
    p_conversation_id, v_customer_id, p_summary, p_topics,
    p_structured_state, p_source_channel, p_expires_at, p_turn_at
  );
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_bot_conversation_memory_state(
  uuid, text, text[], jsonb, text, timestamptz, timestamptz
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_bot_conversation_memory_state(
  uuid, text, text[], jsonb, text, timestamptz, timestamptz
) TO service_role;

-- ── 6. Rate Limiting ────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.chat_rate_limits (
  bucket text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL
);

CREATE INDEX IF NOT EXISTS chat_rate_limits_window_idx
  ON public.chat_rate_limits (window_start);

ALTER TABLE public.chat_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.chat_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.chat_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.check_chat_rate_limit(
  p_bucket text,
  p_limit integer DEFAULT 20,
  p_window_seconds integer DEFAULT 60
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_now timestamptz := now();
  v_window interval := make_interval(secs => greatest(1, coalesce(p_window_seconds, 60)));
  v_limit integer := greatest(1, coalesce(p_limit, 20));
  v_count integer;
BEGIN
  IF p_bucket IS NULL OR btrim(p_bucket) = '' THEN
    RETURN false;
  END IF;

  DELETE FROM public.chat_rate_limits
  WHERE window_start < v_now - greatest(v_window * 2, interval '10 minutes');

  INSERT INTO public.chat_rate_limits (bucket, window_start, request_count)
  VALUES (left(btrim(p_bucket), 256), v_now, 1)
  ON CONFLICT (bucket) DO UPDATE
    SET window_start = CASE
          WHEN public.chat_rate_limits.window_start + v_window <= v_now THEN v_now
          ELSE public.chat_rate_limits.window_start
        END,
        request_count = CASE
          WHEN public.chat_rate_limits.window_start + v_window <= v_now THEN 1
          ELSE public.chat_rate_limits.request_count + 1
        END
  RETURNING request_count INTO v_count;

  RETURN v_count <= v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.check_chat_rate_limit(text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_chat_rate_limit(text, integer, integer)
  TO service_role;

-- ── 7. Auto-Pause on Staff Reply / Auto-Resume on Resolve ───────────────────

ALTER TABLE public.chat_conversations
  ADD COLUMN IF NOT EXISTS bot_paused_at timestamptz,
  ADD COLUMN IF NOT EXISTS bot_pause_reason text,
  ADD COLUMN IF NOT EXISTS bot_auto_resume_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chat_conversations_bot_pause_reason_check'
      AND conrelid = 'public.chat_conversations'::regclass
  ) THEN
    ALTER TABLE public.chat_conversations
      ADD CONSTRAINT chat_conversations_bot_pause_reason_check
      CHECK (bot_pause_reason IS NULL OR bot_pause_reason IN ('staff_reply', 'manual', 'escalation'));
  END IF;
END $$;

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
      WHEN NEW.sender_type = 'agent' THEN now() + interval '24 hours'
      ELSE bot_auto_resume_at
    END
  WHERE id = NEW.conversation_id;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.tg_chat_conversation_resolved_resume()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'resolved' AND OLD.status IS DISTINCT FROM 'resolved' THEN
    NEW.bot_enabled := true;
    NEW.bot_paused_at := NULL;
    NEW.bot_pause_reason := NULL;
    NEW.bot_auto_resume_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chat_conversation_resolved_resume_trigger
  ON public.chat_conversations;

CREATE TRIGGER chat_conversation_resolved_resume_trigger
  BEFORE UPDATE OF status ON public.chat_conversations
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_chat_conversation_resolved_resume();

-- ── 8. Self-Learning Feedback & AI Observability Metrics ────────────────────

CREATE TABLE IF NOT EXISTS public.chat_message_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  rating text NOT NULL CHECK (rating IN ('up', 'down')),
  reason text,
  staff_correction text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, created_by)
);

CREATE INDEX IF NOT EXISTS chat_message_feedback_conv_idx
  ON public.chat_message_feedback (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS chat_message_feedback_created_idx
  ON public.chat_message_feedback (created_at DESC);

ALTER TABLE public.chat_message_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chat_message_feedback_staff_all ON public.chat_message_feedback;
CREATE POLICY chat_message_feedback_staff_all
  ON public.chat_message_feedback
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.is_active = true
        AND p.role IN ('owner', 'admin', 'staff')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.is_active = true
        AND p.role IN ('owner', 'admin', 'staff')
    )
  );

REVOKE ALL ON TABLE public.chat_message_feedback FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.chat_message_feedback TO authenticated;
GRANT ALL ON TABLE public.chat_message_feedback TO service_role;

CREATE OR REPLACE FUNCTION public.get_ai_observability_metrics(
  p_days integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_days integer := greatest(1, least(coalesce(p_days, 30), 365));
  v_since timestamptz := now() - make_interval(days => v_days);
  v_month_start timestamptz := date_trunc('month', now());
  v_jwt_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    ''
  );
  v_runs_total integer := 0;
  v_ok_count integer := 0;
  v_error_count integer := 0;
  v_p50_ms integer := 0;
  v_p95_ms integer := 0;
  v_verifier_catches integer := 0;
  v_error_breakdown jsonb := '{}'::jsonb;
  v_model_breakdown jsonb := '{}'::jsonb;
  v_tasks_done_this_month integer := 0;
  v_tasks_pending integer := 0;
  v_bot_msgs integer := 0;
  v_outbound_msgs integer := 0;
  v_learning_pending integer := 0;
  v_learning_approved integer := 0;
  v_feedback_up integer := 0;
  v_feedback_down integer := 0;
BEGIN
  IF current_user NOT IN ('postgres', 'supabase_admin')
     AND v_jwt_role <> 'service_role'
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles p
       WHERE p.id = auth.uid()
         AND p.is_active = true
         AND p.role IN ('owner', 'admin', 'staff')
     ) THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE r.outcome NOT IN ('error', 'verifier_blocked') AND r.error_code IS NULL)::integer,
    count(*) FILTER (WHERE r.outcome IN ('error', 'verifier_blocked') OR r.error_code IS NOT NULL)::integer,
    coalesce(
      round(percentile_cont(0.5) WITHIN GROUP (ORDER BY r.total_ms) FILTER (WHERE r.total_ms IS NOT NULL AND r.total_ms >= 0))::integer,
      0
    ),
    coalesce(
      round(percentile_cont(0.95) WITHIN GROUP (ORDER BY r.total_ms) FILTER (WHERE r.total_ms IS NOT NULL AND r.total_ms >= 0))::integer,
      0
    ),
    count(*) FILTER (WHERE r.error_code = 'verifier_blocked' OR r.outcome = 'verifier_blocked')::integer
  INTO
    v_runs_total,
    v_ok_count,
    v_error_count,
    v_p50_ms,
    v_p95_ms,
    v_verifier_catches
  FROM public.chat_ai_runs r
  WHERE r.created_at >= v_since;

  SELECT coalesce(jsonb_object_agg(err_key, cnt), '{}'::jsonb)
  INTO v_error_breakdown
  FROM (
    SELECT coalesce(r.error_code, 'unknown') AS err_key, count(*)::integer AS cnt
    FROM public.chat_ai_runs r
    WHERE r.created_at >= v_since
      AND (r.outcome IN ('error', 'verifier_blocked') OR r.error_code IS NOT NULL)
    GROUP BY 1
  ) eb;

  SELECT coalesce(jsonb_object_agg(model_key, cnt), '{}'::jsonb)
  INTO v_model_breakdown
  FROM (
    SELECT coalesce(r.model, 'unknown') AS model_key, count(*)::integer AS cnt
    FROM public.chat_ai_runs r
    WHERE r.created_at >= v_since
    GROUP BY 1
  ) mb;

  SELECT
    count(*) FILTER (
      WHERE t.status IN ('approved', 'executed')
        AND coalesce(t.executed_at, t.reviewed_at, t.updated_at, t.created_at) >= v_month_start
    )::integer,
    count(*) FILTER (
      WHERE t.status = 'proposed'
        OR (t.status = 'snoozed' AND t.snooze_until <= now())
    )::integer
  INTO v_tasks_done_this_month, v_tasks_pending
  FROM public.agent_tasks t;

  SELECT
    count(*) FILTER (WHERE m.sender_type = 'bot')::integer,
    count(*)::integer
  INTO v_bot_msgs, v_outbound_msgs
  FROM public.chat_messages m
  WHERE m.created_at >= v_since
    AND m.sender_type IN ('bot', 'agent');

  SELECT
    count(*) FILTER (WHERE c.status = 'pending')::integer,
    count(*) FILTER (WHERE c.status = 'approved')::integer
  INTO v_learning_pending, v_learning_approved
  FROM public.bot_learning_candidates c;

  SELECT
    count(*) FILTER (WHERE f.rating = 'up')::integer,
    count(*) FILTER (WHERE f.rating = 'down')::integer
  INTO v_feedback_up, v_feedback_down
  FROM public.chat_message_feedback f
  WHERE f.created_at >= v_since;

  RETURN jsonb_build_object(
    'days', v_days,
    'runs_total', v_runs_total,
    'ok_count', v_ok_count,
    'error_count', v_error_count,
    'success_rate_pct', coalesce(round((v_ok_count::numeric * 100.0) / nullif(v_runs_total, 0), 1), 0),
    'p50_ms', v_p50_ms,
    'p95_ms', v_p95_ms,
    'error_breakdown', v_error_breakdown,
    'model_breakdown', v_model_breakdown,
    'tasks_done_this_month', v_tasks_done_this_month,
    'tasks_pending', v_tasks_pending,
    'ai_utilization_pct', coalesce(round((v_bot_msgs::numeric * 100.0) / nullif(v_outbound_msgs, 0), 1), 0),
    'learning_pending', v_learning_pending,
    'learning_approved', v_learning_approved,
    'feedback_up', v_feedback_up,
    'feedback_down', v_feedback_down,
    'verifier_catches', v_verifier_catches
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_ai_observability_metrics(integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ai_observability_metrics(integer)
  TO authenticated, service_role;
