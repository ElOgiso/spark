# Muse Image 2 — staged, explicit image provider

Official Meta Model API sources checked December 23, 2026:
- [Image generation with Muse Image](https://dev.meta.ai/docs/muse-image)
- [Image request schemas](https://dev.meta.ai/docs/api-reference/images/schemas)
- [Pricing](https://dev.meta.ai/docs/pricing-rate-limits)

The official model is `muse-image-2.0`, with synchronous generation/edit endpoints at `https://api.meta.ai/v1/images/generations` and `/edits`. Return format is base64. Standard API price is **$0.01 per returned image**. The pilot requests one PNG, explicit supported dimensions, and up to ten ordered existing private reference images. This is an API feature, not proof that a consumer Muse app login authorizes this key or that the user has an API subscription/balance. No actual key, account registration, paid generation, private image upload, or deployment was performed.

## Additive canonical integration

- Provider `muse` and exact model `muse-image-2.0` have an explicit cost rule, capability profile, image payload translator and dedicated existing-executor adapter. They are excluded from ordinary candidate sets, default adapters and other providers' fallback lists. The experimental adapter is available only with `enableMuseImage:true` and explicitly selected Muse; no new UI layout or default setting is added. The existing production engine requires its normal CreditService reservation. Real UI selection/activation is **not** certified by this change.
- `POST /api/runtime/image` recognizes `muse_image_eligibility`, `muse_image_submit`, and `muse_image_status` under authenticated active user scope. `SPARK_MUSE_ENABLED=false` by default; enabling requires the explicit authorized pilot owner UUID and a server-only `SPARK_MUSE_MODEL_API_KEY` or `MODEL_API_KEY`. Never expose either in VITE variables, client responses, logs, source or UI. Eligibility reveals no credentials.
- Server checks owned brand/production and canonical credit reservation `res_<productionId>_<taskId>`, provider/model/task metadata, exact $0.01 estimated cost, and positive reserved credits before any provider call. It does **not** reserve or settle a second time. Existing executor owns settlement.
- Existing append-only `production_events` journal supplies a deterministic primary-key submission fence per credit reservation. First insert occurs before provider HTTP; a duplicate/uncertain claim cannot make another request. A successful response persists PNG bytes in private Spark storage under its deterministic candidate path, with measured dimensions and SHA-256 in the existing production asset lineage. A replay returns only the verified existing scoped artifact, not a fresh generation. If storage, provider response or recorded result is incomplete, state stays unknown; never invent output.
- References are existing owned `brands/<brandId>/...` Spark paths only. Server downloads private bytes via the existing storage service and constructs validated data URLs solely inside the fixed Meta request. No browser-provided arbitrary network URL is fetched or sent; no public URL is generated for private references, no file upload endpoint is invoked. Local pilot limits are 6 MiB/reference and 12 MiB aggregate, max ten references. The compiler and adapter refuse unresolved references, unsupported role, unavailable image and omitted approved reference; exact duplicate canonical character/ref entries collapse to one object.
- Safety identifier is SHA-256 of authenticated internal user ID; no email/name is sent. Moderation, reasoning overrides, unsupported temperature/tools, and streaming are omitted. Provider safety errors are not bypassed.
- Image API has no documented request-status lookup for an unknown provider submission. On network/response/persistence ambiguity preserve the existing credit reservation in PENDING_UNKNOWN; no automatic retry, no generic lookup that could wrongly release it, no provider fallback. Existing engine also blocks retries after an unresolved checkpoint; only a deliberate authorized reconciliation may settle/release credits with actual evidence.

## Activation gate (not performed)

1. Confirm owner authorization and actual developer API account, keys and billing access. Keep feature disabled until staged checks pass; no secret hardcoding or consumer session substitution.
2. Exercise the real deployed staging owner/production/credit reservation, journal primary-key concurrency claim, existing private Spark bucket limits and signed URL playback. Verify reference permission and actual accepted scope. Simultaneous/replayed requests must not double bill. No database schema change is introduced by this image feature.
3. After explicit authorization, run exactly one non-sensitive test image from the canonical execution path; compare returned image dimensions, SHA, storage candidate, credit settlement and actual provider invoice. Test real failure/unknown handling without unauthorized extra requests. Then, and only then, allow the intended opt-in UI/config wiring.
4. For private character references, separately verify the owner's authorization, actual output, continuity, and creative QC. A technical PNG pass isn't cinematic quality. Model cannot substitute for screenplay, stills QC or video production.

## Offline evidence

Tests use synthetic/mocked requests only; no external API call:
- `node --import tsx --test api/runtime/museImage.test.ts src/app/services/production/execution/adapters/museImageAdapter.test.ts src/app/services/production/execution/museImageExecution.test.ts`
- Test covered fixed endpoint/b64 format, private scope, dimensions and references, explicit provider opt-in, cost, owner gate, required reservation, existing fence/no second submit, durable status, ambiguous submission hold and no retry/fallback.
- Typecheck and relevant existing runtime/capability regressions required before integration. Staging live provider/credit/storage claims remain unverified.
