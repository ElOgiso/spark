import type { VisualGenreSetting } from "./visualGenre";

export type ContentFormat = "faceless" | "host" | "story" | "anime";

export type {
  VisualGenreId,
  VisualGenreSetting,
  VisualGenreOption,
} from "./visualGenre";
export {
  VISUAL_GENRE_OPTIONS,
  PRIMARY_VISUAL_GENRE_IDS,
  resolveVisualGenre,
  defaultVisualGenreForContentFormat,
} from "./visualGenre";

export interface Brand {
  id?: string;
  name: string;
  niche: string;
  archetype: string;
  purpose: string;
  country?: string;
  language?: string;
  website?: string;
  contentFormat?: ContentFormat;
  contentPillars: { label: string; active: boolean }[];
  audience: {
    primary: string;
    painPoints: string[];
    desires: string[];
  };
  tone: { label: string; active: boolean }[];
  style?: { label: string; active: boolean }[];
  // Future backend and automation configuration fields
  automation_mode?: AutomationMode;
  productionMode?: string;
  locationPlateUrl?: string | null;
  formatSettings?: ProductionFormatSettings;
  settings?: Record<string, any>;
  /** Cloud source of truth for Production Generation ON/OFF (brand.settings). */
  productionGenerationEnabled?: boolean;
  creditSettings?: GenerationCreditSettings;
  review_required?: boolean;
  publish_requires_approval?: boolean;
  autonomous_publishing_enabled?: boolean;
  sensitive_content_rules?: string[];
  account_specific_rules?: Record<string, any>;
  platform_specific_permissions?: Record<string, any>;
  researchSources?: any[];
}

export interface Character {
  id?: string;
  brandId?: string;
  name: string;
  role: string;
  style: string;
  traits: string[];
  avatarUrl?: string | null;
  imageUrl?: string | null;
  characterSheetUrl?: string | null;
  voice: {
    name: string;
    language: string;
    tone: string;
    locked: boolean;
    voiceId?: string;
    description?: string;
    gender?: string;
    previewUrl?: string;
  };
}

export type AutomationMode = "manual" | "balanced" | "autonomous";
export type ProductionMode = "express" | "standard" | "deep" | "narrator" | "hybrid" | "cinematic" | "Narrator" | "Hybrid" | "Cinematic";

export interface Account {
  platform: string;
  handle: string;
  status: "connected" | "needs_reconnect" | "disconnected";
  posts: number;
}

export interface StructuredSourceContent {
  sourceType: "youtube" | "video" | "image" | "audio" | "article" | "general" | string;
  sourceUrl?: string;
  youtubeUrl?: string;
  title?: string;
  durationSec?: number;
  transcript?: string;
  frames?: string[];
  mediaReference?: string;
  understandingProvider?: string;
  confidence?: number;
}

export interface StructuredResearchContext {
  sourceName?: string;
  platform?: string;
  sourceUrl?: string;
  youtubeUrl?: string;
  sourceType?: "youtube" | "video" | "image" | "audio" | "article" | "general" | string;
  title?: string;
  durationSec?: number;
  transcript?: string;
  frames?: string[];
  mediaReference?: string;
  understandingProvider?: string;
  confidence?: number;
  sourceContent?: StructuredSourceContent;
  hookPattern?: string;
  titlePattern?: string;
  format?: string;
  ctaStyle?: string;
  nicheLanguage?: string[];
  viralReasons?: string[];
  retentionSignals?: string[];
  provenStructure?: string;
  spokenBeats?: string[];
  visualActions?: string[];
  ctaLine?: string;
  watchedVideoKey?: string;
  openingLine?: string;
}

