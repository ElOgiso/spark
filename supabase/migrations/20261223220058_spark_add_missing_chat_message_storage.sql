-- Add only the missing canonical message store; never overwrite existing data.
-- Existing conversation sessions and brands are the authoritative owner boundaries.
CREATE TABLE public.executive_conversation_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES public.conversation_sessions(id) ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('user','director')),
  text TEXT NOT NULL CHECK (length(trim(text)) BETWEEN 1 AND 50000),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata)='object'),
  provider TEXT,
  model TEXT,
  token_count INTEGER CHECK (token_count IS NULL OR token_count >= 0),
  api_version TEXT,
  role TEXT,
  department TEXT,
  importance TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_executive_conversation_messages_owner_session ON public.executive_conversation_messages(brand_id,session_id,created_at,id);
ALTER TABLE public.executive_conversation_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.executive_conversation_messages FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,DELETE ON public.executive_conversation_messages TO authenticated;
GRANT ALL ON public.executive_conversation_messages TO service_role;

CREATE POLICY spark_messages_owner_select ON public.executive_conversation_messages FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.brands b WHERE b.id=executive_conversation_messages.brand_id AND b.owner_id=(SELECT auth.uid()))
  AND EXISTS (SELECT 1 FROM public.conversation_sessions s WHERE s.id=executive_conversation_messages.session_id AND s.brand_id=executive_conversation_messages.brand_id::text AND s.user_id=(SELECT auth.uid()) AND NOT COALESCE(s.is_archived,false))
);
CREATE POLICY spark_messages_owner_insert ON public.executive_conversation_messages FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (SELECT 1 FROM public.brands b WHERE b.id=executive_conversation_messages.brand_id AND b.owner_id=(SELECT auth.uid()))
  AND EXISTS (SELECT 1 FROM public.conversation_sessions s WHERE s.id=executive_conversation_messages.session_id AND s.brand_id=executive_conversation_messages.brand_id::text AND s.user_id=(SELECT auth.uid()) AND NOT COALESCE(s.is_archived,false))
);
CREATE POLICY spark_messages_owner_delete ON public.executive_conversation_messages FOR DELETE TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.brands b WHERE b.id=executive_conversation_messages.brand_id AND b.owner_id=(SELECT auth.uid()))
  AND EXISTS (SELECT 1 FROM public.conversation_sessions s WHERE s.id=executive_conversation_messages.session_id AND s.brand_id=executive_conversation_messages.brand_id::text AND s.user_id=(SELECT auth.uid()))
);
-- Staged only. Canonical existing conversation tables; no alternate message store.
-- Keep existing RLS and grants intact. Abort migration if this deployment has no message RLS.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='executive_conversation_messages' AND c.relrowsecurity)
    THEN RAISE EXCEPTION 'Canonical executive conversation table/RLS not available'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.spark_list_finalized_messages(p_owner uuid,p_brand uuid,p_session text)
RETURNS TABLE(id text, brand_id text, session_id text, sender text, text text, metadata jsonb, created_at timestamptz)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
  IF auth.uid() IS DISTINCT FROM p_owner OR p_owner IS NULL OR p_brand IS NULL OR p_session IS NULL OR p_session='default-session'
     OR NOT EXISTS (SELECT 1 FROM public.brands b WHERE b.id::text=p_brand::text AND b.owner_id=p_owner)
     OR NOT EXISTS (SELECT 1 FROM public.conversation_sessions s WHERE s.id=p_session AND s.brand_id=p_brand::text AND s.user_id=p_owner AND NOT COALESCE(s.is_archived,false))
  THEN RAISE EXCEPTION 'Conversation scope denied' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT m.id::text,m.brand_id::text,m.session_id::text,m.sender::text,m.text::text,
    jsonb_build_object('chat_schema_version',1,'artifact_refs',COALESCE(m.metadata::jsonb->'artifact_refs','[]'::jsonb)),m.created_at::timestamptz
    FROM public.executive_conversation_messages m
    WHERE m.brand_id::text=p_brand::text AND m.session_id::text=p_session
      AND m.metadata::jsonb->'chat_schema_version'='1'::jsonb
      AND m.sender::text IN ('user','director') AND length(trim(m.text))>0
    ORDER BY m.created_at,m.id;
END $$;

