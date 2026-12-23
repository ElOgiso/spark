import { isPendingGpuTask, GPU_PENDING_MESSAGE } from "./sparkGpuPending";
/**
 * Phase 2 — Production Execution Bridge
 *
 * Planning authority: ProductionSpec → SceneSpec → ShotSpec → GenerationTask
 * Execution machinery: existing ProductionAssetService (ModelRouter + providers)
 *
 * Does NOT invent a second orchestrator, provider router, QC system, or Review UI.
 */

import type {
  Brand,
  Character,
  GenerationProgress,
  MemoryItem,
  Production,
  ProductionBrief,
  ProductionScene,
} from "../../../domain/types";
import type { ProductionSpec } from "../specification/productionSpec";
import type { ShotSpec } from "../specification/shotSpec";
import type { GenerationTask } from "../specification/generationTask";
import { applyLongFormVisualPlanning } from "../generation/strategyResolver";
import {
  legacyProductionToSpec,
  productionSpecToBrief,
  sceneSpecToProductionScene,
} from "../specification/adapters";
import {
  resolveGenerationTasks,
  attachGenerationTasksToSpec,
} from "../generation/generationPlanner";
import {
  ProductionAssetService,
  type ProductionAssetGenerationResult,
} from "../productionAssetService";
import {
  mergeSpecBeatsWithBriefBeats,
  mergeSpecStoryboardWithBriefScript,
} from "../directorScriptAuthority";

export interface BridgeLogEvent {
  at: string;
  productionId: string;
  sceneId?: string;
  shotId?: string;
  taskId?: string;
  provider?: string;
  model?: string;
  attempt?: number;
  status: string;
  error?: string;
}

export type BridgeLogger = (event: BridgeLogEvent) => void;

export interface ProductionExecutionBridgeParams {
  production: Production;
  brand: Brand;
  character?: Character;
  characters?: Character[];
  memoryItems?: MemoryItem[];
  creditSettings?: import("../../../domain/types").GenerationCreditSettings;
  onProgress?: (progress: GenerationProgress) => void;
  forceRegenerate?: boolean;
  signal?: AbortSignal;
  logger?: BridgeLogger;
  ports?: import("./adapters/types").AdapterPorts;
  engine?: import("./executionEngine").GenerationExecutionEngine;
  dryRun?: boolean;
  creditService?: import("../credits/creditService").CreditService;
  userId?: string;
  idempotencyStore?: import("./idempotency").IdempotencyStore;
  requireCredits?: boolean;
}

export interface ProductionExecutionBridgeResult {
  production: Production;
  brief: ProductionBrief;
  spec: ProductionSpec;
  tasks: GenerationTask[];
  assetResult: ProductionAssetGenerationResult;
  usedSpecBridge: true;
}

function defaultLogger(event: BridgeLogEvent): void {
  const parts = [
    "[ProductionExecutionBridge]",
    `production=${event.productionId}`,
    event.sceneId ? `scene=${event.sceneId}` : null,
    event.shotId ? `shot=${event.shotId}` : null,
    event.taskId ? `task=${event.taskId}` : null,
    `status=${event.status}`,
    event.error ? `error=${event.error}` : null,
  ].filter(Boolean);
  console.log(parts.join(" "));
}

export function resolveProductionSpec(
  production: Production,
  brand?: Brand,
  character?: Character
): ProductionSpec {
  const reasoning =
    typeof production.reasoning === "object" && production.reasoning
      ? (production.reasoning as Record<string, unknown>)
      : {};
  const existing = reasoning.productionSpec as ProductionSpec | undefined;
  if (existing && Array.isArray(existing.scenes) && existing.scenes.length > 0) {
    return applyLongFormVisualPlanning(existing);
  }
  return applyLongFormVisualPlanning(legacyProductionToSpec({ production, brand, character }));
}