export interface OriginalFilmRequest { genre: string; premise: string; medium?: "live_action" | "animation" | "mixed_media"; kind?: "fiction" | "documentary"; }
export interface ViralSpark {
  originalFilm?: OriginalFilmRequest;
  id: string;
  title: string;
  hook: string;
  views: string;
  velocity: string;
  platformFit: string;
  brandFitScore: number;
  category: "hot" | "rising" | "niche";
  timeWindow: string;
  productionTime: string;
  whyNow: string;
  angle: string;
  audienceEmotion: string;
  expectedRetention: string;
  difficulty: string;
  riskLevel: "Low" | "Medium" | "High";
  suggestedFormat: string;
  suggestedProductionMode: string;
  suggestedMode?: "express" | "standard" | "deep";
  origin?: "TREND" | "SOURCE" | "HYBRID";
  sourceId?: string;
  fingerprint?: string;
  firstSeenAt?: string;
  lastSeenAt?: string;
  lastSyncedAt?: string;
  syncCount?: number;
  researchContext?: StructuredResearchContext;
  hook_formula?: string;
  opening_line?: string;
  spoken_beats?: string[];
  visual_actions?: string[];
  cta_line?: string;
  /**
   * Production readiness. Research auto-prepares spoken hooks at birth via
   * `ensureViralSparkProductionReady`; Create re-ensures as a safety net.
   * `draft` is transitional only if auto-prepare fails.
   */
  status?: "draft" | "ready";
  createdAt?: string;
  format?: string;
  seriesContext?: any;
  confidence?: number;
  estimatedViews?: string;
  whyItWorks?: string;
  suggestedScript?: string;
  narrativeScriptObj?: NarrativeScript;
  narrativeScript?: NarrativeScript;
  sourceContent?: StructuredSourceContent;
  youtubeUrl?: string;
  sourceUrl?: string;
  genericityScore?: number;
  originalityScore?: number;
  referenceContentOverlapScore?: number;
  lastError?: string;
  mustNotCopy?: string[];
  targetDurationSec?: number;
}

export type SceneStatus = "pending" | "generating" | "ready" | "needs_edit" | "approved" | "failed";

export interface ProductionScene {
  scene: number;
  duration: string;
  shotList: string;
  cameraDirection: string;
  transitions: string;
  onScreenText: string;
  pacing: string;
  scriptSnippet: string;
  spokenLines?: string;
  audio?: "vo" | "talent";
  valueJob?: "hook" | "problem" | "context" | "proof" | "example" | "myth_bust" | "payoff" | "cta" | string;
  visualDescription: string;
  startState?: string;
  endState?: string;
  primaryChange?: string;
  mediaUrl?: string;
  thumbnailUrl?: string;
  image?: string;
  videoUrl?: string;

