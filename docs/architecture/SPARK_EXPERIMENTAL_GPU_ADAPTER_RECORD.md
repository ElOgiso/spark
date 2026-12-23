# Experimental GPU adapter — disabled staging boundary

**Product decisions:** No UI, new generator screen, provider defaults or navigation changes. The existing production spine is authoritative. No automatic provider fallback and no claim of enabled capacity before real approval and GPU evidence.

## Source evidence

- Notion [Constitution](https://app.notion.com/p/383c371711ff8138a1f0f99b08d8b4d6), [Build Reference Map](https://app.notion.com/p/3f3c371711ff8115b731cff61fd17d2c), [Product Boundary](https://app.notion.com/p/38cc371711ff81d68235ece24d794ea6) and [Build workflow](https://app.notion.com/p/3f3c371711ff81da808eff512cabb3ca): users operate brands, not prompts; no prompt–generate–download screen; one production spine, router, executor, QC and ledger.
- Current implementation: `ProductionAssetService.generateAssets` initializes `GenerationExecutionEngine` around line 1031 and dispatches each canonical video task around line 2982. It requires immediate successful task output before continuing its existing scene/video collection, storage, master and review.

## Staged adapter

- `spark_gpu / ltx-2.3-experimental`: contract 5s, 512×288 landscape, exactly one saved first frame, native audio MP4, no independent references, end frames, structured camera controls or production quality claims.
- `createDefaultAdapterRegistry({enableExperimentalGpu:true})` is the explicit registry opt-in.
- `listProviderModelCandidates({providerIds:["spark_gpu"],requireAdapter:true,enableExperimentalGpu:true})` can enumerate the one experimental candidate. Normal lists and auto routing exclude it. Supply that explicit candidate list and strict manual override to the existing router only after server eligibility is proven. Other providers remain untouched.
- Compiler validates exact source dimensions/duration/first frame; no silent normalization. Adapter sends the current production/brand, stable execution-derived UUID request ID and scoped private Spark image path to the existing authenticated runtime API. Queued or running is not success. Only verified server output with matching private production storage path and SHA evidence is surfaced for existing QC/review. Signed result is not an approved master.
- Neither configuration nor supervisor registration constitutes live GPU availability. Do not change existing production defaults or mark ready.

## Activation gap (do not bypass)

Safe activation requires more than adding an adapter or setting preferred provider. The current live path contains the following additional gates:

1. The engine's `assertExecutableCapability` queries the default registry and intentionally rejects this experimental provider. Add a server-authorized explicit eligibility input scoped to user/brand/production, then thread it through planner, manual route, capability validation, registry and execution under the existing production settings snapshot. Do not expose a substitute UI or secretly label LTX as another provider.
2. `resolveActiveVideoProvider` has a known-provider roster and unknown preference may fall to Gemini. Existing planner/repair settings, provider capability facts and model selection must understand GPU while preserving every other default. Never select GPU automatically or retain paid alternatives for a strict GPU route. Currently `task.fallbackProviders` can contain alternatives; an explicit GPU route must set none.
3. `GenerationExecutionEngine` polls a maximum of 30 iterations and then treats non-success as failed; existing failure/retry paths may create a new execution ID. `ProductionAssetService` has a video timeout (6 minutes for non-I2V-listed providers, 20 minutes for listed providers) and immediately projects non-success to an error. A cold-start GPU may take longer. Implement durable resumption of the same scoped provider job ID in the existing generation execution/checkpoint/reconciliation lifecycle. Queued/running remains nonterminal, survives reload/worker restart, and resumes the existing pipeline when output arrives. No repeated job submission on an uncertain response.
4. The live CreditService guard refuses UNKNOWN provider cost. GPU cost must be established and authorized by the existing economics authority; do not label unavailable compute free or invent a zero estimate to bypass it. Unknown costs remain blocked, and no paid fallback is permitted.
5. Validate current server owner authorization, supervisor, migration/RLS, provider submission and verified sample, then test integration through the actual live production path including cancellation, offline, user/workspace switch, duplicate/restart, loss of network, existing review/QC and master. Until all are verified the adapter remains intentionally inaccessible to ordinary live production.

No paid generation, no publishing, no database migration applied, no live authentication or GPU render asserted by this record. Existing product UI unchanged.