/** One storyboard panel per ShotSpec — stable shot identity into AssetService. */
export function buildSpecLinkedStoryboard(spec: ProductionSpec): ProductionScene[] {
  const panels: ProductionScene[] = [];
  for (const scene of spec.scenes) {
    const shots = scene.shots?.length ? scene.shots : [];
    if (shots.length === 0) {
      const base = sceneSpecToProductionScene(scene);
      panels.push({
        ...base,
        id: scene.id,
        sceneId: scene.id,
      });
      continue;
    }
    for (const shot of shots) {
      const base = sceneSpecToProductionScene({ ...scene, shots: [shot] });
      panels.push({
        ...base,
        id: shot.id,
        sceneId: scene.id,
        shotId: shot.id,
        duration: `${shot.durationSec || scene.durationSec || 5}s`,
        durationSec: shot.durationSec || scene.durationSec || 5,
        shotList: shot.camera?.shotType || base.shotList,
        cameraDirection: [
          shot.camera?.shotType,
          shot.camera?.cameraMovement,
          shot.camera?.framing,
        ]
          .filter(Boolean)
          .join(" / "),
        visualDescription:
          shot.environment ||
          shot.subjectAction ||
          base.visualDescription ||
          scene.visualDescription ||
          scene.environment ||
          "",
        startState: shot.motion?.beginState || base.startState,
        endState: shot.motion?.endState || base.endState,
        primaryChange: shot.subjectAction || base.primaryChange,
        action: shot.subjectAction || base.action,
        audio: shot.visualPlan && shot.visualPlan.kind !== "VIDEO" ? "vo" : base.audio,
        spokenLines: shot.narration || shot.dialogue || base.spokenLines,
        scriptSnippet: shot.narration || shot.dialogue || base.scriptSnippet,
        image: shot.keyframeUrl || base.image,
        keyframeImageUrl: shot.keyframeUrl || base.keyframeImageUrl,
        videoUrl: shot.mediaUrl || base.videoUrl,
        lastFrameUrl: shot.lastFrameUrl || base.lastFrameUrl,
      });
    }
  }
  return panels;
}

export function buildSpecDrivenBrief(
  spec: ProductionSpec,
  existing?: ProductionBrief
): ProductionBrief {
  const fromSpec = productionSpecToBrief(spec, existing);
  const mergedStoryboard = mergeSpecStoryboardWithBriefScript({
    specStoryboard: buildSpecLinkedStoryboard(spec),
    briefStoryboard: existing?.storyboard,
    briefBeats: existing?.beats || fromSpec.beats,
    hook: existing?.hook || fromSpec.hook,
  });
  const mergedBeats = mergeSpecBeatsWithBriefBeats({
    specBeats: fromSpec.beats,
    briefBeats: existing?.beats,
    hook: existing?.hook || fromSpec.hook,
  });
  return {
    ...fromSpec,
    storyboardGridUrl: existing?.storyboardGridUrl || fromSpec.storyboardGridUrl,
    takeGrids: existing?.takeGrids || fromSpec.takeGrids,
    audioUrl: existing?.audioUrl || fromSpec.audioUrl,
    videoUrl: existing?.videoUrl || fromSpec.videoUrl,
    thumbnailUrl: existing?.thumbnailUrl || fromSpec.thumbnailUrl,
    generationProgress: existing?.generationProgress || fromSpec.generationProgress,
    hook: existing?.hook || fromSpec.hook,
    spokenCta: existing?.spokenCta || fromSpec.spokenCta,
    scriptOutline: existing?.scriptOutline || fromSpec.scriptOutline,
    beats: mergedBeats.length ? mergedBeats : fromSpec.beats,
    storyboard: mergedStoryboard,
    narrativeScript: existing?.narrativeScript || fromSpec.narrativeScript,
  };
}

export function collectSpecShots(spec: ProductionSpec): ShotSpec[] {
  return spec.scenes.flatMap((scene) => scene.shots || []);
}

export function ensureGenerationTasks(spec: ProductionSpec): {
  spec: ProductionSpec;
  tasks: GenerationTask[];
} {
  return resolveGenerationTasks(spec);
}