  id?: string;
  /** Stable SceneSpec.id when generated from ProductionSpec */
  sceneId?: string;
  /** Stable ShotSpec.id when generated from ProductionSpec */
  shotId?: string;
  /** Optional GenerationTask.id for this panel's primary media task */
  generationTaskId?: string;
  productionId?: string;
  brandId?: string;
  index?: number;
  durationSec?: number;
  action?: string;
  camera?: string;
  scriptBeat?: string;
  keyframeImageUrl?: string;
  lastFrameUrl?: string;
  subject?: "main" | "support" | "set" | "insert" | string;
  subjectType?: "main" | "support" | "set" | "insert" | string;
  motionLock?: any;
  physicalAction?: string;
  status?: SceneStatus;
  editNotes?: string;
  lastError?: string;
  sourceImageAssetId?: string;
  stillAssetId?: string;
  videoAssetId?: string;
  assetIds?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface GenerationProgressStage {
  id: string;
  label: string;
  status: "pending" | "active" | "done" | "failed" | "skipped";
}

export interface GenerationProgress {
  percent: number;
  stage: string;
  stages: GenerationProgressStage[];
  message?: string;
  updatedAt?: string;
  partialAssets?: {
    storyboard?: ProductionScene[];
    thumbnails?: { id: string; variant: string; concept: string; image?: string; url?: string }[];
    voiceUrl?: string;
    videoUrl?: string;
    lastError?: string;
  };
}

export type OfferType = "link" | "product" | "course";

export interface Offer {
  id: string;
  type: OfferType;
  title: string;
  url: string;
  priceLabel?: string;       // display only e.g. "₦15,000" | "Free" | "$49"
  description?: string;      // short CTA support text
  active: boolean;
  isDefault?: boolean;       // at most one default active offer recommended
  createdAt?: string;
  updatedAt?: string;
}

export type BeatSubject = "main" | "support" | "insert" | "set";

export interface ProductionBriefBeat {
  timecode: string;
  valueJob: "hook" | "problem" | "context" | "proof" | "example" | "myth_bust" | "payoff" | "cta" | string;
  spokenLines: string;
  onScreenText: string;
  cameraDirection?: string;
  physicalAction?: string;
  startState?: string;
  endState?: string;
  audio?: "vo" | "talent";
  subject?: BeatSubject | string;
  subjectType?: BeatSubject | string;
  durationSec?: number;
}

export interface ProductionBrief {
  originalFilmMediaReady?: false;
  originalFilmScreenplay?: import("../services/production/originalFilmScreenplay").OriginalFilmScreenplay;
    narrativeScript?: NarrativeScript;
  title: string;
  productionMode: string;
  hook: string;
  scriptOutline: string;
  beats?: ProductionBriefBeat[];
  spokenCta?: string;
  onScreenCta?: string;
  visualDirection: string;
  caption: string;
  platformRecommendation: string;
  whyThisWorks: string;
  /** Structured viral research carried onto the brief so still/motion prompts can generate on-concept visuals. */
  researchContext?: StructuredResearchContext;
  /** Structured source media context (YouTube URL, raw media, transcripts, frames) */
  sourceContent?: StructuredSourceContent;
  youtubeUrl?: string;
  /** Provenance of the script content: real model output vs. the deterministic template safety-net. */
  contentSource?: "ai" | "template-fallback";
  brandFitScore: number;
  genericityScore?: number;
  originalityScore?: number;
  referenceContentOverlapScore?: number;
  suggestedDuration: string;
  targetDurationSec?: number;
  formatSettings?: ProductionFormatSettings;
  storyboard?: ProductionScene[];
  storyboardGridUrl?: string;
  takeGrids?: string[];
  audioUrl?: string;
  videoUrl?: string;
  playablePreviewUrl?: string;
  canonicalMasterUrl?: string;
  assemblyStatus?: "assembly_pending" | "assembly_complete" | "assembly_failed";
  assemblyError?: string;
  video_storage_path?: string;
  thumbnailUrl?: string;
  lastError?: string;
  generationProgress?: GenerationProgress;
  offerCta?: {
    id?: string;
    type?: OfferType;
    title: string;
    url: string;
    priceLabel?: string;
    description?: string;
  };
  generatedAssets?: {
    storyboardGridUrl?: string;
    takeGrids?: string[];
    sceneClips?: string[];
    thumbnails?: { id: string; concept: string; variant: string; url?: string; image?: string }[];
    thumbnailUrls?: string[];
    voiceoverUrl?: string;
    generatedFrames?: string[];
    generatedVideos?: string[];
    generatedAudio?: string[];
    generationProgress?: GenerationProgress;
    generationMetadata?: {
      renderStartedAt?: string;
      renderCompletedAt?: string;
      providerUsed?: string;
      generationStatus?: string;
      lastError?: string;
    };
    propSheets?: Record<string, string>;
    locationPlates?: Record<string, string>;
    wardrobeSheets?: Record<string, string>;
  };
  /** Preproduction Asset Bible defining required entity @tags and sheet kinds */
  assetBible?: import("../services/production/preproduction/assetBibleFromBrief").AssetBibleEntry[];
}

export interface Production {
  id: string;
  brandId?: string;
  title: string;
  sparkId?: string;
  status:
    | "Drafting"
    | "Generating"
    | "Ready for Review"
    | "Approved"
    | "Needs Edit"
    | "Published"
    | "Failed"
    | "Cancelled";
  mode: ProductionMode;
  productionMode?: string;
  dateCreated: string;
  aspectRatio: string;
  formats: string[];
  targetDurationSec?: number;
  formatSettings?: ProductionFormatSettings;
  scenes: { scene: number; description: string; duration: string; image?: string; videoUrl?: string }[];
  productionScenes?: ProductionScene[];
  reasoning?: any;
  brief?: ProductionBrief;
  audioUrl?: string;
  videoUrl?: string;
  playablePreviewUrl?: string;
  canonicalMasterUrl?: string;
  assemblyStatus?: "assembly_pending" | "assembly_complete" | "assembly_failed";
  assemblyError?: string;
  /** Durable Spark object key: brands/{brandId}/{productionId}/video/... */
  videoStoragePath?: string;
  storyboardGridUrl?: string;
  thumbnailUrl?: string;
  isGeneratingAssets?: boolean;
  generationProgress?: GenerationProgress;
  lastError?: string;
  generatedAssets?: ProductionBrief["generatedAssets"];
  /** Preproduction Asset Bible defining required entity @tags and sheet kinds */
  assetBible?: import("../services/production/preproduction/assetBibleFromBrief").AssetBibleEntry[];
  /** Series linkage and persistent episode canon */
  seriesId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  canonState?: StoryCanon;
}

export interface EpisodeChronologyEntry {
  episodeNumber: number;
  title: string;
  summary: string;
  endingState: string;
  productionId?: string;
  unresolvedHooks?: string[];
  keyAssetUrls?: string[];
  completedAt: string;
}

export interface StoryCanon {
  seriesId?: string;
  establishedFacts?: string[];
  characterRelationships?: Record<string, string>;
  worldState: string;
  worldRules?: string[];
  establishedLocations?: Array<{ name: string; description: string; plateUrl?: string }>;
  keyProps?: Array<{ name: string; description: string }>;
  unresolvedPlotThreads: string[];
  episodeChronology: EpisodeChronologyEntry[];
}

export interface ProductionSeries {
  id: string;
  brandId?: string;
  title: string;
  productionType?: "serialized_narrative" | "episodic_show" | "standalone" | "talking_head" | "documentary" | "music_video";
  format?: string;
  medium?: "animation" | "live_action" | "mixed_media" | "graphic_novel";
  genre?: string;
  cadence?: "daily" | "weekly" | "biweekly" | "monthly" | "standalone";
  releaseCadence?: "daily" | "weekly" | "biweekly" | "monthly" | "standalone";
  logline?: string;
  totalEpisodesPlanned?: number;
  currentSeason?: number;
  currentEpisode: number;
  targetEpisodeCount?: number;
  recurringCharacters?: string[];
  characters?: Array<{
    name: string;
    role: string;
    description: string;
    characterSheetUrl?: string;
    status: string;
  }>;
  storyCanon: StoryCanon;
  createdAt: string;
  updatedAt: string;
}


export interface QualityCheck {
  brandSafety: "Passed" | "Warning" | "Failed";
  policyCheck: "Passed" | "Warning" | "Failed";
  technicalCheck: "Passed" | "Warning" | "Failed";
}

export interface ReviewItem {
  id: string;
  productionId: string;
  title: string;
  account: string;
  series: string;
  seriesId?: string;
  episodeNumber?: number;
  status: "Pending Review" | "Approved" | "Needs Edit";
  dateCreated: string;
  scriptSnippet: string;
  conceptText: string;
  openingMoment: string;
  qualityCheck: QualityCheck;
  brief?: ProductionBrief;
  whyThisWorks?: string;
  videoUrl?: string;
  audioUrl?: string;
  lastError?: string;
}

export interface PublishJob {
  id: string;
  productionId: string;
  title: string;
  platform: string;
  scheduledTime: string;
  status: "Scheduled" | "Export Ready" | "Published" | "Failed" | "Needs Review";
  /** Verified destination receipt. Old status-only rows must not enter the feed. */
  postUrl?: string;
  platformPostId?: string;
  accountId?: string;
  publishedAt?: string;
}

export interface ExportPackage {
  id: string;
  productionId: string;
  title: string;
  size: string;
  formats: string[];
  readyAt: string;
}

export interface AnalyticsInsight {
  id: string;
  title: string;
  description: string;
  metric: string;
  change: string;
  type: "worked" | "failed" | "learning";
  bestHook: string;
  bestFormat: string;
  bestPlatformFit: string;
}

export interface MemoryItem {
  id: string;
  type: "learned" | "rule";
  text: string;
  dateAdded: string;
  category?: "Character" | "Voice" | "Brand" | "Niche" | "Audio" | "Winning hooks" | "Winning thumbnails" | "Audience preferences" | "Failures" | "Publishing behavior";
  pinned?: boolean;
  archived?: boolean;
  fingerprint?: string;
  firstSeenAt?: string;
  lastSeenAt?: string;
  syncCount?: number;
  createdAt?: string;
}

export interface ProductionAsset {
  id: string;
  brandId?: string;
  productionId: string;
  /** Optional Phase 4 association with generation task / shot */
  taskId?: string;
  sceneId?: string;
  shotId?: string;
  assetType: "image" | "frame" | "storyboard" | "video" | "audio" | "thumbnail";
  provider?: string;
  storageBucket?: string;
  storagePath?: string;
  publicUrl?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  expiresAt?: string;
  mimeType?: string;
  duration?: string;
  generationPrompt?: string;
  generationSettings?: Record<string, any>;
  status: "completed" | "failed" | "pending";
  createdAt?: string;
  /** Optional Phase 4 reference/asset intelligence fields (backward compatible). */
  role?: string;
  masterRef?: string;
  version?: number;
  variant?: string;
  parentAssetId?: string;
  authority?: string;
  lifecycle?: string;
  fingerprint?: string;
}

export interface Asset {
  id: string;
  name: string;
  type: "video" | "audio" | "image" | "document";
  size: string;
  url: string;
}

export interface AutomationSettings {
  id: string;
  brandId: string;
  automationMode: AutomationMode;
  reviewRequired: boolean;
  publishRequiresApproval: boolean;
  autonomousPublishingEnabled: boolean;
  sensitiveContentRules: string[];
  accountSpecificRules: Record<string, any>;
  platformSpecificPermissions: Record<string, any>;
}

export interface AuditLog {
  id: string;
  userId?: string;
  brandId?: string;
  action: string;
  details: Record<string, any>;
  ipAddress?: string;
  createdAt: string;
}

export type ResearchPatternType =
  | "Hook"
  | "Story Structure"
  | "Visual Style"
  | "Thumbnail Pattern"
  | "Opening Pattern"
  | "Retention Pattern"
  | "Posting Cadence"
  | "CTA Pattern"
  | "Editing Pattern"
  | "Audio Pattern"
  | "Topic Cluster"
  | "Comment Trigger"
  | "Series Format"
  | "Emotion Pattern";

export interface VideoInsightSummary {
  id: string;
  sourceId: string;
  title: string;
  durationSec?: number;
  transcriptSnippet?: string;
  keyframeLabels?: string[];
  pacingScore?: number;
  createdAt: string;
}

export interface ResearchObservation {
  id: string;
  sourceId: string;
  platformPostId?: string;
  contentTitle?: string;
  contentUrl?: string;
  videoLengthSec?: number;
  hookText?: string;
  publishedAt?: string;
  metrics?: Record<string, any>;
  createdAt: string;
}

export interface SparkScoreBreakdown {
  totalScore: number;
  subScores: {
    hookStrength?: number;
    postingCadence?: number;
    topicConsistency?: number;
    audienceMatch?: number;
    engagementRatio?: number;
  };
  explanation: string[];
}

export interface RecentVideo {
  id: string;
  videoId?: string;
  title: string;
  url?: string;
  thumbnail?: string;
  publishedAt?: string;
  durationSec?: number;
  viewCount?: number | null;
  likeCount?: number | null;
  commentCount?: number | null;
  description?: string;
  tags?: string[];
  sparkScore?: number | null;
  sparkScoreBreakdown?: SparkScoreBreakdown;
  observations?: string[];
  observationsCategorized?: {
    hook?: string;
    format?: string;
    story?: string;
    thumbnail?: string;
    cta?: string;
    editing?: string;
  };
  hookText?: string;
  pacingText?: string;
  topicText?: string;
  whySelected?: string;
  hook_formula?: string;
  opening_line?: string;
  cta_line?: string;
  format?: string;
}

export interface CuratedContentItem {
  id: string;
  title: string;
  sparkScore: number | null;
  sparkScoreBreakdown?: SparkScoreBreakdown;
  reason: string;
  why: string[];
  url?: string;
  views?: string | null;
}

export interface PatternBreakdownScores {
  hooks: number;
  storytelling: number;
  editing: number;
  retention: number;
  postingConsistency: number;
}

export interface ConversationSession {
  id: string;
  workspaceId?: string;
  brandId: string;
  userId?: string;
  title: string;
  subtitle?: string;
  category?: "executive" | "research" | "production" | "general";
  isArchived?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ResearchSource {
  id: string;
  platform: "youtube" | "tiktok" | "instagram" | "x" | "facebook" | "linkedin";
  platformAccountId?: string;
  url: string;
  username: string;
  displayName: string;
  avatar?: string;
  banner?: string;
  followers?: number | null;
  videoCount?: number | null;
  totalViews?: number | null;
  metricsAvailability: "available" | "unavailable" | "restricted";
  verified?: boolean;
  description?: string;
  topics?: string[];
  language?: string;
  country?: string;
  creationDate?: string;
  lastSyncedAt?: string;
  status: "active" | "syncing" | "error" | "unavailable" | "needs_attention";
  videoInsights?: VideoInsightSummary[];
  observations?: ResearchObservation[];
  recentVideos?: RecentVideo[];
  topContent?: CuratedContentItem[];
  patternBreakdown?: PatternBreakdownScores;
  learnings?: string[];
  researchConfidence?: number | null; // 0.0 - 1.0, null if not enough data
  sourceType?: "channel" | "video";
  videoResearch?: VideoResearch;
  /** Per-source watch ledger: platform:videoId → watched once. Lives in research_sources.metadata. */
  watchLedger?: WatchLedgerEntry[];
  createdAt: string;
  updatedAt?: string;
}

export interface WatchLedgerEntry {
  watchedVideoKey: string;
  status: "watched" | "failed";
  fingerprint?: string;
  watchedAt: string;
}

export interface VideoResearch {
  videoId: string;
  platform: string;
  title: string;
  url: string;
  thumbnail?: string;
  durationSec?: number;
  creatorHandle?: string;
  creatorName?: string;
  viewCount?: number;
  likeCount?: number;
  commentCount?: number;
  publishedAt?: string;
  transcript?: string;
  metadata?: Record<string, any>;
  hookAnalysis: string;
  retentionAnalysis: string;
  pacingAnalysis: string;
  editingStyle: string;
  storytelling: string;
  visualStyle: string;
  emotionalPattern: string;
  thumbnailLanguage: string;
  CTAAnalysis: string;
  audienceSignals: string[];
  viralReasons: string[];
  strengths: string[];
  weaknesses: string[];
  sparkScore: number;
  confidence: number;
  /** Reusable production pattern — not a recap essay. */
  hook_formula?: string;
  opening_line?: string;
  spoken_beats?: string[];
  visual_actions?: string[];
  format?: string;
  duration_sec?: number;
  cta_line?: string;
  transcript_ok?: boolean;
  frames_ok?: boolean;
  accepted?: boolean;
  watchStatus?: "watched" | "failed";
}

/** Future Video Understanding Architecture Interface */
export interface VideoAnalysisRequest {
  videoId: string;
  sourceUrl: string;
  transcriptRequested?: boolean;
  keyframesRequested?: boolean;
  semanticRequested?: boolean;
}

export interface VideoAnalysisResult {
  videoId: string;
  transcriptSnippet?: string;
  keyframeLabels?: string[];
  semanticSummary?: string;
  analyzedAt?: string;
  status: "pending" | "completed" | "unsupported";
}

export interface VideoAnalysisProvider {
  analyzeVideo(request: VideoAnalysisRequest): Promise<VideoAnalysisResult>;
}

export interface ResearchPattern {
  id: string;
  sourceId: string;
  patternType: ResearchPatternType;
  confidence: number; // 0.0 - 1.0
  originWeight: number; // 0.0 - 1.0
  title: string;
  description: string;
  evidence: string;
  metrics?: Record<string, any>;
  createdAt: string;
  fingerprint?: string;
  firstSeenAt?: string;
  lastSeenAt?: string;
  lastSyncedAt?: string;
  syncCount?: number;
}

/** Phase 19A: Dynamic AI Model Routing & Orchestration Types */
export type AICapabilityType =
  | "Chat"
  | "Vision"
  | "Video Understanding"
  | "Reasoning"
  | "Tool Calling"
  | "Image Generation"
  | "Video Generation"
  | "Speech"
  | "Text To Speech"
  | "Embeddings"
  | "Transcription";

export type AIProviderId =
  | "auto"
  | "openai"
  | "gemini"
  | "claude"
  | "grok"
  | "elevenlabs"
  | "higgsfield"
  | "kling"
  | "seedance"
  | "luma"
  | "runway"
  | "spark_gpu"
  | "muse";

export type AIRoutingCategory =
  | "superSpark"
  | "research"
  | "videoUnderstanding"
  | "production"
  | "automation"
  | "executive"
  | "analytics"
  | "publishing"
  | "scheduling"
  | "memory"
  | "review"
  | "storyboardImages"
  | "videoGeneration"
  | "voice";

export type AIModelRoutingConfig = Record<AIRoutingCategory, AIProviderId>;
export type AIModelSelectionConfig = Partial<Record<AIRoutingCategory, string>>;

export interface AISettings {
  routing: AIModelRoutingConfig;
  models?: AIModelSelectionConfig;
  customApiKeys?: Record<string, string>;
  customBaseUrls?: Record<string, string>;
}

export interface GenerationCreditSettings {
  thumbnailCount: number;       // default 3, min 1, max 3
  keyframeCount: number;        // default 3, min 1, max 6
  shortsDurationSec: number;    // default 8, allowed [5, 8, 10, 15]
  cinematicDurationSec: number; // default 12, allowed [8, 12, 15, 20]
  maxVideoClips?: number;       // default = keyframeCount
}

export type CreditSettings = GenerationCreditSettings;

export const DEFAULT_CREDIT_SETTINGS: GenerationCreditSettings = {
  thumbnailCount: 3,
  keyframeCount: 3,
  shortsDurationSec: 8,
  cinematicDurationSec: 12,
  maxVideoClips: 3,
};

export type AspectMode = "landscape" | "portrait" | "dynamic";

export interface ProductionFormatSettings {
  aspectMode: AspectMode;
  targetDurationSec: number; // 15, 30, 60 (1m), 180 (3m), 300 (5m), 600 (10m), 900 (15m), 1200 (20m), 1800 (30m), 2700 (45m), 3600 (60m)
  contentFormat?: ContentFormat;
  /** Look tradition under format. `auto` infers from idea + format at production lock. */
  visualGenre?: VisualGenreSetting;
  /** Cinematic coverage/camera craft overlay — default on, does not force photoreal. */
  cinematicCraft?: boolean;
  /** When true or host default, locks set continuity across all scenes. When false, scenes are scene-directed. */
  singleLocation?: boolean;
  preferredVideoProvider?: AIProviderId;
  preferredVideoModel?: string;
}

export const DEFAULT_FORMAT_SETTINGS: ProductionFormatSettings = {
  aspectMode: "portrait",
  targetDurationSec: 60,
  contentFormat: "host",
  visualGenre: "auto",
  cinematicCraft: true,
  preferredVideoProvider: "auto",
};

export interface ContentFormatOption {
  id: ContentFormat;
  label: string;
  desc: string;
}

export const CONTENT_FORMAT_OPTIONS: ContentFormatOption[] = [
  { id: "faceless", label: "Faceless", desc: "Voice + pictures, no host required" },
  { id: "host", label: "Host", desc: "One character on camera (default)" },
  { id: "story", label: "Story", desc: "Multi-scene narrative" },
  { id: "anime", label: "Anime", desc: "Illustrated story — pick the look under Visual Genre" },
];

export interface VideoLengthOption {
  sec: number;
  label: string;
  desc?: string;
}

export const VIDEO_LENGTH_OPTIONS: VideoLengthOption[] = [
  { sec: 15, label: "15s", desc: "Fast Hook" },
  { sec: 30, label: "30s", desc: "Shorts / Reel" },
  { sec: 60, label: "1m", desc: "Standard Short" },
  { sec: 180, label: "3m", desc: "Deep Dive" },
  { sec: 300, label: "5m", desc: "Explainer" },
  { sec: 600, label: "10m", desc: "Featurette" },
  { sec: 900, label: "15m", desc: "Broadcast" },
  { sec: 1200, label: "20m", desc: "Mini-Doc" },
  { sec: 1800, label: "30m", desc: "Full Episode" },
  { sec: 2700, label: "45m", desc: "Documentary" },
  { sec: 3600, label: "60m", desc: "Masterclass" },
];

export function getEffectiveFormatSettings(source?: any): ProductionFormatSettings {
  if (!source) return { ...DEFAULT_FORMAT_SETTINGS };
  const direct = source?.formatSettings || (typeof source?.targetDurationSec === "number" ? source : undefined);
  const brandSettings = source?.brand?.formatSettings;

  let localCacheSettings: Partial<ProductionFormatSettings> | undefined = undefined;
  if (typeof localStorage !== "undefined") {
    const brandId = source?.brand?.id || source?.id || (typeof source === "string" ? source : undefined);
    if (brandId) {
      try {
        const cached = localStorage.getItem(`spark_format_settings_${brandId}`);
        if (cached) localCacheSettings = JSON.parse(cached);
      } catch {}
    }
  }

  const rawTargetDuration =
    (typeof direct?.targetDurationSec === "number" ? direct.targetDurationSec : undefined) ??
    (typeof brandSettings?.targetDurationSec === "number" ? brandSettings.targetDurationSec : undefined) ??
    (typeof localCacheSettings?.targetDurationSec === "number" ? localCacheSettings.targetDurationSec : undefined) ??
    DEFAULT_FORMAT_SETTINGS.targetDurationSec;

  const explicitAspect =
    direct?.aspectMode ||
    brandSettings?.aspectMode ||
    localCacheSettings?.aspectMode;

  const defaultAspectForDuration: AspectMode =
    rawTargetDuration <= 60 ? "portrait" : "landscape";

  const rawAspect: AspectMode = explicitAspect || defaultAspectForDuration;

  const rawContentFormat =
    direct?.contentFormat ||
    brandSettings?.contentFormat ||
    source?.brand?.settings?.contentFormat ||
    source?.brand?.settings?.content_format ||
    source?.brand?.contentFormat ||
    source?.settings?.contentFormat ||
    source?.settings?.content_format ||
    source?.contentFormat ||
    localCacheSettings?.contentFormat ||
    DEFAULT_FORMAT_SETTINGS.contentFormat ||
    "host";

  const rawPreferredProvider =
    direct?.preferredVideoProvider ||
    brandSettings?.preferredVideoProvider ||
    localCacheSettings?.preferredVideoProvider ||
    DEFAULT_FORMAT_SETTINGS.preferredVideoProvider;

  const rawPreferredModel =
    direct?.preferredVideoModel ||
    brandSettings?.preferredVideoModel ||
    localCacheSettings?.preferredVideoModel ||
    DEFAULT_FORMAT_SETTINGS.preferredVideoModel;

  const rawVisualGenre =
    direct?.visualGenre ||
    brandSettings?.visualGenre ||
    localCacheSettings?.visualGenre ||
    DEFAULT_FORMAT_SETTINGS.visualGenre ||
    "auto";

  const rawCinematicCraft =
    typeof direct?.cinematicCraft === "boolean"
      ? direct.cinematicCraft
      : typeof brandSettings?.cinematicCraft === "boolean"
        ? brandSettings.cinematicCraft
        : typeof localCacheSettings?.cinematicCraft === "boolean"
          ? localCacheSettings.cinematicCraft
          : DEFAULT_FORMAT_SETTINGS.cinematicCraft;

  return {
    ...DEFAULT_FORMAT_SETTINGS,
    ...(brandSettings || {}),
    ...(direct || {}),
    aspectMode: rawAspect,
    targetDurationSec: rawTargetDuration,
    contentFormat: (rawContentFormat as ContentFormat) || "host",
    visualGenre: rawVisualGenre,
    cinematicCraft: rawCinematicCraft !== false,
    preferredVideoProvider: rawPreferredProvider,
    preferredVideoModel: rawPreferredModel,
  };
}

export function getEffectiveCreditSettings(source?: any): GenerationCreditSettings {
  if (!source) return { ...DEFAULT_CREDIT_SETTINGS };
  const direct = source?.creditSettings || (typeof source?.maxVideoClips === "number" ? source : undefined);
  const brandSettings = source?.brand?.creditSettings;
  return {
    ...DEFAULT_CREDIT_SETTINGS,
    ...(brandSettings || {}),
    ...(direct || {}),
  };
}

export interface ThinkingState {
  step: string;
  timestamp: string;
  provider?: string;
  model?: string;
}




export interface NarrativeScript {
  title: string;
  logline: string;
  premise: string;
  targetDurationSec: number;
  format: "faceless" | "host" | "story" | "anime" | string;
  hook: {
    spoken: string;
    opensOnPayoff: boolean;
    backstoryDeferred: boolean;
  };
  chapters: Array<{
    id: string;
    order: number;
    title: string;
    durationSec: number;
    job: "hook" | "problem" | "context" | "proof" | "example" | "myth_bust" | "payoff" | "cta" | string;
    audio?: "vo" | "talent";
    spoken: string;
    visualIntent: string;
    setsUpNextChapterId?: string;
  }>;
  fullSpokenScript: string;
  openLoops: { plantedAtSec: number[]; resolvedAtSec: number[] };
  cta: { spoken: string; onScreen?: string };
  claims?: Array<{ claim: string; verified: boolean | "pending"; source?: string; isCorePremise?: boolean }>;
  contentSource: "ai" | "template-fallback";
  provider?: string;
  model?: string;
  sourceUrls?: string[];
  formatBorrowedFrom?: string;
  mustNotCopy: string[];
  genericityScore?: number;
  originalityScore?: number;
  referenceContentOverlapScore?: number;
}
