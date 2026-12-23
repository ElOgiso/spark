import { resolveProductionContentFormat } from "../../services/production/contentFormatDirectives";
import { resolveLiveVisualGenre } from "../../services/production/visualGenreDirectives";
import { VISUAL_GENRE_OPTIONS } from "../../domain/visualGenre";
import { useState, useEffect, useMemo } from "react";
import { useSpark } from "../../state/SparkContext";
import { useAuth } from "../../state/AuthContext";
import { InteractiveVideoPlayer, ThumbnailVariantCard } from "../MediaPreviewHelper";
import {
  ArrowLeft,
  TrendingUp,
  Sparkles,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Edit,
  RotateCw,
  XCircle,
  AlertTriangle,
  MinusCircle,
  Play,
  Trash2,
  X,
  Film,
  Shield,
} from "lucide-react";
import { deriveLockedProductionReferences } from "../../services/production/lockedProductionReferences";
import { MobileProductionAssetsGallery } from "./MobileProductionAssetsGallery";
import { isDurableMasterVideoReady } from "../../services/production/productionAssetService";
import { resolveImmediatePlayableVideoUrl } from "../../services/production/canonicalProductionMedia";
import { resolveProductionMediaView } from "../../services/production/productionMediaLineage";
import { buildReviewProductionView } from "../../services/production/reviewPresentation";
import { ReviewIntelligencePanel } from "../ReviewIntelligencePanel";
import {
  buildHonestNarrativeBlueprint,
  buildHonestPlatformStrategy,
  buildHonestThumbnails,
  resolveReviewAspectMode,
  reviewMediaFrameClass,
  reviewMediaImgClass,
} from "../../services/production/reviewHonesty";
import { resolveReviewScript } from "../../services/production/reviewScriptResolver";
import {
  allowsUnsafeRetry,
  presentFromCostEstimate,
  presentInsufficientCredits,
  presentLifecycleProgress,
  readAttachedCostEstimate,
  submissionEvidence,
  UNKNOWN_SUBMISSION_COPY,
  userModePresentation,
  userSafeGenerationMessage,
} from "../../services/production/ui/userProductionExperience";
import { quoteAttachedProduction } from "../../services/production/economics/productionQuote";

interface MobileCreativeReviewProps {
  onBack?: () => void;
  onNavigate?: (path: string) => void;
  item?: any;
}

function asText(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (value == null) return fallback;
  if (Array.isArray(value)) {
    return value
      .map((v) => (typeof v === "string" ? v : typeof v === "object" && v ? JSON.stringify(v) : String(v)))
      .filter(Boolean)
      .join("\n");
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return fallback;
    }
  }
  return String(value);
}


function ProductionIdentityStrip({ activeProd, brief, brand }: { activeProd: any, brief: any, brand: any }) {
  const formatSettings = activeProd?.settingsSnapshot?.formatSettings || brief?.formatSettings || brand?.settings || {};
  const contentFormat = resolveProductionContentFormat({ production: activeProd, brief, formatSettings });
  const genreId = resolveLiveVisualGenre({ production: activeProd, brief, formatSettings });
  const genreLabel = VISUAL_GENRE_OPTIONS.find((g: any) => g.id === genreId)?.label || genreId || "Auto";
  const mode = userModePresentation(
    activeProd?.settingsSnapshot?.productionMode || activeProd?.productionMode || brief?.productionMode,
  );
  const fmtAspect = activeProd?.settingsSnapshot?.formatSettings?.aspectMode || formatSettings?.aspectMode || "16:9";

  return (
    <div className="mx-4 mt-4 mb-2 p-3 rounded-xl bg-card border border-border/70 shadow-sm flex flex-col gap-2">
      <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Production identity</h3>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono text-muted-foreground">
        <span>Format · <span className="text-foreground">{contentFormat} ({fmtAspect})</span></span>
        <span>Mode · <span className="text-foreground">{mode.label}</span></span>
        <span>Genre · <span className="text-foreground">{genreLabel}</span></span>
      </div>
    </div>
  );
}