CREATE OR REPLACE FUNCTION public.spark_append_finalized_message(p_owner uuid,p_brand uuid,p_session text,p_id uuid,p_sender text,p_text text,p_artifacts jsonb)
RETURNS TABLE(id text, brand_id text, session_id text, sender text, text text, metadata jsonb, created_at timestamptz)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE ref jsonb; meta jsonb; typed public.executive_conversation_messages%ROWTYPE;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_owner OR p_owner IS NULL OR p_brand IS NULL OR p_session IS NULL OR p_session='default-session'
    OR NOT EXISTS (SELECT 1 FROM public.brands b WHERE b.id::text=p_brand::text AND b.owner_id=p_owner)
  THEN RAISE EXCEPTION 'Conversation scope denied' USING ERRCODE='42501'; END IF;
  -- Lock the existing canonical session against concurrent delete/archive while appending.
  PERFORM 1 FROM public.conversation_sessions s WHERE s.id=p_session AND s.brand_id=p_brand::text AND s.user_id=p_owner AND NOT COALESCE(s.is_archived,false) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation session denied' USING ERRCODE='42501'; END IF;
  IF p_id IS NULL OR p_sender NOT IN ('user','director') OR p_sender IS NULL OR p_text IS NULL OR length(trim(p_text))=0 OR length(p_text)>50000
    OR p_text ~* '(Bearer[[:space:]]+[A-Za-z0-9._~+/-]{8,}|(sk-|AIza|sb_secret_|gh[pousr]_|github_pat_)[A-Za-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|[?&](token|access_token|signature|sig|x-amz-signature|x-amz-credential|x-goog-signature|x-goog-credential|googleaccessid|api_key|key)=|(api[_ -]?key|access[_ -]?token|refresh[_ -]?token|password|secret)[[:space:]]*[:=][[:space:]]*[^[:space:]]{8,})'
  THEN RAISE EXCEPTION 'Invalid finalized message' USING ERRCODE='22023'; END IF;
  IF p_artifacts IS NULL OR jsonb_typeof(p_artifacts)<>'array' THEN RAISE EXCEPTION 'Invalid artifact references' USING ERRCODE='22023'; END IF;
  IF jsonb_array_length(p_artifacts)>20 OR (SELECT count(DISTINCT v) FROM jsonb_array_elements(p_artifacts) v)<>jsonb_array_length(p_artifacts)
  THEN RAISE EXCEPTION 'Invalid artifact references' USING ERRCODE='22023'; END IF;
  FOR ref IN SELECT * FROM jsonb_array_elements(p_artifacts) LOOP
    IF jsonb_typeof(ref)<>'object' OR ref->>'productionId' IS NULL OR ref->>'kind' IS NULL
       OR ref->>'productionId' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR NOT EXISTS (SELECT 1 FROM public.productions p WHERE p.id::text=ref->>'productionId' AND p.brand_id::text=p_brand::text)
    THEN RAISE EXCEPTION 'Artifact outside workspace' USING ERRCODE='42501'; END IF;
    IF ref->>'kind'='production' THEN
      IF ref - ARRAY['kind','productionId'] <> '{}'::jsonb THEN RAISE EXCEPTION 'Unexpected artifact fields' USING ERRCODE='22023'; END IF;
    ELSIF ref->>'kind'='production_asset' THEN
      IF ref - ARRAY['kind','productionId','assetId'] <> '{}'::jsonb OR ref->>'assetId' IS NULL
         OR ref->>'assetId' !~ '^[A-Za-z0-9_-]{1,160}$'
         OR NOT EXISTS (SELECT 1 FROM public.production_assets a WHERE a.id::text=ref->>'assetId' AND a.production_id::text=ref->>'productionId' AND a.brand_id::text=p_brand::text AND a.storage_path IS NOT NULL)
      THEN RAISE EXCEPTION 'Artifact unavailable or outside workspace' USING ERRCODE='42501'; END IF;
    ELSE RAISE EXCEPTION 'Unsupported artifact reference' USING ERRCODE='22023'; END IF;
  END LOOP;
  meta:=jsonb_build_object('chat_schema_version',1,'artifact_refs',p_artifacts);
  -- Populate against the existing row types to preserve uuid/text or domain columns.
  typed:=jsonb_populate_record(NULL::public.executive_conversation_messages,jsonb_build_object(
      'id',p_id,'brand_id',p_brand,'session_id',p_session,'sender',p_sender,'text',p_text,'metadata',meta));
  INSERT INTO public.executive_conversation_messages AS target(id,brand_id,session_id,sender,text,metadata)
  VALUES(typed.id,typed.brand_id,typed.session_id,typed.sender,typed.text,typed.metadata)
  ON CONFLICT DO NOTHING;
  -- Never overwrite immutable content or scope. A repeated identical request returns the same DB row.
  RETURN QUERY SELECT m.id::text,m.brand_id::text,m.session_id::text,m.sender::text,m.text::text,meta,m.created_at::timestamptz
    FROM public.executive_conversation_messages m
    WHERE m.id::text=p_id::text AND m.brand_id::text=p_brand::text AND m.session_id::text=p_session
      AND m.sender::text=p_sender AND m.text::text=p_text AND m.metadata::jsonb=meta;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message ID conflicts with existing content or scope' USING ERRCODE='23505'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.spark_list_finalized_messages(uuid,uuid,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.spark_append_finalized_message(uuid,uuid,text,uuid,text,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.spark_list_finalized_messages(uuid,uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.spark_append_finalized_message(uuid,uuid,text,uuid,text,text,jsonb) TO authenticated;
