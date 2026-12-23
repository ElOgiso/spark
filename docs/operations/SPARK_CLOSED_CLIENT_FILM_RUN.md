# Staged closed-client production run control plane

## Scope and actual state

Source audit: remote commit [5c7177ae](https://github.com/ElOgiso/spark/commit/5c7177ae04d97b6ac8f6341a4a7e8958c43c327c), Spark [Build workflow](https://app.notion.com/p/3f3c371711ff81da808eff512cabb3ca) and [Product boundary](https://app.notion.com/p/38cc371711ff81d68235ece24d794ea6). One canonical production pipeline, not a parallel director/executor, publishing service or agent dashboard. Local workspace contains prior changes to the GPU adapter and browser lifecycle; remote commit was verified through GitHub, not checked out anew.

The existing `autonomousEngine` is a 45-second browser timer. It creates draft/production/review state and calls the existing production service; closing the browser stops that work. `GenerationExecutionEngine`, `productionExecutor`, `runProductionLifecycle` and the existing append-only `production_events` checkpoint journal are canonical authorities. The experimental GPU queue is one shot, not the entire film. Existing GPU reconciliation on app reopen is status-only; it doesn't automatically perform all subsequent shot, QC, sound or master stages. The existing lifecycle's fallback mastering adapter is mocked, and the browser-oriented generation guard assumes enabled when localStorage is absent. Therefore simply launching the browser lifecycle on a server would be unsafe and could misreport readiness or invoke paid services. No autonomous server film worker is currently certified.

## What this narrow patch implements

A disabled-by-default, staged **run-lease control plane** for an already planned canonical production. It never creates a production, calls a video service, generates an asset, assembles a master, posts content, or claims that an included-CU video provider handles the rest of filmmaking. No user chat changes. Existing API runtime path `POST /api/runtime/execute` recognizes these exact actions or otherwise retains its existing behavior.

- Staged SQL under `docs/operations/staged/film_run_intents.sql` (not in automatic migrations). Service-role-only RLS and grants; existing production/profile/brand FKs. Ownership, active profile, autonomy mode, explicit persisted generation ON and existing spec identity are checked inside the enqueue/claim/renew database transaction. Missing settings, disabled generation, or invalid scope fail closed.
- Idempotency by owner/request UUID, immutable production and scheduled-start intent, one active run per production. Database uniqueness also fences concurrent clients. Exactly one owner lease is active at a time via advisory transaction lock + unique partial index; claim uses row lock / SKIP LOCKED.
- One 3-minute renewable lease. Expiry fences the old token and makes recovery **reconcile-only**, never a new submit. Release unresolved work with short delay; worker must use canonical execution checkpoints/provider job IDs, not blindly retry. A lease or an appended event alone is never proof of provider completion. Renew at execution boundaries and before any new action; if disabled/revoked/expired, stop.
- A checkpoint pointer may reference only an existing same-owner/brand/production canonical `execution_checkpoint` event. It doesn't create a checkpoint journal or attest to a provider job. The host still verifies the exact submission's current provider state and canonical ledger.
- Awaiting review can only be recorded after the existing production has a fresh review-state row and fresh, existing private canonical `video/master.mp4` asset metadata. This is not a claim of publication, actual media verification by this control plane, or creative approval. The real canonical worker must verify the file and creative QC separately.
- Owner status returns run state, schedule and checkpoint ID, **not** the worker token or lease. Cancel revokes the lease; an already-submitted provider task may still exist and need canonical reconciliation/physical stop. Cancellation does not claim a provider has stopped.
- User must explicitly request included-compute-only and no paid fallback. No USD-zero rule. The API's enable/host flags default false; no media worker is implemented/installed by this patch, and the flags must remain false until deployment acceptance. SQL schema existence does not enable runtime.

## Interfaces and scheduling

Owner actions (active authenticated user, explicit configured owner, existing owned brand+production):
- `film_run_enqueue`: `{action,brandId,productionId,requestId,notBefore,includedComputeOnly:true,noPaidFallback:true}`. Start timestamp must include timezone, within 31 days and not older than 5 minutes. One scheduled occurrence, no automatic repeat. Retry an unknown submit with the same request ID or lookup status; never create a replacement blindly.
- `film_run_status`: scoped `{action,brandId,productionId,jobId?,requestId?}`. Returns `{enabled,runs}`; can inspect while suspended.
- `film_run_cancel`: scoped job ID, revokes an active lease without claiming physical provider cancellation.

Internal worker actions authenticate a separate server-only bearer, never the user session or exposed service-role key:
- `film_run_worker_claim` → `{run:null|{id,production_id,brand_id,leaseId,leaseUntil,lease_mode,maySubmitNewWork,includedComputeOnly:true,noPaidFallback:true,...}}`.
- `film_run_worker_renew`, `film_run_worker_reconcile`, `film_run_worker_review`, `film_run_worker_fail`: exact `jobId`, `leaseId`, optional existing `checkpointEventId`.
- Worker claim on expired lease always returns `maySubmitNewWork:false`. A later safe explicit continuation after canonical reconciliation needs its own proven execution contract; do not invent one here.

A verified durable CPU host must wake on the owner's explicit scheduled run; a serverless HTTP request cannot safely run a long production. Do not keep GPU idle. Existing authorized Colab supervisor remains per-shot only. No scheduler registration or automatic recurring publication was enabled here.

## Remaining host activation gates (not implemented)

1. Canonical live production executor ports with server authorization, real asset repository/checkpoint journal, and persisted production-generation switch checked at every spend/submit. Do not rely on localStorage or browser session refresh.
2. Source and consent scope for all required assets, genre-specific screenplay and QC, safe renderer capability, native sound/audio/edit/master ports. Included Colab's verified profile is only 5 seconds 512×288, one first-frame reference; define how images, editing, longer films and other stages are genuinely supplied, or pause with a truthful blocker. No fallback to paid providers.
3. Verified durable-task recovery: exact prior idempotency records and provider IDs across host shutdown; no duplicate submissions, no unknown-cost settlement or synthetic review. Reconcile-only mode may inspect existing work; an expired lease cannot silently open a new generation attempt.
4. Staging PostgreSQL + Supabase integration: validate live schema/settings compatibility and service grants, concurrency, lease expiry, full owner isolation, canonical file verification and safe cancellation; review user-authorized activation before configuring enable/host flags. No production schema was edited.
5. Live authenticated one-production test from user chat with actual browser closed, safe included-compute allocation, canonical continuity/QC/master and review, no external publishing/no unapproved spend; verify task checkpoint recovery and account cleanup/usage. Only then enable automatic dispatch. This milestone has not happened.

## Verification evidence

- `node --import tsx --test api/runtime/filmRunQueue.test.ts` validates explicit included-compute and no fallback, schedule/UUID bounds, dispatch isolation, disabled worker before network.
- Direct TypeScript compile for `_filmRunQueue.ts` passes. Existing runtime security tests should run as part of the full integration review.
- `docs/operations/staged/film_run_intents.test.sql` contains actual transaction tests for duplicate/conflicting intent, due scheduling, lease claim/renewal, stale lease fencing and reconcile-only expiry. **Not executed**: no PostgreSQL runtime/CLI is available in the attached workspace and no live database changes are authorized. Run against a disposable staging database, not production. Also test simultaneous claim transactions in two independent connections, owner scope and production toggle revocation; the advisory lock and partial unique index are intended to enforce this.
