import { MemoryCategory } from "../database.types";
import { normalizePlatformKey, normalizeHandle } from "../../domain/accountUtils";
import type {
  AccountRow,
  AnalyticsSnapshotRow,
  MemoryItemRow,
  ProductionMode as DbProductionMode,
  ProductionRow,
  PublishJobRow,
  ReviewItemRow,
  ViralSparkRow,
  Json,
} from "../database.types";
import type {
  Account,
  AnalyticsInsight,
  MemoryItem,
  Production,
  ProductionMode,
  PublishJob,
  ReviewItem,
  ViralSpark,
} from "../../domain/types";
import {
  extractSparkStoragePath,
  sanitizePersistedMediaUrl,
} from "../../services/production/productionAssetService";
export { mergeProductionBrief, isFullNarrativeScript } from "../../services/production/os/mergeProductionBrief";

// The DB `memory_items.category` CHECK constraint allows ONLY these snake_case values. The app's
// MemoryItem category labels map 1:1 to them. (The MemoryCategory enum is a separate/legacy
// taxonomy whose values — IDENTITY, CREATIVE_STYLE, etc. — are NOT in the CHECK set, so writing
// them silently rejected every memory insert and memory never persisted across logout/login.)
const memoryCategoryToDb: Record<string, string> = {
  Character: "character",
  Voice: "voice",
  Brand: "brand",
  Niche: "niche",
  Audio: "audio",
  "Winning hooks": "winning_hooks",
  "Winning thumbnails": "winning_thumbnails",
  "Audience preferences": "audience_preferences",
  Failures: "failures",
  "Publishing behavior": "publishing_behavior",
};

const memoryCategoryFromDb: Record<string, NonNullable<MemoryItem["category"]>> = {
  character: "Character",
  voice: "Voice",
  brand: "Brand",
  niche: "Niche",
  audio: "Audio",
  winning_hooks: "Winning hooks",
  winning_thumbnails: "Winning thumbnails",
  audience_preferences: "Audience preferences",
  failures: "Failures",
  publishing_behavior: "Publishing behavior",
};

export function normalizeMemoryCategoryForDb(category?: string | null): string {
  if (!category) return "brand";
  if (memoryCategoryToDb[category]) return memoryCategoryToDb[category];
  const lower = category.trim().toLowerCase().replace(/\s+/g, "_");
  const allowed = new Set(Object.values(memoryCategoryToDb));
  if (allowed.has(lower)) return lower;
  // Unknown UI labels (e.g. Strategy) map to brand so CHECK constraint never rejects writes.
  return "brand";
}

export function memoryRowToDomain(row: MemoryItemRow): MemoryItem {
  const ev = (row.evidence && typeof row.evidence === "object" && !Array.isArray(row.evidence) ? row.evidence : {}) as Record<string, any>;
  return {
    id: row.id,
    type: row.source === "rule" || (String(row.category) === "brand" && row.title.startsWith("Rule")) ? "rule" : "learned",
    text: row.description || row.title,
    dateAdded: (row.created_at || "").slice(0, 10),
    createdAt: row.created_at || undefined,
    category: memoryCategoryFromDb[String(row.category)] ?? "Brand",
    pinned: Boolean(ev.pinned),
    archived: Boolean(row.archived),
    fingerprint: typeof ev.fingerprint === "string" ? ev.fingerprint : undefined,
    syncCount: typeof ev.syncCount === "number" ? ev.syncCount : undefined,
    lastSeenAt: typeof ev.lastSeenAt === "string" ? ev.lastSeenAt : undefined,
  };
}

export function domainMemoryToInsert(
  brandId: string,
  item: MemoryItem,
): Partial<MemoryItemRow> {
  // Map to a DB-allowed (CHECK-constrained) category; default to "brand" for unknown labels.
  const category = normalizeMemoryCategoryForDb(item.category);
  const evidence: Record<string, unknown> = { pinned: Boolean(item.pinned) };
  if (item.fingerprint) evidence.fingerprint = item.fingerprint;
  if (typeof item.syncCount === "number") evidence.syncCount = item.syncCount;
  if (item.lastSeenAt) evidence.lastSeenAt = item.lastSeenAt;
  return {
    brand_id: brandId,
    category: category as any,
    title: item.text.slice(0, 120) || "Memory",
    description: item.text,
    source: item.type,
    confidence: "medium",
    evidence: evidence as any,
    affected_systems: [],
    archived: Boolean(item.archived),
  };
}