export function MobileCreativeReview({ onBack, onNavigate, item }: MobileCreativeReviewProps) {
  const {
    approveReviewItem,
    brand,
    rejectOrRequestEditReviewItem,
    generateProductionAssets,
    cancelProduction,
    deleteProduction,
    productions,
    fixProductionScene,
    selectProductionCandidate,
    automationMode,
    character,
    mergeProductionScenes,
  } = useSpark() as any;
  const auth = useAuth();

  const activeProd = productions?.find((p: any) =>
    (item?.productionId && p.id === item.productionId) ||
    (item?.id && p.id === item.id) ||
    (item?.id && item.id.replace("rev-", "") === p.id)
  );
  const brief = activeProd?.brief || item?.brief;

  // Re-hydrate narrativeScript if reviewItem omitted it
  useEffect(() => {
    if (activeProd?.brief?.narrativeScript && item?.brief && !item.brief.narrativeScript) {
      item.brief.narrativeScript = activeProd.brief.narrativeScript;
    }
  }, [activeProd?.brief?.narrativeScript, item?.brief]);

  const reviewScript = useMemo(
    () => resolveReviewScript({ production: activeProd, brief, review: item }),
    [activeProd, brief, item]
  );

  // Derive locked production references (character sheet, location plate(s), prop sheets, wardrobe sheets)
  const lockedRefs = useMemo(
    () => deriveLockedProductionReferences({ activeProd, brief, character }),
    [activeProd, brief, character]
  );
  const genProgress = activeProd?.generationProgress || item?.generationProgress || brief?.generationProgress;

  const prodId = activeProd?.id || item?.productionId || (item?.id ? item.id.replace("rev-", "") : "");
  const reviewId = item?.id || (prodId ? `rev-${prodId}` : "");
  const mediaView = resolveProductionMediaView({
    production: activeProd,
    review: item,
    brief,
  });
  const canonicalMedia = mediaView.canonical;
  const reviewHeroVideoUrl =
    canonicalMedia.canonicalMasterUrl ||
    canonicalMedia.immediatePlayableUrl ||
    resolveImmediatePlayableVideoUrl(activeProd, { review: item, brief });
  const hasPlayableVideo = Boolean(reviewHeroVideoUrl);
  const isGenerating = mediaView.isGenerating;

  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set(["script"]));
  const [approved, setApproved] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<"A" | "B" | "C">("B");
  const [showAssetsGallery, setShowAssetsGallery] = useState(false);
  const [selectedReviewSceneId, setSelectedReviewSceneId] = useState<string | null>(null);
  const [selectedReviewShotId, setSelectedReviewShotId] = useState<string | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [generateLock, setGenerateLock] = useState(false);

  const retryBlocked = !allowsUnsafeRetry(
    submissionEvidence([
      activeProd?.lastError,
      item?.lastError,
      brief?.lastError,
      genProgress?.message,
      genProgress?.stage,
    ]),
  );
  const liveStage = presentLifecycleProgress(genProgress);
  const creditEstimate = presentFromCostEstimate(
    readAttachedCostEstimate(activeProd) ||
      readAttachedCostEstimate(brief) ||
      quoteAttachedProduction(activeProd),
  );
  const creditGate =
    auth.profile && creditEstimate.kind === "known"
      ? presentInsufficientCredits(auth.creditBalance, creditEstimate.credits)
      : { blocked: false as const };
  const creditsBlocked = creditGate.blocked;

  useEffect(() => {
    const st = String(item?.status || activeProd?.status || "");
    if (st === "Needs Edit") setShowAssetsGallery(true);
  }, [item?.status, activeProd?.status]);

  if (showAssetsGallery) {
    return (
      <MobileProductionAssetsGallery
        onBack={() => setShowAssetsGallery(false)}
        production={activeProd}
        item={item}
      />
    );
  }

  const toggleSection = (section: string) => {
    const newExpanded = new Set(expandedSections);
    if (newExpanded.has(section)) {
      newExpanded.delete(section);
    } else {
      newExpanded.add(section);
    }
    setExpandedSections(newExpanded);
  };

  const handleGenerateAssets = (forceRegenerate = false) => {
    if (retryBlocked) {
      setFeedback(UNKNOWN_SUBMISSION_COPY);
      return;
    }
    if (creditsBlocked) {
      setFeedback("Not enough Spark Credits");
      return;
    }
    if (!prodId || !generateProductionAssets) {
      setFeedback("Production ID not found.");
      setTimeout(() => setFeedback(null), 3000);
      return;
    }
    if (generateLock || isGenerating) return;

    setGenerateLock(true);
    setFeedback(forceRegenerate ? "Generating media…" : "Continuing generation…");
    void generateProductionAssets(prodId, forceRegenerate)
      .then(() => {
        setFeedback("Generation finished. Review uses the saved production state.");
        setTimeout(() => setFeedback(null), 3000);
      })
      .catch((err: any) => {
        setFeedback(userSafeGenerationMessage(err?.message || String(err || "")));
      })
      .finally(() => setGenerateLock(false));
  };

  const handleCancelGeneration = () => {
    if (prodId && cancelProduction) {
      cancelProduction(prodId);
      setFeedback("Generation cancelled.");
      setTimeout(() => setFeedback(null), 3000);
    }
  };

  const handleReject = () => {
    if (reviewId) {
      rejectOrRequestEditReviewItem(reviewId);
    }
    setFeedback("Needs Edit — opening Production Assets.");
    setShowAssetsGallery(true);
    setTimeout(() => setFeedback(null), 2000);
  };

  const handleDelete = () => {
    if (window.confirm("Delete this production? Cannot be undone.")) {
      if (prodId && deleteProduction) {
        deleteProduction(prodId);
      }
      setFeedback("Production deleted.");
      setTimeout(() => {
        setFeedback(null);
        onBack?.();
      }, 1000);
    }
  };

  const handleApprove = async () => {
    if (!canonicalMedia.canonicalMasterUrl && activeProd?.id && !isGenerating && mediaView.scenes.some(s=>s.videoUrl) && mergeProductionScenes) {
      try { await mergeProductionScenes(activeProd.id); setFeedback("Master assembly requested. Review the saved master before approving."); }
      catch { setFeedback("Master assembly could not be verified. No approval was recorded."); }
      return;
    }
    if (!reviewId || !(await approveReviewItem(reviewId))) { setFeedback("Approval blocked: verify the finished master and current review first."); return; }
    setApproved(true);
  };

  const prodMode = String(activeProd?.productionMode || brief?.productionMode || "").toLowerCase();
  const isExpress = prodMode === "express" || prodMode === "narrator";

  const proposal = {
    title: asText(brief?.title || activeProd?.title || item?.title, "Untitled production"),
    opportunityScore: typeof brief?.brandFitScore === "number" ? brief.brandFitScore : null,
    aiConfidence: typeof brief?.brandFitScore === "number" ? brief.brandFitScore : null,
    concept: asText(
      brief?.whyThisWorks || activeProd?.reasoning?.planning?.outline || item?.conceptText,
      "No concept rationale stored on this production."
    ),
    expectedReach: "Unavailable",
    platforms: buildHonestPlatformStrategy({ production: activeProd, brief }).map((p) => p.label),
    hook: asText(brief?.hook || item?.scriptSnippet, ""),
    openingMoment: asText(brief?.visualDirection || activeProd?.reasoning?.storyboard?.narration || item?.openingMoment, ""),
    captionDirection: asText(brief?.caption, ""),
    offerCta: brief?.offerCta || activeProd?.brief?.offerCta || item?.brief?.offerCta,
    thumbnails: buildHonestThumbnails(brief),
    narrativeRows: buildHonestNarrativeBlueprint({ brief, production: activeProd }),
    storyboard: mediaView.scenes.length
      ? mediaView.scenes.map((s) => ({
          scene: s.scene,
          description: s.description,
          duration: s.duration,
          image: s.imageUrl,
          videoUrl: s.videoUrl,
          shotId: s.shotId,
        }))
      : [],
    platformStrategyRows: buildHonestPlatformStrategy({ production: activeProd, brief }),
  };

  const reviewAspect = resolveReviewAspectMode({
    aspectRatio: activeProd?.aspectRatio || brief?.aspectRatio,
    formatSettings: activeProd?.formatSettings || brief?.formatSettings,
    brief,
  });
  const mediaFrameClass = reviewMediaFrameClass(reviewAspect, { dense: true });
  const mediaImgClass = reviewMediaImgClass();

  const reviewView = activeProd
    ? buildReviewProductionView(activeProd as any, {
        reviewItems: item ? [item] : [],
        automationMode: automationMode || activeProd?.automationMode,
        publishRequiresApproval: activeProd?.publishRequiresApproval,
        userApproved: ["Approved", "Published", "Scheduled"].includes(String(activeProd?.status || item?.status || "")),
        destinationCredentialsValid: false,
        publicationTargetValid: Boolean(activeProd?.platform || brief?.platformRecommendation),
      })
    : null;

  const handleStructuredEditRequest = async (payload: {
    categories: string[];
    notes: string;
    shotId: string | null;
    sceneId: string | null;
    formattedNote: string;
  }) => {
    const note = String(payload.formattedNote || "").trim();
    if (!note || !reviewId) return;
    setEditSubmitting(true);
    try {
      rejectOrRequestEditReviewItem(reviewId, note);
      if (prodId && fixProductionScene && payload.shotId) {
        const scenes = activeProd?.productionScenes || activeProd?.scenes || [];
        let sceneIndex = 0;
        if (payload.sceneId) {
          const idx = scenes.findIndex((s: any) => s?.id === payload.sceneId || s?.sceneId === payload.sceneId);
          if (idx >= 0) sceneIndex = idx;
        }
        await fixProductionScene(prodId, sceneIndex, note);
      }
      setFeedback("Needs Edit — localized regeneration requested.");
    } finally {
      setEditSubmitting(false);
    }
  };

  if (approved) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center px-6 text-center pb-24">
        <div className="w-16 h-16 rounded-full bg-success/15 border border-success/30 flex items-center justify-center mb-5">
          <CheckCircle2 className="w-8 h-8 text-success animate-bounce" />
        </div>
        <h2 className="text-xl font-medium mb-2">Approved</h2>
        <p className="text-sm text-muted-foreground mb-8">
          "{proposal.title}" has been approved. Publish only when policy allows.
        </p>
        <button
          onClick={onBack}
          className="w-full py-3.5 bg-foreground text-background font-medium rounded-xl text-sm active:scale-95 transition-transform"
        >
          Back to Review Queue
        </button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[90] bg-[#0B0F17] text-white flex flex-col overflow-hidden">
      <div
        className="sticky top-0 z-10 bg-[#0B0F17]/95 backdrop-blur-md border-b border-white/10 p-4 shrink-0"
        style={{ paddingTop: "max(1rem, env(safe-area-inset-top, 12px))" }}
      >
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-white/70 hover:text-white mb-3 cursor-pointer active:scale-95 transition-all"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="text-sm font-medium">Back to Review</span>
        </button>
        <h1 className="text-lg font-bold leading-snug mb-2 text-white line-clamp-2">{proposal.title}</h1>
        <div className="flex gap-2">
          {typeof proposal.opportunityScore === "number" && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              <TrendingUp className="w-3.5 h-3.5" />
              <span className="text-xs font-semibold">{proposal.opportunityScore}% Fit</span>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-5 space-y-4 pb-[380px] min-h-0">

      {isGenerating && (
        <div className="mx-4 mt-4 p-4 rounded-xl bg-card border border-accent/40 shadow-sm space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <RotateCw className="w-3.5 h-3.5 text-accent animate-spin" />
              <span className="text-xs font-semibold text-foreground">{liveStage.stage}</span>
            </div>
            <span className="text-[11px] font-mono font-bold text-accent bg-accent/20 px-2 py-0.5 rounded-full">
              {liveStage.percent == null ? "In progress" : `${liveStage.percent}%`}
            </span>
          </div>

          <div className="w-full h-1.5 bg-accent/10 rounded-full overflow-hidden">
            {liveStage.percent == null ? (
              <div className="h-full w-1/3 bg-accent/70 rounded-full animate-pulse" />
            ) : (
              <div
                className="h-full bg-gradient-to-r from-accent to-emerald-500 rounded-full transition-all duration-300"
                style={{ width: `${liveStage.percent}%` }}
              />
            )}
          </div>

          {genProgress?.message ? (
            <p className="text-[11px] text-muted-foreground">{userSafeGenerationMessage(String(genProgress.message))}</p>
          ) : null}

          {genProgress?.stages && (
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/40">
              {genProgress.stages.map((stg: any) => (
                <div key={stg.id} className="flex items-center gap-1.5 text-[10px]">
                  {stg.status === "done" && <CheckCircle2 className="w-3 h-3 text-success flex-shrink-0" />}
                  {stg.status === "skipped" && <MinusCircle className="w-3 h-3 text-muted-foreground/50 flex-shrink-0" />}
                  {stg.status === "active" && <RotateCw className="w-3 h-3 text-accent animate-spin flex-shrink-0" />}
                  {stg.status === "failed" && <AlertTriangle className="w-3 h-3 text-warning flex-shrink-0" />}
                  {stg.status === "pending" && <div className="w-3 h-3 rounded-full border border-border flex-shrink-0" />}
                  <span
                    className={`truncate ${
                      stg.status === "active"
                        ? "text-foreground font-medium"
                        : stg.status === "done"
                        ? "text-muted-foreground"
                        : stg.status === "skipped"
                        ? "text-muted-foreground/50 italic"
                        : "text-muted-foreground/60"
                    }`}
                  >
                    {stg.label}{stg.status === "skipped" ? " (skipped)" : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Character Sheet Required Alert / Last Error */}
      {(activeProd?.lastError || item?.lastError || brief?.lastError) && !isGenerating && (
        <div className="mx-4 mt-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-amber-200">
              {userSafeGenerationMessage(String(activeProd?.lastError || item?.lastError || brief?.lastError))}
            </p>
            <p className="text-[10px] text-amber-200/70 mt-0.5">
              {retryBlocked
                ? UNKNOWN_SUBMISSION_COPY
                : "Open generation again only after SPARK confirms the previous attempt."}
            </p>
          </div>
        </div>
      )}

      <div className="p-4 space-y-6">
        {activeProd?.assemblyStatus === "assembly_pending" && (
          <div className="p-3 rounded-xl border border-sky-500/30 bg-sky-500/10 text-xs text-sky-100 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Scene clips ready &middot; Master video assembly pending</p>
              <p className="opacity-90 mt-0.5">
                Individual scene clips are generated and playable. Serverless master video assembly is pending external FFmpeg stitching.
              </p>
            </div>
          </div>
        )}
        {/* Playable Storyboard Draft Player */}
        <div className="p-0.5 rounded-2xl bg-gradient-to-r from-accent/30 via-success/20 to-warning/20 border border-border overflow-hidden">
          <InteractiveVideoPlayer 
            id={item?.id || activeProd?.id || "p1"} 
            title={proposal.title} 
            scenes={proposal.storyboard} 
            videoUrl={reviewHeroVideoUrl}
            /* masterUnavailableReason surfaced below */
            audioUrl={
              !isDurableMasterVideoReady(activeProd?.videoUrl) && !isDurableMasterVideoReady(item?.videoUrl) && !isDurableMasterVideoReady(brief?.videoUrl)
                ? (activeProd?.audioUrl || item?.audioUrl || brief?.audioUrl || brief?.generatedAssets?.voiceoverUrl || brief?.generatedAssets?.generatedAudio?.[0])
                : undefined
            }
            reviewRequired={activeProd?.review_required !== false}
            onApprove={async () => {
              if (item?.id && await approveReviewItem(item.id)) setApproved(true);
              else setFeedback("Approval could not be verified.");
            }}
          />
        </div>

        {/* Production Identity */}
      <ProductionIdentityStrip activeProd={activeProd} brief={brief} brand={brand} />

      {/* Locked Production References Strip */}
        {lockedRefs.length > 0 ? (
          <div className="p-3.5 rounded-2xl bg-card border border-border/70 shadow-sm space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-accent" />
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Locked references
                </h3>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-accent/15 text-accent font-semibold">
                  {lockedRefs.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowAssetsGallery(true)}
                className="px-2.5 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-purple-200 font-semibold text-[11px] flex items-center gap-1 transition-all cursor-pointer"
              >
                <Film className="w-3 h-3 text-purple-400" />
                <span>View all</span>
              </button>
            </div>

            <div className="flex items-center gap-2.5 overflow-x-auto scrollbar-none pb-1 pt-0.5">
              {lockedRefs.map((ref) => (
                <button
                  key={ref.id}
                  type="button"
                  onClick={() => setShowAssetsGallery(true)}
                  className="group flex flex-col items-center gap-1 flex-shrink-0 cursor-pointer text-left focus:outline-none"
                >
                  <div className="w-14 h-14 rounded-xl overflow-hidden aspect-square border border-border/80 bg-black/40 group-hover:border-accent group-hover:ring-1 group-hover:ring-accent transition-all relative flex items-center justify-center">
                    <img
                      src={ref.url}
                      alt={ref.label}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      loading="lazy"
                    />
                  </div>
                  <span className="text-[10px] font-medium text-muted-foreground group-hover:text-foreground truncate max-w-[56px] text-center">
                    {ref.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowAssetsGallery(true)}
            className="w-full py-3.5 px-4 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-purple-200 font-semibold text-xs flex items-center justify-center gap-2 transition-all active:scale-[0.98] shadow-md cursor-pointer"
          >
            <Film className="w-4 h-4 text-purple-400" />
            <span>Open Production Assets</span>
          </button>
        )}

        <div className="rounded-xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground mb-2">Concept</p>
          <p className="text-base mb-4">{proposal.concept}</p>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Expected Reach</span>
            <span className="font-medium">{proposal.expectedReach}</span>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-base font-medium mb-3">Hook</h3>
          <p className="text-lg font-medium mb-3">{proposal.hook}</p>
          <div className="p-3 rounded-lg bg-accent/10">
            <p className="text-sm text-muted-foreground">{proposal.openingMoment}</p>
          </div>
        </div>

        {/* Promoted Offer CTA */}
        {proposal.offerCta && (
          <div className="rounded-xl border border-accent/30 bg-accent/10 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-accent" />
                <span className="text-xs font-semibold text-accent uppercase tracking-wider">Promoted Offer CTA</span>
              </div>
              <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-accent/20 text-accent uppercase">
                {proposal.offerCta.type || "Offer"}
              </span>
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">{proposal.offerCta.title}</p>
              <p className="text-xs text-muted-foreground font-mono truncate mt-0.5">{proposal.offerCta.url}</p>
            </div>
            {proposal.offerCta.priceLabel && (
              <div className="pt-1">
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded bg-background border border-border text-foreground">
                  {proposal.offerCta.priceLabel}
                </span>
              </div>
            )}
          </div>
        )}

        {reviewView && (
          <ReviewIntelligencePanel
            reviewView={reviewView}
            selectedSceneId={selectedReviewSceneId}
            selectedShotId={selectedReviewShotId}
            onSelectScene={setSelectedReviewSceneId}
            onSelectShot={setSelectedReviewShotId}
            onSelectCandidate={(shotId, candidateId) => {
              if (prodId && selectProductionCandidate) selectProductionCandidate(prodId, shotId, candidateId);
            }}
            onRequestEdit={handleStructuredEditRequest}
            editSubmitting={editSubmitting}
          />
        )}

        {/* High impact cover selection */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground px-1 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-accent" />
            <span>Proposed Thumbnails (Tap to select)</span>
          </h3>
          {proposal.thumbnails.length === 0 ? (
            <p className="text-sm text-muted-foreground p-3 rounded-xl border border-border bg-card">
              No generated thumbnail images on this production yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3.5">
              {proposal.thumbnails.map((thumbnail: any) => (
                <ThumbnailVariantCard
                  key={thumbnail.id}
                  id={item?.id || "p1"}
                  variant={thumbnail.variant as "A" | "B" | "C"}
                  concept={thumbnail.concept}
                  image={thumbnail.image}
                  aspectMode={reviewAspect}
                  isSelected={selectedVariant === thumbnail.variant}
                  onClick={() => setSelectedVariant(thumbnail.variant as "A" | "B" | "C")}
                />
              ))}
            </div>
          )}
        </div>

        <button
          onClick={() => toggleSection("script")}
          className="w-full text-left rounded-xl border border-border bg-card p-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-medium">Spoken Script</h3>
            {expandedSections.has("script") ? (
              <ChevronUp className="w-5 h-5 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-5 h-5 text-muted-foreground" />
            )}
          </div>
          {expandedSections.has("script") && (
            <div className="mt-4 space-y-3">
              {reviewScript.chapters.length > 0 ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-lg bg-background border border-border">
                    <div className="flex items-center justify-between mb-1.5">
                      <p className="text-xs text-muted-foreground uppercase tracking-wide">Full Spoken Script</p>
                      {reviewScript.source !== "none" && (
                        <span className="text-[10px] font-mono text-muted-foreground">
                          Source: {reviewScript.source}
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed whitespace-pre-wrap max-h-56 overflow-y-auto pr-1">
                      {reviewScript.fullSpokenScript}
                    </p>
                  </div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider pt-1">
                    Chapters ({reviewScript.chapters.length})
                  </p>
                  <div className="space-y-2">
                    {reviewScript.chapters.map((ch) => (
                      <div key={ch.order} className="p-3 rounded-lg bg-background border border-border space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="px-1.5 py-0.5 rounded bg-accent/20 text-accent text-[11px] font-semibold">
                            Chapter {ch.order}
                          </span>
                          {ch.timecode && (
                            <span className="text-[11px] font-mono text-muted-foreground">{ch.timecode}</span>
                          )}
                        </div>
                        {ch.title && <p className="text-xs font-medium text-foreground">{ch.title}</p>}
                        {ch.spoken && (
                          <p className="text-xs text-foreground/90 leading-relaxed whitespace-pre-wrap">{ch.spoken}</p>
                        )}
                        {ch.visual && (
                          <p className="text-[10px] text-muted-foreground italic">{ch.visual}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-background border border-border">
                  <div className="flex items-center justify-between mb-1.5">
                    <p className="text-xs text-muted-foreground uppercase tracking-wide">Spoken Script</p>
                    {reviewScript.source !== "none" && (
                      <span className="text-[10px] font-mono text-muted-foreground">
                        Source: {reviewScript.source}
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed whitespace-pre-wrap max-h-56 overflow-y-auto pr-1">
                    {reviewScript.fullSpokenScript}
                  </p>
                </div>
              )}
            </div>
          )}
        </button>

        <button
          onClick={() => toggleSection("narrative")}
          className="w-full text-left rounded-xl border border-border bg-card p-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-medium">Narrative</h3>
            {expandedSections.has("narrative") ? (
              <ChevronUp className="w-5 h-5 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-5 h-5 text-muted-foreground" />
            )}
          </div>
          {expandedSections.has("narrative") && (
            <div className="mt-4 space-y-3">
              {proposal.narrativeRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hook, beats, or CTA stored on this brief yet.</p>
              ) : (
                proposal.narrativeRows.map((row) => (
                  <div key={row.key} className="p-3 rounded-lg bg-background">
                    <p className="text-xs text-muted-foreground mb-1">{row.label}</p>
                    <p className="text-sm whitespace-pre-wrap">{row.value}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </button>

        <button
          onClick={() => toggleSection("storyboard")}
          className="w-full text-left rounded-xl border border-border bg-card p-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-medium">Storyboard & Visual Map</h3>
            {expandedSections.has("storyboard") ? (
              <ChevronUp className="w-5 h-5 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-5 h-5 text-muted-foreground" />
            )}
          </div>
          {expandedSections.has("storyboard") && (
            <div className="mt-4 space-y-3">
              {(mediaView.storyboardGridUrl || brief?.storyboardGridUrl || brief?.generatedAssets?.storyboardGridUrl) && (
                <div className="p-3 rounded-lg bg-background border border-border/60 space-y-1.5">
                  <p className="text-[11px] font-semibold text-accent uppercase tracking-wider">Storyboard Sheet</p>
                  <div className={mediaFrameClass}>
                    <img
                      src={mediaView.storyboardGridUrl || brief?.storyboardGridUrl || brief?.generatedAssets?.storyboardGridUrl}
                      alt="Storyboard sheet"
                      className={mediaImgClass}
                    />
                  </div>
                </div>
              )}
              {proposal.storyboard.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {mediaView.isGenerating
                    ? "Scenes are still generating — stills will appear here when ready."
                    : "No scene stills on this production yet."}
                </p>
              ) : (
                proposal.storyboard.map((scene: any) => (
                  <div key={scene.scene} className="p-3 rounded-lg bg-background flex flex-col gap-1.5">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-accent/30 text-xs font-medium">
                        Scene {scene.scene}
                      </span>
                      <span className="text-xs text-muted-foreground">{scene.duration}</span>
                    </div>
                    {scene.image && (
                      <div className={mediaFrameClass}>
                        <img src={scene.image} alt={`Scene ${scene.scene}`} className={mediaImgClass} />
                      </div>
                    )}
                    <p className="text-sm">{scene.description}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </button>

        <button
          onClick={() => toggleSection("platform")}
          className="w-full text-left rounded-xl border border-border bg-card p-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-medium">Platform Strategy</h3>
            {expandedSections.has("platform") ? (
              <ChevronUp className="w-5 h-5 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-5 h-5 text-muted-foreground" />
            )}
          </div>
          {expandedSections.has("platform") && (
            <div className="mt-4 space-y-3">
              {proposal.platformStrategyRows.map((row) => (
                <div key={row.key} className="p-3 rounded-lg bg-background">
                  <p className="text-sm font-medium mb-1">{row.label}</p>
                  <p className="text-sm text-muted-foreground">{row.value}</p>
                </div>
              ))}
            </div>
          )}
        </button>
      </div>

      {feedback && (
        <div className="fixed bottom-[320px] left-4 right-4 bg-card border border-border px-4 py-3 rounded-2xl flex items-center justify-between shadow-xl z-50 animate-pulse">
          <span className="text-xs text-foreground font-medium">{feedback}</span>
        </div>
      )}

      </div>

      {/* Solid Opaque Fixed Action Dock (Onboard Style) */}
      <div
        className="fixed bottom-0 left-0 right-0 z-[95] bg-[#0B0F17] border-t border-white/10 px-4 pt-3.5 space-y-2.5 shadow-2xl"
        style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom, 16px))" }}
      >
        <p className="text-[11px] text-white/70 text-center">
          {creditEstimate.kind === "known" ? `Estimated cost ${creditEstimate.label}` : "Estimate unavailable"}
          {" · "}
          {auth.profile ? `Available ${auth.creditBalance}` : "Credits loading"}
        </p>
        {creditsBlocked && creditGate.blocked && (
          <button
            type="button"
            onClick={() => onNavigate?.("/more/billing")}
            className="w-full text-[11px] text-amber-200 text-center"
          >
            Not enough Spark Credits. Available {creditGate.available}. Need {creditGate.required}. Open Billing.
          </button>
        )}
        {/* 1) Continue generation / Generate Assets OR Cancel generation */}
        {isGenerating ? (
          <button
            onClick={handleCancelGeneration}
            className="w-full py-3.5 px-4 rounded-2xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-400 font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
          >
            <X className="w-4 h-4 animate-spin text-red-400" />
            <span>Cancel Generation</span>
          </button>
        ) : (
          <button
            onClick={() => handleGenerateAssets(false)}
            disabled={retryBlocked || generateLock || creditsBlocked}
            className="w-full py-3.5 px-4 rounded-2xl border border-white/10 bg-white/5 hover:bg-white/10 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-40"
          >
            <Sparkles className="w-4 h-4 text-purple-400" />
            <span>{retryBlocked ? "Checking status" : hasPlayableVideo ? "Generate Assets" : "Continue Generation"}</span>
          </button>
        )}

        {/* 2) Regenerate all */}
        <button
          onClick={() => handleGenerateAssets(true)}
          disabled={isGenerating || retryBlocked || generateLock || creditsBlocked}
          className="w-full py-3.5 px-4 rounded-2xl border border-white/10 bg-white/5 hover:bg-white/10 text-white/90 font-medium text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-40"
        >
          <RotateCw className={`w-4 h-4 text-white/70 ${isGenerating ? "animate-spin" : ""}`} />
          <span>{retryBlocked ? "Checking status" : "Regenerate All"}</span>
        </button>

        {/* 3) Reject / Request revision */}
        <button
          onClick={handleReject}
          className="w-full py-3.5 px-4 rounded-2xl border border-white/10 bg-white/5 hover:bg-white/10 text-white/80 font-medium text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
        >
          <Edit className="w-4 h-4 text-white/60" />
          <span>Request Revision</span>
        </button>

        {/* 4) Delete production */}
        <button
          onClick={handleDelete}
          className="w-full py-3.5 px-4 rounded-2xl border border-red-500/25 bg-red-500/5 hover:bg-red-500/15 text-red-400 font-medium text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
        >
          <Trash2 className="w-4 h-4 text-red-400/80" />
          <span>Delete Production</span>
        </button>

        {/* 5) Approve production (PRIMARY — last, strongest purple CTA) */}
        <button
          onClick={handleApprove}
          disabled={isGenerating || (!canonicalMedia.canonicalMasterUrl ? !mediaView.scenes.some(s=>s.videoUrl) : activeProd?.status !== "Ready for Review")}
          className="disabled:opacity-50 disabled:cursor-not-allowed w-full py-4 rounded-2xl bg-purple-600 hover:bg-purple-500 active:bg-purple-700 text-white text-base font-semibold tracking-wide flex items-center justify-center gap-2.5 shadow-[0_0_24px_rgba(168,85,247,0.35)] transition-all active:scale-[0.98]"
        >
          <CheckCircle2 className="w-5 h-5 text-white" />
          <span>{!canonicalMedia.canonicalMasterUrl && mediaView.scenes.some(s=>s.videoUrl) ? "Assemble Master" : "Approve Production"}</span>
        </button>
      </div>
    </div>
  );
}