/** Retries keep the same ShotSpec.id — only attempt metadata changes. */
export function markShotRetry(spec: ProductionSpec, shotId: string, reason: string): ProductionSpec {
  return {
    ...spec,
    scenes: spec.scenes.map((scene) => ({
      ...scene,
      shots: scene.shots.map((shot) => {
        if (shot.id !== shotId) return shot;
        const attempt = (shot.retry?.attempt || 0) + 1;
        return {
          ...shot,
          id: shotId,
          generationStatus: "queued" as ShotSpec["generationStatus"],
          retry: {
            attempt,
            maxAttempts: shot.retry?.maxAttempts ?? 2,
            lastFailureReasons: [reason],
            remediation: shot.retry?.remediation,
            providerChanged: shot.retry?.providerChanged,
          },
        };
      }),
    })),
  };
}

/** If a dependency failed or is blocked, dependents become blocked — never silent success. */
export function applyTaskDependencyFailures(tasks: GenerationTask[]): GenerationTask[] {
  const byId = new Map(tasks.map((t) => [t.id, { ...t }]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const task of byId.values()) {
      if (task.reconciliationRequired || task.status === "succeeded" || task.status === "skipped" || task.status === "failed") {
        continue;
      }
      const deps = task.dependsOn || [];
      const blockingDep = deps.find((id) => {
        const status = byId.get(id)?.status;
        return status === "failed" || status === "blocked";
      });
      if (blockingDep && task.status !== "blocked") {
        const depStatus = byId.get(blockingDep)?.status;
        task.status = "blocked";
        task.lastError =
          depStatus === "blocked"
            ? `Blocked by blocked dependency: ${blockingDep}`
            : `Blocked by failed dependency: ${blockingDep}`;
        changed = true;
      }
    }
  }
  return Array.from(byId.values());
}

function panelByShotId(panels: ProductionScene[] | undefined): Map<string, ProductionScene> {
  const map = new Map<string, ProductionScene>();
  for (const panel of panels || []) {
    const shotId = panel.shotId || panel.id;
    if (shotId) map.set(shotId, panel);
  }
  return map;
}