export function viralSparkRowToDomain(row: ViralSparkRow): ViralSpark {
  const evidence = (row.evidence && typeof row.evidence === "object" && !Array.isArray(row.evidence)
    ? row.evidence
    : {}) as Record<string, unknown>;
  const score = Number(row.confidence ?? evidence.brandFitScore ?? 80);
  
  let riskVal: "Low" | "Medium" | "High" = "Low";
  const rawRisk = row.risk ?? String(evidence.riskLevel ?? "Low");
  if (rawRisk === "High" || rawRisk === "Medium") {
    riskVal = rawRisk;
  }

  const narrativeScript = (evidence.narrativeScript as any) || (evidence.narrativeScriptObj as any) || undefined;
  const suggestedScript =
    typeof evidence.suggestedScript === "string" && evidence.suggestedScript
      ? evidence.suggestedScript
      : (narrativeScript?.fullSpokenScript || undefined);
  const spoken_beats = Array.isArray(evidence.spoken_beats)
    ? (evidence.spoken_beats as string[])
    : Array.isArray(narrativeScript?.chapters)
    ? narrativeScript.chapters.map((c: any) => c.spoken).filter(Boolean)
    : undefined;
  const opening_line =
    typeof evidence.opening_line === "string" && evidence.opening_line
      ? evidence.opening_line
      : (narrativeScript?.hook?.spoken || undefined);
  const targetDurationSec =
    typeof evidence.targetDurationSec === "number" && evidence.targetDurationSec > 0
      ? evidence.targetDurationSec
      : narrativeScript?.targetDurationSec;

  const rawStatus = evidence.status || row.status;
  const status: "ready" | "draft" | undefined =
    rawStatus === "ready" ? "ready" : rawStatus === "draft" ? "draft" : undefined;

  return {
    id: row.id,
    title: row.title,
    platformFit: String(evidence.platforms ?? "YouTube + TikTok"),
    hook: String(evidence.hook ?? row.hook_potential ?? row.opportunity ?? ""),
    views: String(evidence.views ?? "—"),
    velocity: String(evidence.velocity ?? "—"),
    brandFitScore: Number.isFinite(score) ? score : 80,
    category: (evidence.category as ViralSpark["category"]) || "rising",
    timeWindow: String(evidence.timeWindow ?? "Open window"),
    productionTime: String(evidence.productionTime ?? "6–12h"),
    whyNow: row.why_now ?? row.opportunity ?? "",
    angle: String(evidence.angle ?? row.hook_potential ?? ""),
    audienceEmotion: String(evidence.audienceEmotion ?? "Curiosity & Aspiration"),
    expectedRetention: String(evidence.expectedRetention ?? "High retention due to rapid visual hook"),
    difficulty: String(evidence.difficulty ?? "Medium"),
    riskLevel: riskVal,
    suggestedFormat: String(evidence.suggestedFormat ?? "Short-form (45–60 sec)"),
    suggestedProductionMode: String(evidence.suggestedProductionMode ?? "Autonomous Draft"),
    status,
    originalFilm: (evidence.originalFilm && typeof (evidence.originalFilm as any).premise === "string" && typeof (evidence.originalFilm as any).genre === "string") ? evidence.originalFilm as ViralSpark["originalFilm"] : undefined,
    researchContext: (evidence.researchContext as ViralSpark["researchContext"]) || undefined,
    createdAt: row.created_at || undefined,
    firstSeenAt: typeof evidence.firstSeenAt === "string" ? evidence.firstSeenAt : undefined,
    suggestedScript,
    narrativeScriptObj: narrativeScript,
    narrativeScript: narrativeScript,
    spoken_beats,
    opening_line,
    targetDurationSec,
    genericityScore: typeof evidence.genericityScore === "number" ? evidence.genericityScore : undefined,
    originalityScore: typeof evidence.originalityScore === "number" ? evidence.originalityScore : undefined,
    referenceContentOverlapScore: typeof evidence.referenceContentOverlapScore === "number" ? evidence.referenceContentOverlapScore : undefined,
    lastError: typeof evidence.lastError === "string" ? evidence.lastError : undefined,
  };
}

