-- STAGED ONLY. Do NOT apply until the canonical CPU production host has been live-verified.
-- A lease for existing productions, not another creative or provider pipeline.
BEGIN;
CREATE TABLE IF NOT EXISTS public.film_run_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  brand_id uuid NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  production_id uuid NOT NULL REFERENCES public.productions(id) ON DELETE CASCADE,
  scheduled_for timestamptz NOT NULL,
  not_before timestamptz NOT NULL,
  cancel_requested_at timestamptz,
  state text NOT NULL DEFAULT 'queued' CHECK(state IN('queued','leased','reconciliation_required','awaiting_review','failed','cancelled')),
  lease_mode text NOT NULL DEFAULT 'execute' CHECK(lease_mode IN('execute','reconcile_only')),
  lease_id uuid,
  lease_until timestamptz,
  lease_claimed_at timestamptz,
  checkpoint_event_id uuid REFERENCES public.production_events(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((state='leased' AND lease_id IS NOT NULL AND lease_until IS NOT NULL AND lease_claimed_at IS NOT NULL) OR (state<>'leased' AND lease_id IS NULL AND lease_until IS NULL AND lease_claimed_at IS NULL)),
  UNIQUE(owner_id,request_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS film_one_active_production
 ON public.film_run_intents(production_id)
 WHERE state IN('queued','leased','reconciliation_required','awaiting_review');
CREATE UNIQUE INDEX IF NOT EXISTS film_one_active_owner_lease ON public.film_run_intents(owner_id) WHERE state='leased';
CREATE INDEX IF NOT EXISTS film_due_owner_idx ON public.film_run_intents(owner_id,state,not_before);
ALTER TABLE public.film_run_intents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.film_run_intents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.film_run_intents TO service_role;

-- Read-only recovery remains possible for the same active owner even when spend is off.
CREATE OR REPLACE FUNCTION public.film_run_owner_scope(p_owner uuid,p_brand uuid,p_production uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.productions p JOIN public.brands b ON b.id=p.brand_id
 JOIN public.profiles u ON u.id=b.owner_id
 WHERE p.id=p_production AND b.id=p_brand AND b.owner_id=p_owner AND u.access_status='active');
$$;
REVOKE ALL ON FUNCTION public.film_run_owner_scope(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.film_run_owner_scope(uuid,uuid,uuid) TO service_role;

-- Current persisted controls are authoritative. to_jsonb handles an older schema
-- missing the settings column fail-closed; no browser/localStorage default.
CREATE OR REPLACE FUNCTION public.film_run_owner_allowed(p_owner uuid,p_brand uuid,p_production uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT EXISTS (
   SELECT 1 FROM public.productions p JOIN public.brands b ON b.id=p.brand_id
      JOIN public.profiles u ON u.id=b.owner_id
   WHERE p.id=p_production AND b.id=p_brand AND b.owner_id=p_owner
     AND u.access_status='active' AND b.automation_mode='autonomous'
     AND (to_jsonb(b)->'settings'->'production_generation_enabled')='true'::jsonb
     AND jsonb_typeof(p.reasoning->'productionSpec')='object'
     AND p.reasoning->'productionSpec'->'project'->>'id'=p.id::text
     AND p.reasoning->'productionSpec'->'project'->>'brandId'=b.id::text
     AND lower(coalesce(p.status,'')) NOT IN('published','cancelled','canceled','approved','ready for review','ready_to_publish')
 );
$$;
REVOKE ALL ON FUNCTION public.film_run_owner_allowed(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.film_run_owner_allowed(uuid,uuid,uuid) TO service_role;

-- Enqueue and compare previous intent in one database transaction. The unique
-- owner/request key and partial active-production index fence simultaneous clients.
CREATE OR REPLACE FUNCTION public.film_run_enqueue(p_owner uuid,p_brand uuid,p_production uuid,p_request uuid,p_not_before timestamptz)
RETURNS public.film_run_intents LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE result public.film_run_intents;
BEGIN
 IF NOT public.film_run_owner_scope(p_owner,p_brand,p_production) THEN RAISE EXCEPTION 'Film run not authorized' USING ERRCODE='42501'; END IF;
 SELECT * INTO result FROM public.film_run_intents WHERE owner_id=p_owner AND request_id=p_request;
 IF result.id IS NULL THEN
   IF NOT public.film_run_owner_allowed(p_owner,p_brand,p_production) THEN RAISE EXCEPTION 'Film generation not authorized' USING ERRCODE='42501'; END IF;
   INSERT INTO public.film_run_intents(owner_id,brand_id,production_id,request_id,scheduled_for,not_before)
   VALUES(p_owner,p_brand,p_production,p_request,p_not_before,p_not_before)
   ON CONFLICT(owner_id,request_id) DO NOTHING;
   SELECT * INTO result FROM public.film_run_intents WHERE owner_id=p_owner AND request_id=p_request;
 END IF;
 IF result.id IS NULL OR result.brand_id<>p_brand OR result.production_id<>p_production OR result.scheduled_for<>p_not_before THEN
   RAISE EXCEPTION 'Film run request ID conflict' USING ERRCODE='23505';
 END IF;
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.film_run_enqueue(uuid,uuid,uuid,uuid,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.film_run_enqueue(uuid,uuid,uuid,uuid,timestamptz) TO service_role;

-- Claim exactly one due production. Expired leases retain the checkpoint and can
-- only recover existing work; never automatically retry an uncertain provider submission.
CREATE OR REPLACE FUNCTION public.film_run_claim(p_owner uuid)
RETURNS public.film_run_intents LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE picked public.film_run_intents;
BEGIN
 -- Serialize the owner claim transaction so two hosts never claim simultaneous films.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
 UPDATE public.film_run_intents SET state='reconciliation_required',lease_mode='reconcile_only',
   lease_id=NULL,lease_until=NULL,lease_claimed_at=NULL,updated_at=clock_timestamp()
 WHERE owner_id=p_owner AND state='leased' AND lease_until<=clock_timestamp();
 IF EXISTS(SELECT 1 FROM public.film_run_intents WHERE owner_id=p_owner AND state='leased') THEN RETURN NULL; END IF;
 SELECT * INTO picked FROM public.film_run_intents i
 WHERE i.owner_id=p_owner AND i.state IN('queued','reconciliation_required')
   AND i.not_before<=clock_timestamp()
   AND ((i.state='queued' AND public.film_run_owner_allowed(i.owner_id,i.brand_id,i.production_id)) OR
        (i.state='reconciliation_required' AND public.film_run_owner_scope(i.owner_id,i.brand_id,i.production_id)))
 ORDER BY CASE WHEN i.state='reconciliation_required' THEN 0 ELSE 1 END,i.not_before,i.created_at
 LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF picked.id IS NULL THEN RETURN NULL; END IF;
 UPDATE public.film_run_intents SET state='leased',
   lease_mode=CASE WHEN picked.state='reconciliation_required' THEN 'reconcile_only' ELSE picked.lease_mode END,
   lease_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '3 minutes',lease_claimed_at=clock_timestamp(),updated_at=clock_timestamp()
 WHERE id=picked.id RETURNING * INTO picked;
 RETURN picked;
END;
$$;
REVOKE ALL ON FUNCTION public.film_run_claim(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.film_run_claim(uuid) TO service_role;

-- Cancel before a lease is safe. Cancelling an active/uncertain run retains the
-- active-production fence until the canonical host actually reconciles provider state.
CREATE OR REPLACE FUNCTION public.film_run_cancel(p_owner uuid,p_brand uuid,p_production uuid,p_id uuid)
RETURNS public.film_run_intents LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE current_row public.film_run_intents; result public.film_run_intents;
BEGIN
 IF NOT public.film_run_owner_scope(p_owner,p_brand,p_production) THEN RAISE EXCEPTION 'Film run not authorized' USING ERRCODE='42501'; END IF;
 SELECT * INTO current_row FROM public.film_run_intents WHERE id=p_id AND owner_id=p_owner AND brand_id=p_brand AND production_id=p_production FOR UPDATE;
 IF current_row.id IS NULL OR current_row.state NOT IN('queued','leased','reconciliation_required','cancelled') THEN
   RAISE EXCEPTION 'Run cannot be cancelled' USING ERRCODE='40001'; END IF;
 IF current_row.state='cancelled' THEN RETURN current_row; END IF;
 UPDATE public.film_run_intents SET
   state=CASE WHEN current_row.state='queued' THEN 'cancelled' ELSE 'reconciliation_required' END,
   cancel_requested_at=coalesce(cancel_requested_at,clock_timestamp()),
   lease_mode='reconcile_only',lease_id=NULL,lease_until=NULL,lease_claimed_at=NULL,
   not_before=CASE WHEN current_row.state='queued' THEN not_before ELSE clock_timestamp() END,
   updated_at=clock_timestamp()
 WHERE id=p_id RETURNING * INTO result;
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.film_run_cancel(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.film_run_cancel(uuid,uuid,uuid,uuid) TO service_role;

-- Renew or release only the current unexpired lease. A checkpoint must be an
-- actual existing canonical production event scoped to the same user/brand/project.
CREATE OR REPLACE FUNCTION public.film_run_update(p_owner uuid,p_id uuid,p_lease uuid,p_action text,p_checkpoint uuid DEFAULT NULL)
RETURNS public.film_run_intents LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE current_row public.film_run_intents; result public.film_run_intents; checkpoint public.production_events; prior_at timestamptz; checkpoint_status text;
BEGIN
 SELECT * INTO current_row FROM public.film_run_intents WHERE id=p_id AND owner_id=p_owner
   AND state='leased' AND lease_id=p_lease AND lease_until>clock_timestamp() FOR UPDATE;
 IF current_row.id IS NULL THEN RAISE EXCEPTION 'Lease absent or expired' USING ERRCODE='40001'; END IF;
 IF NOT public.film_run_owner_scope(p_owner,current_row.brand_id,current_row.production_id) THEN
   RAISE EXCEPTION 'Film scope revoked' USING ERRCODE='42501'; END IF;
 IF p_action NOT IN('renew','reconcile','review','fail','resume','cancelled') THEN RAISE EXCEPTION 'Invalid lease action' USING ERRCODE='22023'; END IF;
 IF p_checkpoint IS NOT NULL THEN
   SELECT * INTO checkpoint FROM public.production_events e WHERE e.id=p_checkpoint AND e.user_id=p_owner
     AND e.brand_id=current_row.brand_id::text AND e.production_id=current_row.production_id::text AND e.event_type='execution_checkpoint';
   IF checkpoint.id IS NULL THEN RAISE EXCEPTION 'Canonical checkpoint not found' USING ERRCODE='42501'; END IF;
   SELECT created_at INTO prior_at FROM public.production_events WHERE id=current_row.checkpoint_event_id;
   IF prior_at IS NOT NULL AND checkpoint.created_at<prior_at THEN
     RAISE EXCEPTION 'Canonical checkpoint cannot move backward' USING ERRCODE='40001'; END IF;
   checkpoint_status=checkpoint.metadata->'evidence'->'execution'->>'status';
 END IF;
 IF p_action='renew' THEN
   IF current_row.lease_mode='execute' AND NOT public.film_run_owner_allowed(p_owner,current_row.brand_id,current_row.production_id) THEN
     RAISE EXCEPTION 'Film generation disabled or scope revoked' USING ERRCODE='42501';
   END IF;
   UPDATE public.film_run_intents SET lease_until=clock_timestamp()+interval '3 minutes',
     checkpoint_event_id=coalesce(p_checkpoint,checkpoint_event_id),updated_at=clock_timestamp()
   WHERE id=p_id RETURNING * INTO result;
 ELSE
   -- Only the trusted canonical host may attest reconciliation. The event is a
   -- required checkpoint pointer, not standalone evidence of billing or provider completion.
   IF p_action='resume' AND (current_row.lease_mode<>'reconcile_only' OR current_row.cancel_requested_at IS NOT NULL
      OR checkpoint_status IS DISTINCT FROM 'succeeded' OR checkpoint.created_at<current_row.lease_claimed_at OR NOT public.film_run_owner_allowed(p_owner,current_row.brand_id,current_row.production_id)) THEN
     RAISE EXCEPTION 'Canonical resume evidence not sufficient' USING ERRCODE='22023'; END IF;
   IF p_action='cancelled' AND (current_row.cancel_requested_at IS NULL OR checkpoint_status IS DISTINCT FROM 'cancelled' OR checkpoint.created_at<current_row.lease_claimed_at) THEN
     RAISE EXCEPTION 'Canonical cancellation evidence not sufficient' USING ERRCODE='22023'; END IF;
   IF p_action='fail' AND (current_row.cancel_requested_at IS NOT NULL OR checkpoint_status IS NULL OR checkpoint_status NOT IN('failed','exhausted') OR checkpoint.created_at<current_row.lease_claimed_at) THEN
     RAISE EXCEPTION 'Canonical terminal evidence not sufficient' USING ERRCODE='22023'; END IF;
   IF p_action='review' AND (current_row.cancel_requested_at IS NOT NULL OR checkpoint.id IS NULL OR checkpoint.created_at<current_row.lease_claimed_at) THEN
     RAISE EXCEPTION 'Cancellation reconciliation required' USING ERRCODE='22023'; END IF;
   -- A worker cannot declare a final movie or publish. Awaiting review requires an actual
   -- canonical production row in review state; otherwise remain reconciliation-required.
   IF p_action='review' AND NOT EXISTS(
     SELECT 1 FROM public.productions p
       WHERE p.id=current_row.production_id AND p.brand_id=current_row.brand_id
       AND p.updated_at>=current_row.created_at
       AND lower(coalesce(p.status,'')) IN('ready for review','ready_for_review','pending review','pending_review')
       AND EXISTS(SELECT 1 FROM public.production_assets a WHERE a.production_id=p.id::text
          AND a.brand_id=p.brand_id::text AND a.asset_type='video'
          AND a.storage_bucket='Spark' AND a.storage_path='brands/'||p.brand_id::text||'/'||p.id::text||'/video/master.mp4'
          AND a.created_at>=current_row.created_at AND a.status='completed')
   ) THEN RAISE EXCEPTION 'Canonical review master not available' USING ERRCODE='22023'; END IF;
   UPDATE public.film_run_intents SET state=CASE p_action WHEN 'review' THEN 'awaiting_review'
     WHEN 'fail' THEN 'failed' WHEN 'cancelled' THEN 'cancelled' WHEN 'resume' THEN 'queued' ELSE 'reconciliation_required' END,
     lease_mode=CASE WHEN p_action='resume' THEN 'execute' ELSE 'reconcile_only' END,lease_id=NULL,lease_until=NULL,lease_claimed_at=NULL,
     checkpoint_event_id=coalesce(p_checkpoint,checkpoint_event_id),
     not_before=CASE WHEN p_action='reconcile' THEN clock_timestamp()+interval '30 seconds' WHEN p_action='resume' THEN clock_timestamp() ELSE not_before END,
     updated_at=clock_timestamp()
   WHERE id=p_id RETURNING * INTO result;
 END IF;
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.film_run_update(uuid,uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.film_run_update(uuid,uuid,uuid,text,uuid) TO service_role;
COMMIT;
