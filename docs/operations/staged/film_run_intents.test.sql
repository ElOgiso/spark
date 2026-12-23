-- Integration fixture test: ONLY disposable staging database, after staged DDL.
-- Supply isolated owner/brand/project UUIDs with an existing valid saved ProductionSpec,
-- active profile, automation_mode='autonomous' and settings.production_generation_enabled=true.
-- No active film runs may exist for this disposable owner. Run as service_role/admin:
-- psql -v owner=... -v brand=... -v production=... -f film_run_intents.test.sql
BEGIN;
SELECT set_config('spark_test.owner', :'owner', true);
SELECT set_config('spark_test.brand', :'brand', true);
SELECT set_config('spark_test.production', :'production', true);
DO $$
DECLARE
  owner_id uuid:=current_setting('spark_test.owner')::uuid;
  brand_id uuid:=current_setting('spark_test.brand')::uuid;
  production_id uuid:=current_setting('spark_test.production')::uuid;
  request_id uuid:=gen_random_uuid();
  due timestamptz:=clock_timestamp()+interval '5 minutes';
  first public.film_run_intents;
  replay public.film_run_intents;
  claimed public.film_run_intents;
  recovered public.film_run_intents;
  result public.film_run_intents;
BEGIN
  IF NOT public.film_run_owner_allowed(owner_id,brand_id,production_id) THEN
    RAISE EXCEPTION 'Invalid fixture: owner/saved spec/autonomy flags required';
  END IF;
  first:=public.film_run_enqueue(owner_id,brand_id,production_id,request_id,due);
  replay:=public.film_run_enqueue(owner_id,brand_id,production_id,request_id,due);
  IF first.id<>replay.id THEN RAISE EXCEPTION 'Idempotency failed'; END IF;
  BEGIN
    PERFORM public.film_run_enqueue(owner_id,brand_id,production_id,request_id,due+interval '1 minute');
    RAISE EXCEPTION 'Changed schedule reused request ID';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM public.film_run_enqueue(owner_id,brand_id,production_id,gen_random_uuid(),due);
    RAISE EXCEPTION 'Duplicate active production accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  claimed:=public.film_run_claim(owner_id);
  IF claimed.id IS NOT NULL THEN RAISE EXCEPTION 'Future run claimed early'; END IF;
  UPDATE public.film_run_intents SET not_before=clock_timestamp()-interval '1 second' WHERE id=first.id;
  claimed:=public.film_run_claim(owner_id);
  IF claimed.id<>first.id OR claimed.lease_mode<>'execute' THEN RAISE EXCEPTION 'Claim failed'; END IF;
  result:=public.film_run_claim(owner_id);
  IF result.id IS NOT NULL THEN RAISE EXCEPTION 'Second live lease returned'; END IF;
  BEGIN
    PERFORM public.film_run_update(owner_id,first.id,gen_random_uuid(),'renew');
    RAISE EXCEPTION 'Invalid lease accepted';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  result:=public.film_run_update(owner_id,first.id,claimed.lease_id,'renew');
  IF result.lease_until<claimed.lease_until THEN RAISE EXCEPTION 'Renewal failed'; END IF;
  UPDATE public.film_run_intents SET lease_until=clock_timestamp()-interval '1 second' WHERE id=first.id;
  recovered:=public.film_run_claim(owner_id);
  IF recovered.id<>first.id OR recovered.lease_mode<>'reconcile_only' OR recovered.lease_id=claimed.lease_id
  THEN RAISE EXCEPTION 'Expired lease must recover without new submission'; END IF;
  BEGIN
    PERFORM public.film_run_update(owner_id,first.id,claimed.lease_id,'renew');
    RAISE EXCEPTION 'Stale lease accepted';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  result:=public.film_run_update(owner_id,first.id,recovered.lease_id,'reconcile');
  IF result.state<>'reconciliation_required' OR result.lease_id IS NOT NULL OR result.lease_mode<>'reconcile_only'
  THEN RAISE EXCEPTION 'Recovery release failed'; END IF;
END $$;
ROLLBACK;