export function domainViralSparkToInsert(
  brandId: string,
  spark: ViralSpark,
  existingEvidence?: Record<string, unknown>
): Partial<ViralSparkRow> {
  const script = spark.narrativeScriptObj || spark.narrativeScript || (existingEvidence as any)?.narrativeScript;
  const suggestedScript = spark.suggestedScript || script?.fullSpokenScript || (existingEvidence as any)?.suggestedScript;
  const spoken_beats =
    spark.spoken_beats ||
    (script?.chapters ? script.chapters.map((c: any) => c.spoken).filter(Boolean) : undefined) ||
    (existingEvidence as any)?.spoken_beats;
  const opening_line =
    spark.opening_line ||
    script?.hook?.spoken ||
    spark.hook ||
    (existingEvidence as any)?.opening_line;
  const targetDurationSec =
    spark.targetDurationSec ||
    script?.targetDurationSec ||
    (existingEvidence as any)?.targetDurationSec;

  const mergedEvidence: Record<string, unknown> = {
    ...(existingEvidence || {}),
    platforms: spark.platformFit,
    hook: spark.hook,
    views: spark.views,
    velocity: spark.velocity,
    platformFit: spark.platformFit,
    brandFitScore: spark.brandFitScore,
    category: spark.category,
    timeWindow: spark.timeWindow,
    productionTime: spark.productionTime,
    angle: spark.angle,
    audienceEmotion: spark.audienceEmotion,
    expectedRetention: spark.expectedRetention,
    difficulty: spark.difficulty,
    suggestedFormat: spark.suggestedFormat,
    suggestedProductionMode: spark.suggestedProductionMode,
    status: spark.status || "draft",
    ...(spark.originalFilm ? { originalFilm: spark.originalFilm } : {}),
    researchContext: spark.researchContext,
    firstSeenAt: spark.firstSeenAt,
    createdAt: spark.createdAt || spark.firstSeenAt,
    ...(script ? { narrativeScript: script } : {}),
    ...(suggestedScript ? { suggestedScript } : {}),
    ...(spoken_beats ? { spoken_beats } : {}),
    ...(opening_line ? { opening_line } : {}),
    ...(targetDurationSec ? { targetDurationSec } : {}),
    ...(spark.genericityScore !== undefined ? { genericityScore: spark.genericityScore } : {}),
    ...(spark.originalityScore !== undefined ? { originalityScore: spark.originalityScore } : {}),
    ...(spark.referenceContentOverlapScore !== undefined ? { referenceContentOverlapScore: spark.referenceContentOverlapScore } : {}),
    ...(spark.lastError ? { lastError: spark.lastError } : {}),
  };

  return {
    brand_id: brandId,
    title: spark.title,
    opportunity: spark.hook,
    why_now: spark.whyNow,
    audience_fit: spark.platformFit,
    brand_fit: String(spark.brandFitScore),
    hook_potential: spark.hook,
    confidence: String(spark.brandFitScore),
    risk: spark.riskLevel,
    expected_outcome: spark.views,
    evidence: mergedEvidence as Json,
    status: spark.status === "ready" ? "ready" : "draft",
  };
}

function uiProductionModeToDb(mode: ProductionMode): DbProductionMode {
  if (mode === "express") return "narrator";
  if (mode === "deep") return "cinematic";
  return "hybrid";
}

function dbProductionModeToUi(mode: DbProductionMode): ProductionMode {
  if (mode === "narrator") return "express";
  if (mode === "cinematic") return "deep";
  return "standard";
}

