-- Opt-in owner-only internal GPU provider candidate queue; does not replace the production executor.
CREATE TABLE IF NOT EXISTS public.gpu_render_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  brand_id uuid NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  production_id uuid NOT NULL REFERENCES public.productions(id) ON DELETE CASCADE,
  prompt text NOT NULL CHECK (length(prompt) BETWEEN 1 AND 8000),
  negative_prompt text NOT NULL DEFAULT '' CHECK (length(negative_prompt) <= 8000),
  seconds integer NOT NULL CHECK (seconds=5),
  seed bigint NOT NULL CHECK (seed BETWEEN 0 AND 4294967295),
  reference_storage_path text NOT NULL,
  result_storage_path text,
  sha256 text,
  cu_observation jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','starting','running','verifying','review','failed','cancelled')),
  progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  message text NOT NULL DEFAULT 'Waiting for authorized GPU supervisor',
  pairing_hash text UNIQUE,
  pairing_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,request_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS gpu_render_jobs_owner_active_idx
 ON public.gpu_render_jobs(owner_id) WHERE status IN ('queued','starting','running','verifying');
CREATE INDEX IF NOT EXISTS gpu_render_jobs_production_idx
 ON public.gpu_render_jobs(brand_id,production_id,created_at DESC);
ALTER TABLE public.gpu_render_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gpu_render_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.gpu_render_jobs TO service_role;