export function projectAssetsOntoSpec(params: {
  spec: ProductionSpec;
  tasks: GenerationTask[];
  assetResult: ProductionAssetGenerationResult;
  productionId: string;
  logger: BridgeLogger;
}): { spec: ProductionSpec; tasks: GenerationTask[] } {
  const { assetResult, productionId, logger } = params;
  const gpuPending = Boolean(assetResult.gpuPendingTaskId);
  let tasks = params.tasks.map((t) => ({ ...t }));
  const panels = panelByShotId(assetResult.productionScenes || assetResult.brief.storyboard);
  const hasValidClips = Boolean(
    (assetResult.scenes && assetResult.scenes.some((s) => s.videoUrl)) ||
    (assetResult.brief?.generatedAssets?.generatedVideos &&
      assetResult.brief.generatedAssets.generatedVideos.length > 0)
  );
  const masterOk = Boolean(assetResult.videoUrl);
  const mediaOk = Boolean(masterOk || hasValidClips);

  const nextScenes = params.spec.scenes.map((scene) => ({
    ...scene,
    shots: scene.shots.map((shot) => {
      const panel = panels.get(shot.id);
      const imageUrl = panel?.image || panel?.keyframeImageUrl || shot.keyframeUrl;
      const videoUrl = panel?.videoUrl || panel?.mediaUrl || shot.mediaUrl;
      const lastFrameUrl = panel?.lastFrameUrl || shot.lastFrameUrl;
      const shotFailed = Boolean(panel?.lastError);

      const sourceImageAssetId = panel?.sourceImageAssetId || panel?.stillAssetId || shot.sourceImageAssetId;
      const videoAssetId = panel?.videoAssetId || shot.videoAssetId;

      const keyframeTask = tasks.find((t) => t.shotId === shot.id && t.kind === "keyframe");
      const videoTask = tasks.find((t) => t.shotId === shot.id && t.kind === "video");

      if (keyframeTask && !keyframeTask.reconciliationRequired) {
        const sourceVideo = shot.visualPlan?.source?.mediaType === "video";
        if (sourceVideo ? videoUrl : imageUrl) {
          keyframeTask.status = "succeeded";
          keyframeTask.productionAssetId = (sourceVideo ? videoAssetId : sourceImageAssetId) || keyframeTask.productionAssetId;
          keyframeTask.lastError = undefined;
        } else if (!gpuPending && (shotFailed || (!imageUrl && !masterOk))) {
          keyframeTask.status = "failed";
          keyframeTask.lastError = panel?.lastError || "Keyframe generation produced no image";
        }
        logger({
          at: new Date().toISOString(),
          productionId,
          sceneId: scene.id,
          shotId: shot.id,
          taskId: keyframeTask.id,
          status: keyframeTask.status,
          error: keyframeTask.lastError,
        });
      }

      if (videoTask && !videoTask.reconciliationRequired) {
        if (videoUrl) {
          videoTask.status = "succeeded";
          videoTask.productionAssetId = videoAssetId || videoTask.productionAssetId;
          videoTask.lastError = undefined;
        } else {
          videoTask.status = gpuPending ? "queued" : "failed";
          videoTask.lastError = gpuPending ? undefined : panel?.lastError || "Video generation produced no mediaUrl";
        }
        logger({
          at: new Date().toISOString(),
          productionId,
          sceneId: scene.id,
          shotId: shot.id,
          taskId: videoTask.id,
          status: videoTask.status,
          error: videoTask.lastError,
        });
      }

      const mergedAssetIds = Array.from(
        new Set(
          [
            ...(shot.assetIds || []),
            ...(panel?.assetIds || []),
            sourceImageAssetId,
            videoAssetId,
          ].filter(Boolean) as string[]
        )
      );

      const isFailed = shotFailed || (videoTask && videoTask.status === "failed");

      return {
        ...shot,
        id: shot.id,
        sceneId: shot.sceneId || scene.id,
        keyframeUrl: imageUrl || shot.keyframeUrl,
        mediaUrl: videoUrl || shot.mediaUrl,
        lastFrameUrl: lastFrameUrl || shot.lastFrameUrl,
        sourceImageAssetId,
        videoAssetId,
        assetIds: mergedAssetIds,
        references: {
          ...shot.references,
          firstFrameUrl: imageUrl || shot.references?.firstFrameUrl,
        },
        generationStatus: isFailed
          ? ("failed" as const)
          : imageUrl || videoUrl || mediaOk
            ? ("generated" as const)
            : shot.generationStatus,
        generationTasks: (shot.generationTasks || []).map(
          (t) => tasks.find((x) => x.id === t.id) || t
        ),
      };
    }),
  }));

  for (const task of tasks) {
    if (task.reconciliationRequired) continue;
    if (task.kind === "voice") {
      if (assetResult.audioUrl) {
        task.status = "succeeded";
        task.productionAssetId = (assetResult as any).audioAssetId || task.productionAssetId;
        task.lastError = undefined;
      } else if (masterOk || mediaOk) {
        task.status = "skipped";
      } else {
        task.status = gpuPending ? "queued" : "failed";
        task.lastError = gpuPending ? undefined : task.lastError || "Voice asset missing";
      }
    }
    if (task.kind === "merge") {
      if (masterOk) {
        task.status = "succeeded";
        task.productionAssetId = (assetResult as any).videoAssetId || task.productionAssetId;
        task.lastError = undefined;
      } else if (hasValidClips) {
        task.status = "skipped";
        task.lastError = (assetResult.brief as any)?.assemblyError || "Master video assembly pending (individual scene clips generated and persisted)";
      } else {
        task.status = gpuPending ? "queued" : "failed";
        task.lastError = gpuPending ? undefined : task.lastError || "Master video missing";
      }
    }
  }

  if (gpuPending) tasks = tasks.map(t => t.status === "running" && !t.reconciliationRequired ? {...t,status:"queued"} : t);
  tasks = applyTaskDependencyFailures(tasks);
  for (const task of tasks) {
    if (task.status !== "succeeded" || !task.completedOutput) continue;
    const shot = nextScenes.flatMap(scene => scene.shots).find(shot => shot.id === task.shotId);
    const url = task.kind === "keyframe" ? (shot?.visualPlan?.source?.mediaType === "video" ? shot.mediaUrl : shot?.keyframeUrl)
      : task.kind === "video" ? shot?.mediaUrl
      : task.kind === "voice" ? assetResult.audioUrl
      : task.kind === "merge" ? assetResult.videoUrl : undefined;
    task.completedOutput = {
      ...task.completedOutput,
      lastFrameUrl: shot?.lastFrameUrl || task.completedOutput.lastFrameUrl,
      asset: { ...task.completedOutput.asset, id: task.productionAssetId || task.completedOutput.asset.id, publicUrl: url || task.completedOutput.asset.publicUrl },
    };
  }

  return {
    spec: attachGenerationTasksToSpec({
      ...params.spec,
      scenes: nextScenes,
      project: {
        ...params.spec.project,
        status: gpuPending || mediaOk ? "generating" : "failed",
        updatedAt: new Date().toISOString(),
      },
    }, tasks),
    tasks,
  };
}