export function productionRowToDomain(row: ProductionRow): Production {
  const brief = (row.brief && typeof row.brief === "object" && !Array.isArray(row.brief)
    ? row.brief
    : {}) as Record<string, unknown>;
  const briefObj = (brief.briefObject && typeof brief.briefObject === "object" && !Array.isArray(brief.briefObject)
    ? brief.briefObject
    : {}) as Record<string, unknown>;

  const scenes = Array.isArray(brief.scenes)
    ? (brief.scenes as Production["scenes"])
    : Array.isArray(briefObj.storyboard)
    ? (briefObj.storyboard as Production["scenes"])
    : [];

  const formats = Array.isArray(brief.formats)
    ? (brief.formats as string[])
    : ["Short-form"];

  const statusMap: Record<string, Production["status"]> = {
    drafting: "Drafting",
    ready_for_review: "Ready for Review",
    approved: "Approved",
    needs_edit: "Needs Edit",
    published: "Published",
    failed: "Failed",
  };

  const audioUrl =
    typeof brief.audioUrl === "string" && brief.audioUrl
      ? brief.audioUrl
      : typeof briefObj.audioUrl === "string" && briefObj.audioUrl
      ? briefObj.audioUrl
      : undefined;

  const videoUrl =
    typeof brief.videoUrl === "string" && brief.videoUrl
      ? brief.videoUrl
      : typeof briefObj.videoUrl === "string" && briefObj.videoUrl
      ? briefObj.videoUrl
      : undefined;

  const storyboardGridUrl =
    typeof brief.storyboardGridUrl === "string" && brief.storyboardGridUrl
      ? brief.storyboardGridUrl
      : typeof briefObj.storyboardGridUrl === "string" && briefObj.storyboardGridUrl
      ? briefObj.storyboardGridUrl
      : (briefObj.generatedAssets as any)?.storyboardGridUrl;

  // Extract canonical generation progress snapshot (brief.generationProgress is canonical)
  const rawProgress =
    (brief.generationProgress as any) ||
    (briefObj.generationProgress as any) ||
    (briefObj.generatedAssets && (briefObj.generatedAssets as any).generationProgress) ||
    ((row.reasoning && typeof row.reasoning === "object") ? (row.reasoning as any).generationProgress : undefined);

  let generationProgress: import("../../domain/types").GenerationProgress | undefined = undefined;
  if (rawProgress && typeof rawProgress === "object") {
    generationProgress = {
      percent: typeof rawProgress.percent === "number" ? rawProgress.percent : 0,
      stage: String(rawProgress.stage || "Drafting"),
      stages: Array.isArray(rawProgress.stages) ? rawProgress.stages : [],
      message: typeof rawProgress.message === "string" ? rawProgress.message : undefined,
      updatedAt: typeof rawProgress.updatedAt === "string" ? rawProgress.updatedAt : undefined,
      partialAssets: rawProgress.partialAssets || {
        voiceUrl: audioUrl,
        videoUrl: videoUrl,
        storyboard: scenes,
      },
    };
  }

  // Hoist provider/pipeline errors so Review UI can show them (not only character-sheet copy).
  const lastError =
    (typeof (briefObj as any).lastError === "string" && (briefObj as any).lastError) ||
    (typeof generationProgress?.partialAssets?.lastError === "string" &&
      generationProgress.partialAssets.lastError) ||
    (generationProgress?.stage &&
    String(generationProgress.stage).toLowerCase() === "failed" &&
    typeof generationProgress.message === "string"
      ? generationProgress.message
      : undefined) ||
    undefined;

  // isGeneratingAssets: true ONLY IF progress exists, percent < 100, stage not Complete/Cancelled/Failed, and updatedAt is recent (last 45 mins)
  let isGeneratingAssets = false;
  if (generationProgress) {
    const stageLower = (generationProgress.stage || "").toLowerCase();
    const percent = generationProgress.percent || 0;
    const hasFailedStage = (generationProgress.stages || []).some((s: any) => s?.status === "failed");
    const isFinished =
      stageLower === "complete" ||
      stageLower === "failed" ||
      stageLower === "cancelled" ||
      percent >= 100 ||
      // If a critical stage failed and overall stage is past video, do not keep spinner forever
      (hasFailedStage && (stageLower === "thumbnails" || stageLower === "captions" || stageLower === "saving" || stageLower === "failed"));
    const updatedAtTime = generationProgress.updatedAt ? new Date(generationProgress.updatedAt).getTime() : 0;
    const isRecent = !updatedAtTime || Date.now() - updatedAtTime < 45 * 60 * 1000;
    isGeneratingAssets = !isFinished && isRecent && !lastError;
  }

  const rowAssets = (row.assets && typeof row.assets === "object" && !Array.isArray(row.assets)
    ? row.assets
    : {}) as Record<string, any>;

  const generatedAssets = {
    ...rowAssets,
    ...((brief.generatedAssets && typeof brief.generatedAssets === "object") ? (brief.generatedAssets as any) : {}),
    ...((briefObj.generatedAssets && typeof briefObj.generatedAssets === "object") ? (briefObj.generatedAssets as any) : {}),
  };

  const propSheets = (generatedAssets.propSheets || rowAssets.propSheets || {}) as Record<string, string>;
  const locationPlates = (generatedAssets.locationPlates || rowAssets.locationPlates || {}) as Record<string, string>;
  const wardrobeSheets = (generatedAssets.wardrobeSheets || rowAssets.wardrobeSheets || {}) as Record<string, string>;

  const resolvedGeneratedAssets = {
    ...generatedAssets,
    propSheets,
    locationPlates,
    wardrobeSheets,
  };

  const scriptCandidate =
    (briefObj.narrativeScript as any) ||
    (brief.narrativeScript as any) ||
    (briefObj as any)?.narrativeScriptObj ||
    (brief as any)?.narrativeScriptObj;

  const baseBriefObj = Object.keys(briefObj).length > 0 ? briefObj : brief;
  const mergedBrief: import("../../domain/types").ProductionBrief | undefined =
    baseBriefObj.title || baseBriefObj.hook || Object.keys(baseBriefObj).length > 0
      ? {
          ...(baseBriefObj as any),
          audioUrl: audioUrl || (baseBriefObj as any).audioUrl,
          videoUrl: videoUrl || (baseBriefObj as any).videoUrl,
          storyboardGridUrl: storyboardGridUrl || (baseBriefObj as any).storyboardGridUrl,
          generationProgress: generationProgress || (baseBriefObj as any).generationProgress,
          lastError: lastError || (baseBriefObj as any).lastError,
          narrativeScript: scriptCandidate || (baseBriefObj as any).narrativeScript,
          generatedAssets: {
            ...((baseBriefObj as any).generatedAssets || {}),
            ...resolvedGeneratedAssets,
          },
        }
      : undefined;

  return {
    id: row.id,
    title: row.title,
    sparkId: row.viral_spark_id ?? undefined,
    status: statusMap[row.status || ""] || (row.status as Production["status"]) || "Drafting",
    mode: dbProductionModeToUi(row.production_mode),
    dateCreated: (row.created_at || "").slice(0, 10),
    aspectRatio: String(brief.aspectRatio ?? "9:16"),
    formats,
    scenes,
    audioUrl,
    videoUrl,
    brief: mergedBrief,
    generatedAssets: (mergedBrief?.generatedAssets as any) || resolvedGeneratedAssets,
    generationProgress,
    isGeneratingAssets,
    lastError,
    reasoning: (row.reasoning && typeof row.reasoning === "object" && !Array.isArray(row.reasoning)) ? (row.reasoning as any) : {},
  };
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value?: string | null): boolean {
  return Boolean(value && UUID_RE.test(value));
}

