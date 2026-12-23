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
  recovered_again public.film_run_intents;
  success_event uuid:=gen_random_uuid();
  cancel_event uuid:=gen_random_uuid();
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
  replay:=public.film_run_enqueue(owner_id,brand_id,production_id,request_id,due);
  IF replay.id<>first.id OR replay.scheduled_for<>due THEN RAISE EXCEPTION 'Recovery mutated immutable schedule'; END IF;
  UPDATE public.film_run_intents SET not_before=clock_timestamp()-interval '1 second' WHERE id=first.id;
  recovered_again:=public.film_run_claim(owner_id);
  BEGIN
    PERFORM public.film_run_update(owner_id,first.id,recovered_again.lease_id,'resume');
    RAISE EXCEPTION 'Resume without canonical checkpoint accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- Synthetic disposable test checkpoints only. Actual worker must independently reconcile provider/ledger.
  INSERT INTO public.production_events(id,user_id,brand_id,production_id,event_type,metadata,created_at)
  VALUES(success_event,owner_id,brand_id::text,production_id::text,'execution_checkpoint',
   '{"evidence":{"execution":{"status":"succeeded"}}}'::jsonb,clock_timestamp());
  result:=public.film_run_update(owner_id,first.id,recovered_again.lease_id,'resume',success_event);
  IF result.state<>'queued' OR result.lease_mode<>'execute' OR result.lease_id IS NOT NULL THEN RAISE EXCEPTION 'Resume must release for a fresh lease'; END IF;
  claimed:=public.film_run_claim(owner_id);
  IF claimed.lease_mode<>'execute' OR claimed.lease_id=recovered_again.lease_id THEN RAISE EXCEPTION 'Fresh execute lease not established'; END IF;
  result:=public.film_run_cancel(owner_id,brand_id,production_id,first.id);
  IF result.state<>'reconciliation_required' OR result.cancel_requested_at IS NULL OR result.lease_id IS NOT NULL THEN
    RAISE EXCEPTION 'Active cancel must retain reconciliation fence'; END IF;
  BEGIN
    PERFORM public.film_run_enqueue(owner_id,brand_id,production_id,gen_random_uuid(),clock_timestamp());
    RAISE EXCEPTION 'Cancellation fence permits duplicate active production';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  UPDATE public.brands SET settings=jsonb_set(settings,'{production_generation_enabled}','false'::jsonb) WHERE id=brand_id;
  recovered_again:=public.film_run_claim(owner_id);
  IF recovered_again.id<>first.id OR recovered_again.lease_mode<>'reconcile_only' OR recovered_again.cancel_requested_at IS NULL THEN
    RAISE EXCEPTION 'Read-only cancel recovery must work even when generation off'; END IF;
  BEGIN
    PERFORM public.film_run_update(owner_id,first.id,recovered_again.lease_id,'resume',success_event);
    RAISE EXCEPTION 'Cancelled run was granted new execution';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  INSERT INTO public.production_events(id,user_id,brand_id,production_id,event_type,metadata,created_at)
  VALUES(cancel_event,owner_id,brand_id::text,production_id::text,'execution_checkpoint',
   '{"evidence":{"execution":{"status":"cancelled"}}}'::jsonb,clock_timestamp());
  result:=public.film_run_update(owner_id,first.id,recovered_again.lease_id,'cancelled',cancel_event);
  IF result.state<>'cancelled' OR result.lease_id IS NOT NULL THEN RAISE EXCEPTION 'Canonical cancellation not committed'; END IF;
END $$;
ROLLBACK;