export function isSpecLinkedStoryboard(storyboard?: ProductionScene[] | null): boolean {
  if (!Array.isArray(storyboard) || storyboard.length === 0) return false;
  return storyboard.every((s) => typeof s.shotId === "string" && s.shotId.length > 0);
}

/**
 * Live generate spine: ProductionSpec → GenerationTask → ProductionAssetService → Review fields.
 */
export async function executeProductionViaAssetBridge(
  params: ProductionExecutionBridgeParams
): Promise<ProductionExecutionBridgeResult> {
  const logger = params.logger || defaultLogger;
  const productionId = params.production.id;

  let spec = resolveProductionSpec(params.production, params.brand, params.character);
  const ensured = ensureGenerationTasks(spec);
  const unresolved = ensured.tasks.filter(task => (task.status === "running" || task.reconciliationRequired) && !isPendingGpuTask(task));
  const resumingGpu = ensured.tasks.some(isPendingGpuTask);
  if (unresolved.length) {
    throw new Error(`Generation requires reconciliation before resubmission: ${unresolved.map(task => task.id).join(", ")}`);
  }
  spec = ensured.spec;
  if(resumingGpu && params.forceRegenerate) throw new Error("GPU render is still pending. Reconcile the existing job before regenerating.");
  let tasks: GenerationTask[] = ensured.tasks.map((t) => ({
    ...t,
    completedOutput: params.forceRegenerate ? undefined : t.completedOutput,
    status: (isPendingGpuTask(t) ? "running" : !params.forceRegenerate && t.status === "succeeded" ? "succeeded" : t.status === "blocked" ? "blocked" : "queued") as GenerationTask["status"],
  }));

  logger({
    at: new Date().toISOString(),
    productionId,
    status: "bridge_start",
  });

  const brief = buildSpecDrivenBrief(spec, params.production.brief);
  if (!brief.storyboard?.length) {
    throw new Error("ProductionSpec produced an empty storyboard — cannot generate assets");
  }

  tasks = tasks.map((t) =>
    t.kind === "keyframe" || t.kind === "voice" || t.kind === "video" || t.kind === "merge"
      ? {
          ...t,
          status: (t.status === "succeeded" ? "succeeded" : t.status === "blocked" ? "blocked" : "running") as GenerationTask["status"],
        }
      : t
  );

  for (const t of tasks) {
    logger({
      at: new Date().toISOString(),
      productionId,
      sceneId: t.sceneId,
      shotId: t.shotId,
      taskId: t.id,
      provider: t.selectedProvider,
      model: t.selectedModel,
      attempt: (t.retryCount || 0) + 1,
      status: t.status,
    });
  }

  const assetResult = await ProductionAssetService.generateAssets({
    spec,
    tasks,
    ports: params.ports,
    engine: params.engine,
    dryRun: params.dryRun,
    production: {
      ...params.production,
      mode: params.production.mode || (params.brand as any)?.productionMode,
      productionMode: params.production.mode || (params.brand as any)?.productionMode,
      brief,
      reasoning: {
        ...(typeof params.production.reasoning === "object" && params.production.reasoning
          ? params.production.reasoning
          : {}),
        productionSpec: spec,
      },
    },
    brief,
    brand: {
      ...params.brand,
      productionMode: (params.brand as any)?.productionMode || params.production.mode,
    },
    character: params.character,
    characters: params.characters,
    memoryItems: params.memoryItems,
    creditSettings: params.creditSettings,
    onProgress: params.onProgress,
    forceRegenerate: params.forceRegenerate,
    signal: params.signal,
    creditService: params.creditService,
    userId: params.userId,
    idempotencyStore: params.idempotencyStore,
    requireCredits: params.requireCredits,
  } as any);

  const projected = projectAssetsOntoSpec({
    spec,
    tasks,
    assetResult,
    productionId,
    logger,
  });
  spec = projected.spec;
  tasks = projected.tasks;

  const hasValidClips = Boolean(
    (assetResult.scenes && assetResult.scenes.some((s) => s.videoUrl)) ||
    (assetResult.brief?.generatedAssets?.generatedVideos &&
      assetResult.brief.generatedAssets.generatedVideos.length > 0)
  );
  const masterOk = Boolean(assetResult.videoUrl);
  const mediaOk = Boolean(masterOk || hasValidClips);
  const anyTaskFailed = tasks.some((t) => t.status === "failed" || t.reconciliationRequired);
  const finalStatus = assetResult.gpuPendingTaskId ? "Generating" : mediaOk && !anyTaskFailed ? "Ready for Review" : "Failed";

  const updatedProduction: Production = {
    ...params.production,
    status: finalStatus,
    brief: assetResult.brief,
    scenes: assetResult.scenes,
    productionScenes: assetResult.productionScenes || assetResult.brief.storyboard,
    audioUrl: assetResult.audioUrl,
    videoUrl: assetResult.videoUrl,
    playablePreviewUrl:
      assetResult.playablePreviewUrl ||
      (assetResult.brief as any).playablePreviewUrl ||
      (params.production as any).playablePreviewUrl ||
      (hasValidClips ? assetResult.brief?.generatedAssets?.generatedVideos?.[0] : undefined),
    assemblyStatus:
      assetResult.assemblyStatus ||
      (assetResult.brief as any).assemblyStatus ||
      (params.production as any).assemblyStatus,
    assemblyError:
      assetResult.assemblyError ||
      (assetResult.brief as any).assemblyError ||
      (params.production as any).assemblyError,
    canonicalMasterUrl:
      assetResult.canonicalMasterUrl ||
      (assetResult.brief as any).canonicalMasterUrl ||
      (params.production as any).canonicalMasterUrl,
    isGeneratingAssets: false,
    generationProgress: assetResult.brief.generationProgress,
    targetDurationSec:
      assetResult.brief.targetDurationSec ||
      params.production.targetDurationSec ||
      spec.project.targetDurationSec,
    productionMode:
      assetResult.brief.productionMode ||
      params.production.productionMode ||
      params.production.mode ||
      String(spec.project.productionMode || "standard"),
    formatSettings: assetResult.brief.formatSettings || params.production.formatSettings,
    lastError: assetResult.gpuPendingTaskId || mediaOk
      ? undefined
      : assetResult.brief.lastError || "Master video missing after Spec-driven generation",
    reasoning: {
      ...(typeof params.production.reasoning === "object" && params.production.reasoning
        ? params.production.reasoning
        : {}),
      productionSpec: spec,
      generationSpine: {
        bridge: "productionExecutionBridge",
        usedSpecBridge: true,
        taskStatuses: tasks.map((t) => ({
          id: t.id,
          kind: t.kind,
          shotId: t.shotId,
          sceneId: t.sceneId,
          status: t.status,
          lastError: t.lastError,
        })),
        shotCount: collectSpecShots(spec).length,
        masterVideo: Boolean(assetResult.videoUrl),
      },
    },
  };

  logger({
    at: new Date().toISOString(),
    productionId,
    status: assetResult.gpuPendingTaskId ? "bridge_gpu_pending" : masterOk ? "bridge_complete" : "bridge_failed",
    error: assetResult.gpuPendingTaskId || masterOk ? undefined : updatedProduction.lastError,
  });

  return {
    production: updatedProduction,
    brief: assetResult.brief,
    spec,
    tasks,
    assetResult,
    usedSpecBridge: true,
  };
}