export function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function domainProductionToInsert(
  brandId: string,
  production: Production,
): Partial<ProductionRow> {
  const statusMap: Record<string, string> = {
    Drafting: "drafting",
    "Ready for Review": "ready_for_review",
    Approved: "approved",
    "Needs Edit": "needs_edit",
    Published: "published",
    Failed: "failed",
  };
  const genProg = production.generationProgress || production.brief?.generationProgress || production.brief?.generatedAssets?.generationProgress;
  const audioUrl = sanitizePersistedMediaUrl(production.audioUrl || production.brief?.audioUrl);
  const videoUrl = sanitizePersistedMediaUrl(production.videoUrl || production.brief?.videoUrl);
  const storyboardGridUrl = sanitizePersistedMediaUrl(
    production.brief?.storyboardGridUrl || production.brief?.generatedAssets?.storyboardGridUrl
  );
  const videoStoragePath =
    production.videoStoragePath ||
    production.brief?.video_storage_path ||
    extractSparkStoragePath(videoUrl);

  const briefObject = production.brief
    ? {
        ...production.brief,
        audioUrl,
        videoUrl,
        storyboardGridUrl,
        generationProgress: genProg,
        video_storage_path: videoStoragePath,
        storyboard: Array.isArray(production.brief.storyboard)
          ? production.brief.storyboard.map((s) => ({
              ...s,
              videoUrl: sanitizePersistedMediaUrl(s.videoUrl),
            }))
          : production.brief.storyboard,
      }
    : undefined;

  const row: Partial<ProductionRow> = {
    brand_id: brandId,
    viral_spark_id: isUuid(production.sparkId) ? production.sparkId! : null,
    title: production.title,
    production_mode: uiProductionModeToDb(production.mode),
    status: statusMap[production.status] || production.status,
    brief: {
      aspectRatio: production.aspectRatio,
      formats: production.formats,
      scenes: Array.isArray(production.scenes)
        ? production.scenes.map((s) => ({
            ...s,
            videoUrl: sanitizePersistedMediaUrl(s.videoUrl),
          }))
        : production.scenes,
      sparkId: production.sparkId,
      audioUrl,
      videoUrl,
      storyboardGridUrl,
      generationProgress: genProg,
      video_storage_path: videoStoragePath,
      briefObject: briefObject ? {
        ...briefObject,
        ...(production.brief?.narrativeScript || (production as any).narrativeScript ? {
          narrativeScript: production.brief?.narrativeScript || (production as any).narrativeScript,
        } : {}),
      } : undefined,
      ...(production.brief?.narrativeScript || (production as any).narrativeScript
        ? { narrativeScript: production.brief?.narrativeScript || (production as any).narrativeScript }
        : {}),
    } as unknown as Json,
    assets: {
      ...((production.brief?.generatedAssets as any) || {}),
      video_url: videoUrl || null,
      audio_url: audioUrl || null,
      storyboard_grid_url: storyboardGridUrl || null,
      video_storage_path: videoStoragePath || null,
    } as any,
    reasoning: (production.reasoning || {}) as Json,
  };

  if (isUuid(production.id)) {
    (row as any).id = production.id;
  }

  return row;
}

