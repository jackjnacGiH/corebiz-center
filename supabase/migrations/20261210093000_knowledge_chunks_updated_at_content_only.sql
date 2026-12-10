-- Keep knowledge_chunks.updated_at stable across embedding-only re-indexing
-- so owner-approved critical_company_master source bindings do not break
-- when chunk content and metadata have not changed.
DROP TRIGGER IF EXISTS set_updated_at_knowledge_chunks ON public.knowledge_chunks;

CREATE TRIGGER set_updated_at_knowledge_chunks
BEFORE UPDATE OF source_path, chunk_index, title, content, content_hash, tags, visibility, language
ON public.knowledge_chunks
FOR EACH ROW
WHEN (
  OLD.source_path IS DISTINCT FROM NEW.source_path
  OR OLD.chunk_index IS DISTINCT FROM NEW.chunk_index
  OR OLD.title IS DISTINCT FROM NEW.title
  OR OLD.content IS DISTINCT FROM NEW.content
  OR OLD.content_hash IS DISTINCT FROM NEW.content_hash
  OR OLD.tags IS DISTINCT FROM NEW.tags
  OR OLD.visibility IS DISTINCT FROM NEW.visibility
  OR OLD.language IS DISTINCT FROM NEW.language
)
EXECUTE FUNCTION public.set_updated_at();