export function reviewRowToDomain(row: ReviewItemRow): ReviewItem {
  const reasoning = (row.reasoning && typeof row.reasoning === "object" && !Array.isArray(row.reasoning)
    ? row.reasoning
    : {}) as Record<string, unknown>;
  const statusMap: Record<string, ReviewItem["status"]> = {
    pending: "Pending Review",
    pending_review: "Pending Review",
    approved: "Approved",
    needs_edit: "Needs Edit",
  };

  const brief = (reasoning.brief as any) || undefined;
  const videoUrl = sanitizePersistedMediaUrl(
    typeof reasoning.videoUrl === "string" && reasoning.videoUrl ? reasoning.videoUrl : brief?.videoUrl
  );
  const audioUrl = sanitizePersistedMediaUrl(
    typeof reasoning.audioUrl === "string" && reasoning.audioUrl ? reasoning.audioUrl : brief?.audioUrl
  );

  return {
    id: row.id,
    productionId: row.production_id,
    title: String(reasoning.title ?? "Review item"),
    account: String(reasoning.account ?? "YouTube"),
    series: String(reasoning.series ?? "Series"),
    status: statusMap[row.status || ""] || "Pending Review",
    dateCreated: (row.created_at || "").slice(0, 10),
    scriptSnippet: String(reasoning.scriptSnippet ?? row.notes ?? ""),
    conceptText: String(reasoning.conceptText ?? ""),
    openingMoment: String(reasoning.openingMoment ?? ""),
    qualityCheck: {
      brandSafety: "Passed",
      policyCheck: "Passed",
      technicalCheck: "Passed",
    },
    brief,
    whyThisWorks: typeof reasoning.whyThisWorks === "string" ? reasoning.whyThisWorks : undefined,
    videoUrl,
    audioUrl,
  };
}

export function domainReviewToInsert(
  brandId: string,
  item: ReviewItem,
): Partial<ReviewItemRow> {
  const statusMap: Record<ReviewItem["status"], string> = {
    "Pending Review": "pending",
    Approved: "approved",
    "Needs Edit": "needs_edit",
  };
  const row: Partial<ReviewItemRow> = {
    brand_id: brandId,
    production_id: item.productionId,
    status: statusMap[item.status] || "pending",
    decision: null,
    notes: item.scriptSnippet,
    reasoning: {
      title: item.title,
      account: item.account,
      series: item.series,
      scriptSnippet: item.scriptSnippet,
      conceptText: item.conceptText,
      openingMoment: item.openingMoment,
      brief: item.brief,
      whyThisWorks: item.whyThisWorks,
      videoUrl: sanitizePersistedMediaUrl(item.videoUrl),
      audioUrl: sanitizePersistedMediaUrl(item.audioUrl),
    } as Json,
  };

  if (isUuid(item.id)) {
    (row as any).id = item.id;
  }

  return row;
}

export function publishJobRowToDomain(row: PublishJobRow): PublishJob {
  const meta = (row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
    ? row.metadata
    : {}) as Record<string, unknown>;
  const statusMap: Record<string, PublishJob["status"]> = {
    scheduled: "Scheduled",
    export_ready: "Export Ready",
    published: "Published",
    failed: "Failed",
    needs_review: "Needs Review",
  };
  return {
    id: row.id,
    productionId: row.production_id,
    title: String(meta.title ?? "Publish job"),
    platform: row.platform ?? String(meta.platform ?? "YouTube"),
    scheduledTime: row.scheduled_for
      ? new Date(row.scheduled_for).toLocaleString()
      : String(meta.scheduledTime ?? "—"),
    status: statusMap[row.status || ""] || "Scheduled",
    postUrl: typeof meta.postUrl === "string" ? meta.postUrl : undefined,
    platformPostId: typeof meta.platformPostId === "string" ? meta.platformPostId : undefined,
    accountId: typeof meta.accountId === "string" ? meta.accountId : undefined,
    publishedAt: typeof meta.publishedAt === "string" ? meta.publishedAt : undefined,
  };
}

export function domainPublishJobToInsert(
  brandId: string,
  job: PublishJob,
): Partial<PublishJobRow> {
  const statusMap: Record<PublishJob["status"], string> = {
    Scheduled: "scheduled",
    "Export Ready": "export_ready",
    Published: "published",
    Failed: "failed",
    "Needs Review": "needs_review",
  };
  return {
    brand_id: brandId,
    production_id: job.productionId,
    platform: job.platform,
    status: statusMap[job.status] || "scheduled",
    caption: null,
    metadata: {
      title: job.title,
      platform: job.platform,
      scheduledTime: job.scheduledTime,
      ...(job.postUrl ? { postUrl: job.postUrl } : {}),
      ...(job.platformPostId ? { platformPostId: job.platformPostId } : {}),
      ...(job.accountId ? { accountId: job.accountId } : {}),
      ...(job.publishedAt ? { publishedAt: job.publishedAt } : {}),
    } as Json,
  };
}

export function accountRowToDomain(row: any): Account {
  const statusRaw = String(row.status || "").toLowerCase();
  const perms = (row.permissions && typeof row.permissions === "object" && !Array.isArray(row.permissions))
    ? row.permissions
    : {};
  const isConnected = statusRaw === "connected" || statusRaw === "active" || row.connected === true;
  const isNeedsReconnect = statusRaw === "needs_reconnect" || statusRaw === "expired" || statusRaw === "permission lost" || statusRaw === "reconnect_required";
  const pKey = normalizePlatformKey(row.platform || "");
  const expiresAtSec = typeof perms.expires_at === "number" ? perms.expires_at : undefined;

  return {
    platform: pKey,
    handle: normalizeHandle(row.handle || row.username || row.display_name || ""),
    displayName: row.display_name || normalizeHandle(row.handle) || pKey,
    status: isConnected ? "connected" : isNeedsReconnect ? "needs_reconnect" : "disconnected",
    posts: 0,
    accessToken: perms.access_token || undefined,
    refreshToken: perms.refresh_token || undefined,
    expiresAt: expiresAtSec ? expiresAtSec * 1000 : undefined,
    channelId: perms.platform_user_id || undefined,
    avatar: perms.avatar || undefined,
  } as any;
}

export function analyticsRowToDomain(row: AnalyticsSnapshotRow): AnalyticsInsight {
  const metrics = (row.metrics && typeof row.metrics === "object" && !Array.isArray(row.metrics)
    ? row.metrics
    : {}) as Record<string, unknown>;
  return {
    id: row.id,
    title: row.insight || "Insight",
    description: row.recommendation || "",
    metric: String(metrics.metric ?? "—"),
    change: String(metrics.change ?? "—"),
    type: (metrics.type as AnalyticsInsight["type"]) || "learning",
    bestHook: String(metrics.bestHook ?? ""),
    bestFormat: String(metrics.bestFormat ?? ""),
    bestPlatformFit: String(metrics.bestPlatformFit ?? row.platform ?? ""),
  };
}
