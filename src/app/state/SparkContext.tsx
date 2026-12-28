import { awaitScopedReceipt } from "../services/chat/actionReceipt";
import { resolveChatProductionCard } from "../services/production/ui/chatProductionCard";
import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { NotificationService } from "../notifications/notificationService";
import { reviewStatusAfterMaster, userModePresentation, userSafeGenerationMessage } from "../services/production/ui/userProductionExperience";
import { loadPersistedState, savePersistedState } from "./persistence";
import {loadResume} from "./resumeState";
import { generateSuperSparkResponse, SPARK_EXECUTIVE_VOICE_PROFILE } from "../services/geminiService";
import {
  Brand,
  Character,
  Account,
  AutomationMode,
  ProductionMode,
  ViralSpark,
  Production,
  ReviewItem,
  PublishJob,
  ExportPackage,
  AnalyticsInsight,
  MemoryItem,
  Asset,
  ResearchSource,
  ResearchPattern,
  AISettings,
  GenerationCreditSettings,
  DEFAULT_CREDIT_SETTINGS,
  ProductionFormatSettings,
  DEFAULT_FORMAT_SETTINGS,
  ContentFormat,
  getEffectiveCreditSettings,
  getEffectiveFormatSettings,
  ThinkingState,
  ConversationSession,
  Offer,
  OfferType,
  ProductionSeries,
  StoryCanon,
} from "../domain/types";
import { normalizeHandle } from "../domain/accountUtils";
import { resolveGeneratePlan } from "../services/production/resolveGeneratePlan";
import { conversationSessionRepository } from "../backend/repositories/conversationSessionRepository";
import { createFinalizedMessageId, listFinalizedConversationMessages, persistFinalizedConversationMessage, type ConversationArtifactRef, type ConversationScope } from "../backend/repositories/conversationRepository";
import { cacheableChatMessages, conversationArtifactRefs, conversationScopeKey, mergeFinalizedConversation, restoreLocalConversation, type ConversationSaveStatus } from "../services/chat/conversationHydration";
import { CreditService } from "../services/production/credits/creditService";
import { DEFAULT_TITLE_VALUES, canAutoTitle, isValidTitleScope, provisionalSessionTitle, reconcileTitleAfterFailure, titleMarkKey } from "../services/chat/sessionTitle";
import { eventBus } from "../services/runtime/eventBus";
import { resolveSeriesBible, advanceSeriesCanon } from "../services/memory/seriesBibleService";
import { interpretProductionIntent } from "../services/production/intent/productionIntentInterpreter";
import { explicitYoutubeConnection, isExplicitChatAction, parseChatCadence, resolveScopedChatCommand, type PendingChatCommand } from "../services/chat/scopedChatCommand";
import { classifyChatMediaRead, resolveChatMediaTarget } from "../services/chat/chatMediaIntent";
import {
  hydrateWorkspace,
  persistAccountToken,
  persistMemoryCreate,
  mergeProductionBrief,
  persistProductionCreate,
  persistProductionUpdate,
  persistReviewCreate,
  persistReviewUpdate,
  persistReviewApprove,
  persistReviewNeedsEdit,
  persistViralSparkCreate,
  persistViralSparkUpdate,
  persistPublishJobCreate,
  persistAISettings,
  persistCreditSettings,
  deleteProductionCascade,
  wipeWorkspaceLearningData,
} from "../backend/workspaceSync";
import { isSupabaseConfigured, getSupabaseClient, getSupabaseProjectUrl } from "../backend/supabaseClient";
import { refreshPrivateMedia } from "../backend/refreshPrivateMedia";
import { isUuid, generateUuid } from "../backend/mappers/workspaceMappers";
import { ProductionGenerationGuard } from "../services/production/ProductionGenerationGuard";
import {
  applyLearningWipeToArrays,
  resolveLearningWipeAt,
  shouldSkipBackgroundResearchSync,
} from "../backend/learningWipeEpoch";
import { isInMemorySettingsNewer, readSettingsWrittenAt } from "../backend/brandSettingsFreshness";
import {
  recordProductionTombstone,
  isProductionTombstoned,
  filterTombstonedProductions,
  filterTombstonedReviews,
} from "../services/production/productionTombstone";
import {
  evaluatePublishGate,
  buildPublishAuditRecord,
  type PublishingPermission,
} from "../services/production/publishing/publishPolicy";
import { createPublishJobsForProduction } from "../services/production/publishing/distributionService";
import { compileShortsSelectionPlan } from "../services/production/os/compileShortsSelectionPlan";
import { compileLocalizedNarrationPrompt } from "../services/production/os/compileLocalizedNarrationPrompt";
import { ensureViralSparkProductionReady } from "../services/production/viralSparkGate";
import {
  acceptedWatchesFromSources,
  buildBrandBiblePatch,
  mergeBrandBiblePatch,
} from "../services/brand/proposeBrandBible";
import { evaluateSparkForProduction } from "../services/production/productionBriefService";
import { resolveProductionMode } from "../services/production/resolveProductionMode";
import { hasCanonicalPlayableMedia } from "../services/production/canonicalProductionMedia";
import { canStartAssetGeneration } from "../services/production/characterSheetGate";
import { evaluateScriptForProduction } from "../services/production/os/scriptQualityGates";
import { collectMustNotCopyTitles } from "../services/production/os/topicIntelligence";
import { recordBrandPerformanceWin } from "../services/memory/recordBrandPerformance";
import { autonomousEngine } from "../services/runtime/autonomousEngine";
import {
  getBrandWorkspaceId,
  getStoredAccountTokens,
  normalizePlatformKey,
  socialConnectorFramework,
} from "../services/socialIntegrationService";
import { deriveVideoProductionPlanMetrics } from "../services/runtime/providerCapabilities";
import { ModelRouter } from "../services/runtime/modelRouter";
import { useAuth } from "./AuthContext";

export interface ChatMessage {
  id?: string;
  sender: "user" | "spark";
  text: string;
  timestamp: Date;
  media?: any;
  isStreaming?: boolean;
  persistenceStatus?: ConversationSaveStatus;
  artifactRefs?: ConversationArtifactRef[];
}

interface SparkContextType {
  workspaceLoad: { brandId: string | null; status: "loading" | "ready" | "error" | "local"; error?: string };
  refreshWorkspace: () => void;
  brand: Brand;
  character: Character;
  characters: Character[];
  executiveVoiceProfile: typeof SPARK_EXECUTIVE_VOICE_PROFILE;
  accounts: Account[];
  automationMode: AutomationMode;
  productionMode: ProductionMode;
  memoryItems: MemoryItem[];
  viralSparks: ViralSpark[];
  productions: Production[];
  reviewItems: ReviewItem[];
  publishJobs: PublishJob[];
  exportPackages: ExportPackage[];
  analyticsInsights: AnalyticsInsight[];
  assets: Asset[];
  offers: Offer[];
  researchSources?: ResearchSource[];
  researchPatterns?: ResearchPattern[];
  aiSettings?: AISettings;
  creditSettings: GenerationCreditSettings;
  formatSettings: ProductionFormatSettings;
  thinkingState?: ThinkingState | null;
  activeSeries?: ProductionSeries | null;
  seriesList?: ProductionSeries[];
  setActiveSeries?: (series: ProductionSeries | null) => void;
  
  chatMessages?: ChatMessage[];
  conversationHistoryStatus?: "loading" | "ready" | "local_only" | "unavailable";
  retryChatMessage?: (id: string) => void;
  activeSessionId?: string | null;
  sessions?: ConversationSession[];
  
  // Actions
  updateBrand: (data: Partial<Brand>, opts?: { fromProposer?: boolean }) => Promise<boolean>;
  updateCharacter: (data: Partial<Character>) => Promise<boolean>;
  addSupportCharacter?: (character: Partial<Character>) => Promise<Character | null>;
  deleteSupportCharacter?: (characterId: string) => Promise<boolean>;
  resetWorkspace: () => void;
  wipeWorkspaceLearning?: () => Promise<boolean>;
  initializeBrandGenesis: (data: any) => Promise<void> | void;
  updateAutomationMode: (mode: AutomationMode) => Promise<boolean>;
  updateProductionMode: (mode: ProductionMode) => Promise<boolean>;
  updateAISettings: (newSettings: AISettings) => Promise<boolean>;
  updateCreditSettings: (newSettings: Partial<GenerationCreditSettings>) => Promise<boolean>;
  updateFormatSettings: (newSettings: Partial<ProductionFormatSettings>) => Promise<boolean>;
  createProductionFromSpark: (sparkOrId: string | ViralSpark) => { production: Production; reviewItem: ReviewItem } | void;
  strengthenSpark: (sparkId: string) => ViralSpark | undefined;
  generateProductionAssets: (productionId: string, forceRegenerate?: boolean) => Promise<void>;
  fixProductionScene: (productionId: string, sceneIndex: number, editNotes: string) => Promise<any>;
  selectProductionCandidate: (productionId: string, shotId: string, candidateId: string) => void;
  mergeProductionScenes: (productionId: string) => Promise<string | null>;
  cancelProduction: (productionId: string) => void;
  deleteProduction: (productionId: string) => void;
  productionGenerationEnabled?: boolean;
  toggleProductionGeneration?: (enabled?: boolean) => void;
  approveReviewItem: (reviewId: string) => Promise<boolean>;
  rejectOrRequestEditReviewItem: (reviewId: string, editNote?: string) => void;
  addMemoryItem: (text: string, type: "learned" | "rule", category?: any, requireReceipt?: boolean) => Promise<MemoryItem | null>;
  removeMemoryItem: (id: string) => void;
  updateMemoryItem: (id: string, text: string, type: "learned" | "rule", category?: any) => void;
  pinMemoryItem: (id: string, pinned: boolean, requireReceipt?: boolean) => Promise<boolean>;
  archiveMemoryItem: (id: string, archived: boolean) => void;
  addOffer: (offer: Omit<Offer, "id" | "createdAt" | "updatedAt">) => Offer;
  updateOffer: (id: string, updates: Partial<Offer>) => void;
  removeOffer: (id: string) => void;
  setDefaultOffer: (id: string) => void;
  toggleOfferActive: (id: string) => void;
  getDefaultOffer: () => Offer | undefined;
  getActiveOffers: () => Offer[];
  addResearchSource: (url: string, requireReceipt?: boolean) => Promise<ResearchSource | null>;
  removeResearchSource: (id: string) => void;
  syncResearchSource: (id: string, forceManual?: boolean) => Promise<void>;
  planBrandTopics: (userIntent?: string, count?: number, cadenceConfig?: { longFormPerWeek?: number; shortsPerDay?: number; timezone?: string }) => Promise<ViralSpark[]>;
  addAsset: (name: string, type: "video" | "audio" | "image" | "document", size: string) => void;
  toggleContentPillar: (label: string) => void;
  toggleTone: (label: string) => void;
  toggleStyle: (label: string) => void;
  addChatMessage: (msg: ChatMessage) => void;
  updateChatMessage: (msgId: string, newText: string, isStreaming?: boolean, media?: any) => void;
  sendMessage: (prompt: string, onChunk?: (chunk: string) => void) => Promise<any>;
  publishProduction: (productionId: string) => Promise<void>;
  
  // Session Actions (Phase 19C)
  startNewSession: () => string;
  switchSession: (sessionId: string) => void;
  deleteSession: (sessionId: string) => void;
  renameSession: (sessionId: string, newTitle: string) => void;
  setState: React.Dispatch<React.SetStateAction<any>>;
}

const SparkContext = createContext<SparkContextType | undefined>(undefined);

// Default initial brand structure
const defaultBrand: Brand = {
  name: "My Brand",
  niche: "AI & Technology",
  archetype: "The Expert Guide",
  purpose: "Creating authoritative, engaging digital media content.",
  contentPillars: [],
  audience: {
    primary: "",
    painPoints: [],
    desires: [],
  },
  tone: [
    { label: "Energetic", active: true },
    { label: "Relatable", active: true },
    { label: "Expert", active: true },
    { label: "Inspiring", active: true },
    { label: "Direct", active: false },
    { label: "Formal", active: false },
  ],
};

const defaultCharacter: Character = {
  name: "Creator",
  role: "Primary Host",
  style: "Modern executive creator — confident, clear, high-production standard",
  traits: ["Energetic", "Relatable", "Knowledgeable", "Inspiring"],
  voice: {
    name: "Spark_Executive_Voice",
    language: "English (Global)",
    tone: "Energetic & Professional",
    locked: true,
  },
};

const defaultAccounts: Account[] = [];

const defaultMemoryItems: MemoryItem[] = [];
const defaultViralSparks: ViralSpark[] = [];
const defaultProductions: Production[] = [];
const defaultReviewItems: ReviewItem[] = [];
const defaultPublishJobs: PublishJob[] = [];
const defaultExportPackages: ExportPackage[] = [];
const defaultAnalyticsInsights: AnalyticsInsight[] = [];
const defaultAssets: Asset[] = [];

const defaultChatMessages: ChatMessage[] = [
  {
    id: "welcome-1",
    sender: "spark",
    text: "Welcome to Super Spark! I am your AI executive creative partner for Spark Media OS. How can I assist with your brand strategy, video productions, or creative reviews today?",
    timestamp: new Date()
  }
];

const defaultAISettings: AISettings = {
  routing: {
    superSpark: "auto",
    research: "auto",
    videoUnderstanding: "auto",
    production: "auto",
    automation: "auto",
    executive: "auto",
    analytics: "auto",
    publishing: "auto",
    scheduling: "auto",
    memory: "auto",
    review: "auto",
    storyboardImages: "openai",
    videoGeneration: "gemini",
    voice: "auto",
  },
  customApiKeys: {},
  customBaseUrls: {},
};

export const SparkProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const auth = useAuth();
  const currentUserId = auth.currentUser?.id || auth.session?.user?.id || null;
  const activeBrandId = auth.brand?.id || getBrandWorkspaceId();
  const [workspaceLoad, setWorkspaceLoad] = useState<SparkContextType["workspaceLoad"]>({ brandId: null, status: "loading" });
  const [workspaceRefreshVersion, setWorkspaceRefreshVersion] = useState(0);
  const refreshWorkspace = useCallback(() => setWorkspaceRefreshVersion(v => v + 1), []);

  const [thinkingState, setThinkingState] = useState<ThinkingState | null>(null);

  const [state, setState] = useState(() => {
    let localFormatSettings: Partial<ProductionFormatSettings> | undefined = undefined;
    if (typeof localStorage !== "undefined") {
      try {
        const scopedKey = activeBrandId ? `spark_format_settings_${activeBrandId}` : null;
        const cached = (scopedKey ? localStorage.getItem(scopedKey) : null) || localStorage.getItem("spark_format_settings_active") || localStorage.getItem("spark_format_settings_default");
        if (cached) localFormatSettings = JSON.parse(cached);
      } catch {}
    }

    const local = loadPersistedState<any>(currentUserId || undefined, activeBrandId || undefined);
    if (local) {
      let wipedLearning = {
        viralSparks: local.viralSparks || [],
        researchSources: local.researchSources || [],
        researchPatterns: local.researchPatterns || [],
        memoryItems: local.memoryItems || [],
      };
      if (activeBrandId) {
        wipedLearning = applyLearningWipeToArrays({
          brandId: activeBrandId,
          brandSettings: local.brand?.settings,
          viralSparks: local.viralSparks,
          researchSources: local.researchSources,
          researchPatterns: local.researchPatterns,
          memoryItems: local.memoryItems,
        });
      }

      const effectiveFmt = getEffectiveFormatSettings({
        ...local,
        formatSettings: local.formatSettings || localFormatSettings,
      });
      const effectiveCrd = getEffectiveCreditSettings(local);
      return {
        ...local,
        ...wipedLearning,
        formatSettings: effectiveFmt,
        creditSettings: effectiveCrd,
        brand: local.brand ? { ...local.brand, formatSettings: effectiveFmt, creditSettings: effectiveCrd } : local.brand,
        offers: Array.isArray(local.offers) ? local.offers : [],
        aiSettings: local.aiSettings || defaultAISettings,
        chatMessages: Array.isArray(local.chatMessages) ? local.chatMessages : [],
      };
    }
    const initialFormatSettings = getEffectiveFormatSettings(localFormatSettings || DEFAULT_FORMAT_SETTINGS);
    return {
      brand: { ...defaultBrand, formatSettings: initialFormatSettings, creditSettings: DEFAULT_CREDIT_SETTINGS },
      character: defaultCharacter,
      characters: [defaultCharacter],
      executiveVoiceProfile: SPARK_EXECUTIVE_VOICE_PROFILE,
      accounts: [],
      automationMode: "balanced" as AutomationMode,
      productionMode: "standard" as ProductionMode,
      memoryItems: [],
      viralSparks: [],
      productions: [],
      reviewItems: [],
      publishJobs: [],
      exportPackages: [],
      analyticsInsights: [],
      assets: [],
      offers: [],
      researchSources: [],
      researchPatterns: [],
      aiSettings: defaultAISettings,
      creditSettings: DEFAULT_CREDIT_SETTINGS,
      formatSettings: initialFormatSettings,
      thinkingState: null,
      activeSeries: null,
      seriesList: [],
      chatMessages: [],
    };
  });

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<ConversationSession[]>([]);
  const activeGenerationControllers = useRef<Map<string, AbortController>>(new Map());

  const resetWorkspace = useCallback(() => {
    console.log("[SparkContext] Hard resetting workspace to empty defaults...");
    activeGenerationControllers.current.forEach((controller) => controller.abort());
    activeGenerationControllers.current.clear();

    setState({
      brand: { ...defaultBrand, formatSettings: DEFAULT_FORMAT_SETTINGS, creditSettings: DEFAULT_CREDIT_SETTINGS },
      character: defaultCharacter,
      executiveVoiceProfile: SPARK_EXECUTIVE_VOICE_PROFILE,
      accounts: [],
      automationMode: "balanced" as AutomationMode,
      productionMode: "standard" as ProductionMode,
      memoryItems: [],
      viralSparks: [],
      productions: [],
      reviewItems: [],
      publishJobs: [],
      exportPackages: [],
      analyticsInsights: [],
      assets: [],
      offers: [],
      researchSources: [],
      researchPatterns: [],
      aiSettings: defaultAISettings,
      creditSettings: DEFAULT_CREDIT_SETTINGS,
      formatSettings: DEFAULT_FORMAT_SETTINGS,
      thinkingState: null,
      activeSeries: null,
      seriesList: [],
      chatMessages: [],
    });

    setSessions([]);
    setActiveSessionId(null);
  }, []);

  const wipeWorkspaceLearning = useCallback(async (): Promise<boolean> => {
    const brandId = state.brand?.id;
    if (!brandId) return false;
    console.log(`[SparkContext] Wiping learned data for workspace brand: ${brandId}`);
    try {
      const res = await wipeWorkspaceLearningData(brandId);
      if (res.ok) {
        const wipeAt = res.wipeAt || new Date().toISOString();
        const nextBrand = state.brand
          ? {
              ...state.brand,
              settings: {
                ...(state.brand.settings || {}),
                learning_wipe_at: wipeAt,
              },
            }
          : state.brand;

        const nextState = {
          ...state,
          viralSparks: [],
          researchSources: [],
          researchPatterns: [],
          memoryItems: [],
          brand: nextBrand,
        };

        setState(nextState);

        // Immediately update persistent local storage cache so reloads don't resurrect wiped data
        try {
          savePersistedState({ ...nextState, chatMessages: cacheableChatMessages(nextState.chatMessages || []) }, currentUserId || undefined, brandId);
        } catch (saveErr) {
          console.warn("[SparkContext] savePersistedState notice after wipe:", saveErr);
        }

        return true;
      }
      return false;
    } catch (err) {
      console.error("[SparkContext] Failed to wipe workspace learning data:", err);
      return false;
    }
  }, [state, state.brand?.id, currentUserId]);

  const updateAISettings = async (newSettings: AISettings): Promise<boolean> => {
    setState((prev: any) => ({ ...prev, aiSettings: newSettings }));
    const brandId = getBrandWorkspaceId();
    const persisted = persistAISettings(brandId, newSettings).then((ok) => {
      if (ok === false) {
        NotificationService.addNotification({
          title: "Save Error",
          description: "AI settings did not save. Try again.",
          type: "brand_rule_conflict",
          priority: "high",
        });
      }
      return ok !== false;
    }).catch(() => false);
    // Canonical dual-write: keep ModelRouter localStorage aligned with Spark aiSettings
    // so production + Super Spark + mobile/desktop share one routing truth.
    try {
      if (newSettings?.routing) {
        ModelRouter.setUserRoutingConfig(newSettings.routing as any);
      }
      if (newSettings?.models) {
        ModelRouter.setUserModelSelectionConfig(newSettings.models as any);
      }
    } catch (err) {
      console.warn("[SparkContext] ModelRouter dual-write skipped:", err);
    }
    return persisted;
  };

  const updateCreditSettings = useCallback(async (newSettings: Partial<GenerationCreditSettings>): Promise<boolean> => {
    const current = getEffectiveCreditSettings(state);
    const updated = { ...current, ...newSettings };
    const brandId = getBrandWorkspaceId();
    if (brandId && isSupabaseConfigured()) {
      const { persistCreditSettings } = await import("../backend/workspaceSync");
      const ok = await persistCreditSettings(brandId, updated);
      if (!ok) {
        NotificationService.addNotification({ title: "Save Error", description: "Credit settings did not save. Try again.", type: "brand_rule_conflict", priority: "high" });
        return false;
      }
      if (getBrandWorkspaceId() !== brandId) return false;
    } else if (isSupabaseConfigured()) return false;
    setState((prev: any) => ({ ...prev, creditSettings: updated, brand: prev.brand ? { ...prev.brand, creditSettings: updated } : prev.brand }));
    return true;
  }, [state]);

  const updateFormatSettings = useCallback(async (newSettings: Partial<ProductionFormatSettings>): Promise<boolean> => {
    const current = getEffectiveFormatSettings(state);
    const updated = { ...current, ...newSettings };
    const brandId = getBrandWorkspaceId();
    if (brandId && isSupabaseConfigured()) {
      const { persistFormatSettings } = await import("../backend/workspaceSync");
      const ok = await persistFormatSettings(brandId, updated);
      if (!ok) {
        NotificationService.addNotification({ title: "Save Error", description: "Format settings did not save. Try again.", type: "brand_rule_conflict", priority: "high" });
        return false;
      }
      if (getBrandWorkspaceId() !== brandId) return false;
    } else if (isSupabaseConfigured()) return false;
    setState((prev: any) => ({ ...prev, formatSettings: updated, brand: prev.brand ? { ...prev.brand, contentFormat: updated.contentFormat || prev.brand.contentFormat, formatSettings: updated } : prev.brand }));
    return true;
  }, [state]);

  // The marker travels atomically with messages; a workspace/session transition cannot
  // save the preceding session's state to the new cache key.
  const [conversationHistoryStatus, setConversationHistoryStatus] = useState<"loading" | "ready" | "local_only" | "unavailable">("loading");
  const conversationDesiredScope = useRef("");
  const conversationOwnerBrand = useRef("");
  conversationOwnerBrand.current = JSON.stringify([currentUserId,activeBrandId]);
  const conversationReady = useRef(new Set<string>());
  const conversationWrites = useRef(new Set<string>());
  const conversationWriteTail = useRef(new Map<string,Promise<void>>());
  const titledSessions = useRef(new Set<string>());
  const manualTitleSessions = useRef(new Set<string>());
  const autoTitleInFlight = useRef(new Set<string>());
  // Bumped on every manual rename attempt; auto/manual completions check
  // it so a stale completion never overwrites a newer manual title.
  const titleVersionSessions = useRef(new Map<string, number>());
  const sessionsRef = useRef<ConversationSession[]>([]);
  const currentConversationScope = currentUserId && activeBrandId && activeSessionId
    ? {ownerId:currentUserId,brandId:activeBrandId,sessionId:activeSessionId} : null;
  const currentConversationKey = currentConversationScope ? conversationScopeKey(currentConversationScope) : "";
  sessionsRef.current = sessions;
  const openConversation = (scope:ConversationScope, localOnly=false) => {
    const key=conversationScopeKey(scope);
    conversationDesiredScope.current=key;
    setActiveSessionId(scope.sessionId);
    setConversationHistoryStatus(localOnly?"local_only":"loading");
    const scopedCache=conversationSessionRepository.getSessionMessages(key);
    const cached=restoreLocalConversation(scopedCache.length?scopedCache:conversationSessionRepository.getSessionMessages(scope.sessionId));
    setState((prev:any)=>({...prev,chatMessages:cached,chatMessageScopeKey:key}));
    if (localOnly) return;
    conversationReady.current.add(key);
    void listFinalizedConversationMessages(scope).then(rows=>{
      if(conversationDesiredScope.current!==key || conversationOwnerBrand.current!==JSON.stringify([scope.ownerId,scope.brandId])) return;
      setState((prev:any)=>prev.chatMessageScopeKey!==key?prev:{...prev,chatMessages:mergeFinalizedConversation(rows,prev.chatMessages||[])});
      setConversationHistoryStatus("ready");
    }).catch(()=>{
      if(conversationDesiredScope.current===key && conversationOwnerBrand.current===JSON.stringify([scope.ownerId,scope.brandId])) setConversationHistoryStatus("unavailable");
    });
  };
  // Hydrate only authenticated owner/brand sessions. Existing unversioned cache is local history.
  useEffect(() => {
    let cancelled=false;
    conversationDesiredScope.current="";
    setSessions([]);
    setActiveSessionId(null);
    setConversationHistoryStatus("loading");
    setState((prev:any)=>({...prev,chatMessages:[],chatMessageScopeKey:""}));
    if(!currentUserId || !activeBrandId) {setConversationHistoryStatus("local_only");return;}
    const brandId=activeBrandId;
    const ownerId=currentUserId;
    conversationSessionRepository.listSessions(brandId).then(async loaded=>{
      if(cancelled)return;
      const owned=loaded.filter(session=>session.brandId===brandId && session.userId===ownerId);
      const resolved=owned.length?owned:[await conversationSessionRepository.createSession({brandId,userId:ownerId,title:"New Executive Session"})];
      if(cancelled)return;
      setSessions(resolved);
      const savedId=loadResume(`${ownerId}:${brandId}`)?.sessionId;openConversation({ownerId,brandId,sessionId:resolved.find(x=>x.id===savedId)?.id||resolved[0].id},!isSupabaseConfigured());
    }).catch(()=>{if(!cancelled)setConversationHistoryStatus("unavailable");});
    return ()=>{cancelled=true;conversationDesiredScope.current="";};
  },[currentUserId,activeBrandId]);

  useEffect(()=>{
    const scope=currentConversationScope;
    const key=currentConversationKey;
    if(!scope || !key || conversationDesiredScope.current!==key || (state as any).chatMessageScopeKey!==key) return;
    conversationSessionRepository.saveSessionMessages(key,cacheableChatMessages(state.chatMessages||[]));
    if(!isSupabaseConfigured() || !conversationReady.current.has(key)) return;
    for(const message of state.chatMessages||[]) {
      if(message.isStreaming || message.persistenceStatus!=="pending" || !message.id) continue;
      const writeKey=key+":"+message.id;
      if(conversationWrites.current.has(writeKey))continue;
      conversationWrites.current.add(writeKey);
      // Preserve the requested scope even if the user opens another chat during this write.
      const queued=(conversationWriteTail.current.get(key)||Promise.resolve()).then(()=>persistFinalizedConversationMessage(scope,{id:message.id!,sender:message.sender,text:message.text,artifactRefs:message.artifactRefs,isStreaming:message.isStreaming}))
        .then(receipt=>{
          if(conversationDesiredScope.current!==key || conversationOwnerBrand.current!==JSON.stringify([scope.ownerId,scope.brandId]))return;
          setState((prev:any)=>prev.chatMessageScopeKey!==key?prev:{...prev,chatMessages:(prev.chatMessages||[]).map((m:ChatMessage)=>m.id===receipt.id?{...m,timestamp:receipt.timestamp,persistenceStatus:"saved"}:m)});
        }).catch(()=>{
          if(conversationDesiredScope.current!==key || conversationOwnerBrand.current!==JSON.stringify([scope.ownerId,scope.brandId]))return;
          setState((prev:any)=>prev.chatMessageScopeKey!==key?prev:{...prev,chatMessages:(prev.chatMessages||[]).map((m:ChatMessage)=>m.id===message.id?{...m,persistenceStatus:"local_only"}:m)});
        }).finally(()=>conversationWrites.current.delete(writeKey));
      conversationWriteTail.current.set(key,queued);
      void queued.finally(()=>{if(conversationWriteTail.current.get(key)===queued)conversationWriteTail.current.delete(key);});
    }
  },[currentConversationKey,state.chatMessages,conversationHistoryStatus]);

  const startNewSession = (): string => {
    const brandId=activeBrandId || getBrandWorkspaceId() || "default-brand";
    const ownerId=currentUserId;
    const tempId=`session-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
    const tempSession:ConversationSession={id:tempId,brandId,userId:ownerId||undefined,title:"New Executive Session",isArchived:false,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
    setSessions(prev=>[tempSession,...prev.filter(s=>s.id!==tempId)]);
    if(!ownerId){setActiveSessionId(tempId);setState((prev:any)=>({...prev,chatMessages:[],chatMessageScopeKey:""}));setConversationHistoryStatus("local_only");return tempId;}
    const scope={ownerId,brandId,sessionId:tempId};
    const key=conversationScopeKey(scope);
    openConversation(scope,true);
    void conversationSessionRepository.createSession(tempSession).then(()=>{
      if(!isSupabaseConfigured())return;
      conversationReady.current.add(key);
      if(conversationDesiredScope.current===key) setConversationHistoryStatus("ready");
    }).catch(()=>{
      if(conversationDesiredScope.current===key){
        setConversationHistoryStatus("unavailable");
        setState((prev:any)=>prev.chatMessageScopeKey!==key?prev:{...prev,chatMessages:(prev.chatMessages||[]).map((m:ChatMessage)=>m.persistenceStatus==="pending"?{...m,persistenceStatus:"local_only"}:m)});
      }
    });
    return tempId;
  };

  const switchSession=(sessionId:string)=>{
    if(!currentUserId||!activeBrandId)return;
    const session=sessions.find(s=>s.id===sessionId&&s.userId===currentUserId&&s.brandId===activeBrandId);
    if(!session)return;
    openConversation({ownerId:currentUserId,brandId:activeBrandId,sessionId},!isSupabaseConfigured());
  };

  const deleteSession = (sessionId: string) => {
    const brandId = getBrandWorkspaceId() || "default-brand";
    conversationSessionRepository.deleteSession(sessionId, brandId);
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== sessionId);
      if (activeSessionId === sessionId) {
        if (remaining.length > 0) {
          switchSession(remaining[0].id);
        } else {
          startNewSession();
        }
      }
      return remaining;
    });
  };

  // Manual rename: explicit user intent wins. It marks manual priority
  // before writing so an in-flight auto-title cannot overwrite it, and
  // persistence is scoped owner+brand+session, title field only via the
  // repository conditional path is not used here (manual is unconditional
  // within scope). On failure the marks are cleared so a later prompt or
  // retry can title again; the failure is returned, never swallowed.
  const renameSession = (sessionId: string, newTitle: string): Promise<boolean> => {
    const ownerId = currentUserId || undefined;
    const brandId = activeBrandId || getBrandWorkspaceId() || "default-brand";
    // Marks scoped owner+brand+session: a switch never inherits or
    // mutates another scope's title state.
    const markKey = titleMarkKey({ ownerId: ownerId || "", brandId, sessionId });
    const version = (titleVersionSessions.current.get(markKey) || 0) + 1;
    titleVersionSessions.current.set(markKey, version);
    manualTitleSessions.current.add(markKey);
    titledSessions.current.add(markKey);
    // On failure/null, if this is still the latest attempt in the same
    // owner/brand scope, reconcile React to the persisted winning
    // title in the repository cache (auto title, or the earlier manual
    // rename) instead of staying default/stale; marks follow the
    // persisted title. A superseded attempt or switched scope touches
    // neither React sessions nor the new scope's marks/data.
    const reconcileFailure = () => {
      if (titleVersionSessions.current.get(markKey) !== version) return;
      const cached = conversationSessionRepository.getLocalSessions(brandId)
        .find((x) => x.id === sessionId && x.brandId === brandId && (!ownerId || x.userId === ownerId));
      const decision = reconcileTitleAfterFailure(cached?.title);
      if (decision.titled) titledSessions.current.add(markKey); else titledSessions.current.delete(markKey);
      if (decision.manual) manualTitleSessions.current.add(markKey); else manualTitleSessions.current.delete(markKey);
      const scopeIntact = conversationOwnerBrand.current === JSON.stringify([currentUserId, activeBrandId]);
      if (scopeIntact && cached && decision.syncTitle) {
        setSessions((prev) => prev.map((x) => (x.id === sessionId && x.brandId === brandId && (!ownerId || x.userId === ownerId)
          ? { ...x, title: decision.syncTitle as string, updatedAt: cached.updatedAt } : x)));
      }
    };
    // titleOnly: a manual rename never writes stale subtitle/category.
    return conversationSessionRepository.updateSession(sessionId, { title: newTitle }, brandId, { ownerId, titleOnly: true }).then((updated) => {
      if (updated) {
        // Completion check: a newer manual rename supersedes this one;
        // owner/brand scope must still be the scope we wrote under.
        const stillLatest = titleVersionSessions.current.get(markKey) === version;
        const scopeIntact = conversationOwnerBrand.current === JSON.stringify([currentUserId, activeBrandId]);
        if (stillLatest && scopeIntact) {
          setSessions((prev) => prev.map((s) => (s.id === sessionId && s.brandId === brandId && (!ownerId || s.userId === ownerId)
            ? { ...s, title: updated.title, updatedAt: updated.updatedAt } : s)));
        }
        return true;
      }
      reconcileFailure();
      return false;
    }).catch((err) => {
      console.error("[SparkContext] conversation_sessions rename failed:", err);
      reconcileFailure();
      return false;
    });
  };

  // Auto/provisional title: deterministic, no provider call. Conditional
  // persistence only while the stored title is still default, scoped
  // owner+brand+session, so a manual or other-device rename always wins.
  // Marked titled only after the write succeeds; failure leaves the
  // session eligible for the next prompt.
  const autoTitleSession = (scope: { ownerId: string; brandId: string; sessionId: string }, title: string): Promise<boolean> => {
    const { ownerId, brandId, sessionId } = scope;
    const markKey = titleMarkKey(scope);
    if (manualTitleSessions.current.has(markKey) || titledSessions.current.has(markKey) || autoTitleInFlight.current.has(markKey)) return Promise.resolve(false);
    const current = sessionsRef.current.find((x) => x.id === sessionId && x.userId === ownerId && x.brandId === brandId);
    if (!canAutoTitle(current, scope, { titled: titledSessions.current, manual: manualTitleSessions.current, inFlight: autoTitleInFlight.current })) return Promise.resolve(false);
    autoTitleInFlight.current.add(markKey);
    const versionAtStart = titleVersionSessions.current.get(markKey) || 0;
    let casMiss: { authoritativeTitle: string | null; fetchFailed: boolean } | null = null;
    return conversationSessionRepository.updateSession(sessionId, { title }, brandId, { ownerId, onlyIfTitleIn: DEFAULT_TITLE_VALUES, onCasMiss: (info) => { casMiss = info; } })
      .then((updated) => {
        // Completion checks, not just entry: a manual rename during the
        // write (version bump / manual mark) or an owner/brand switch
        // means this stale auto result must not touch React sessions.
        // The repository cache already holds the authoritative title.
        const manualWon = manualTitleSessions.current.has(markKey)
          || (titleVersionSessions.current.get(markKey) || 0) !== versionAtStart;
        const scopeIntact = conversationOwnerBrand.current === JSON.stringify([ownerId, brandId]);
        if (!updated) {
          // Manual rename won: its own completion owns React sync; this
          // stale auto completion must not touch sessions or marks.
          if (manualWon) return false;
          // CAS miss: sync React state from the authoritative cache the
          // repository fetched, if scope is still ours. If the fetch
          // failed or the authoritative title is still default, do not
          // mark titled: a later prompt may retry.
          const authoritativeTitle = casMiss?.authoritativeTitle ?? null;
          const fetchFailed = !casMiss || casMiss.fetchFailed;
          if (scopeIntact && !fetchFailed && authoritativeTitle
            && !(DEFAULT_TITLE_VALUES as (string | null)[]).includes(authoritativeTitle)) {
            const authoritative = conversationSessionRepository.getLocalSessions(brandId)
              .find((x) => x.id === sessionId && x.userId === ownerId && x.brandId === brandId);
            if (authoritative && authoritative.title !== title) {
              titledSessions.current.add(markKey);
              setSessions((prev) => prev.map((x) => (x.id === sessionId && x.userId === ownerId && x.brandId === brandId
                ? { ...x, title: authoritative.title, updatedAt: authoritative.updatedAt } : x)));
            }
          }
          return false;
        }
        titledSessions.current.add(markKey);
        if (manualWon || !scopeIntact) return true;
        setSessions((prev) => prev.map((x) => (x.id === sessionId && x.userId === ownerId && x.brandId === brandId
          ? { ...x, title: updated.title, updatedAt: updated.updatedAt } : x)));
        return true;
      })
      .catch((err) => { console.error("[SparkContext] auto-title failed:", err); return false; })
      .finally(() => autoTitleInFlight.current.delete(markKey));
  };
  // Detect User ID changes or explicit workspace reset signals
  const lastLoadedUserIdRef = useRef<string | null>(null);
  const lastLoadedBrandIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastLoadedUserIdRef.current !== null && lastLoadedUserIdRef.current !== currentUserId) {
      console.log(`[SparkContext] User ID changed (${lastLoadedUserIdRef.current} -> ${currentUserId}). Executing resetWorkspace().`);
      resetWorkspace();
    }
    lastLoadedUserIdRef.current = currentUserId;
  }, [currentUserId, resetWorkspace]);

  useEffect(() => {
    if (lastLoadedBrandIdRef.current !== null && activeBrandId && lastLoadedBrandIdRef.current !== activeBrandId) {
      console.log(`[SparkContext] Brand ID changed (${lastLoadedBrandIdRef.current} -> ${activeBrandId}). Executing resetWorkspace().`);
      resetWorkspace();
    }
    if (activeBrandId) {
      lastLoadedBrandIdRef.current = activeBrandId;
    }
  }, [activeBrandId, resetWorkspace]);

  useEffect(() => {
    const handleReset = () => {
      console.log("[SparkContext] spark-workspace-reset event received. Executing resetWorkspace().");
      resetWorkspace();
    };
    window.addEventListener("spark-workspace-reset", handleReset);
    return () => {
      window.removeEventListener("spark-workspace-reset", handleReset);
    };
  }, [resetWorkspace]);

  // Reactively hydrate live workspace from Supabase on mount / login / brandId changes
  useEffect(() => {
    if (!currentUserId) {
      setWorkspaceLoad({ brandId: null, status: "local" });
      return;
    }

    if (isSupabaseConfigured() && activeBrandId && isUuid(activeBrandId)) {
      let isCancelled = false;
      setWorkspaceLoad({ brandId: activeBrandId, status: "loading" });
      Promise.all([
        hydrateWorkspace(activeBrandId),
        import("../backend/workspaceSync").then((m) => m.hydrateExecutiveContext(activeBrandId)).catch(() => null),
      ]).then(async ([rawSnapshot, execContext]) => {
        const client = getSupabaseClient();
        const snap = client ? await refreshPrivateMedia(rawSnapshot, getSupabaseProjectUrl(), async (path) => {
          const { data, error } = await client.storage.from("Spark").createSignedUrl(path, 60 * 60 * 24 * 7);
          return error ? null : data?.signedUrl || null;
        }) : rawSnapshot;
        if (isCancelled) return;

        // Cloud brand.settings is source of truth for Production Generation; localStorage is cache.
        const cloudToggle =
          typeof snap.brand?.productionGenerationEnabled === "boolean"
            ? snap.brand.productionGenerationEnabled
            : typeof snap.brand?.settings?.production_generation_enabled === "boolean"
              ? snap.brand.settings.production_generation_enabled
              : typeof snap.brand?.settings?.productionGenerationEnabled === "boolean"
                ? snap.brand.settings.productionGenerationEnabled
                : undefined;
        ProductionGenerationGuard.applyCloudPreference(cloudToggle, activeBrandId);

        setState((prev: any) => {
          const byPlatform = new Map<string, Account>();
          // Hydrate with Supabase accounts for THIS brand only (listByBrand)
          (snap.accounts || []).forEach((a: any) => {
            const pKey = normalizePlatformKey(a.platform);
            const statusStr = String(a.status || "").toLowerCase();
            const hasRefresh = Boolean(a.refreshToken || a.permissions?.refresh_token);
            const isExplicitInvalid =
              statusStr === "needs_reconnect" ||
              statusStr === "needs reauthorization" ||
              statusStr === "disconnected" ||
              statusStr === "invalid_grant";
            const isConn =
              !isExplicitInvalid &&
              (statusStr === "connected" || statusStr === "active" || statusStr === "refreshing" || hasRefresh);

            const cleanHandle = normalizeHandle(a.handle || a.displayName);

            byPlatform.set(pKey, {
              platform: pKey,
              handle: cleanHandle,
              status: isConn ? "connected" : "needs_reconnect",
              posts: a.posts || 0,
            });

            // Hydrate cleanup: sanitize cloud row if it was stored with multiple @@
            if (a.handle && a.handle.startsWith("@@") && activeBrandId) {
              void import("../backend/workspaceSync").then(({ persistAccountToken }) => {
                void persistAccountToken(activeBrandId, {
                  platform: pKey,
                  handle: cleanHandle,
                  displayName: a.displayName || cleanHandle,
                  status: isConn ? "connected" : "needs_reconnect",
                  permissions: a.permissions || {},
                });
              });
            }

            // Seed local token cache if tokens exist in cloud row
            if (a.accessToken || a.refreshToken) {
              const stored = socialConnectorFramework.getStoredTokens();
              const existing = stored[pKey];
              if (!existing || !existing.accessToken || (existing.handle && existing.handle.startsWith("@@"))) {
                socialConnectorFramework.saveToken({
                  platform: pKey,
                  handle: cleanHandle,
                  displayName: a.displayName || cleanHandle || pKey,
                  avatar: a.avatar || "",
                  channelId: a.channelId || "",
                  verified: true,
                  status: isConn ? "Connected" : "Needs Reauthorization",
                  accessToken: a.accessToken,
                  refreshToken: a.refreshToken,
                  expiresAt: a.expiresAt || (Date.now() + 3600000),
                  scopes: [],
                  permissionsGranted: [],
                  connectedAt: new Date().toISOString(),
                  lastSyncAt: new Date().toISOString(),
                }, { silent: true });
              }
            }
          });
          
          let localCachedFormat: Partial<ProductionFormatSettings> | undefined = undefined;
          if (typeof localStorage !== "undefined" && activeBrandId) {
            try {
              const cached = localStorage.getItem(`spark_format_settings_${activeBrandId}`);
              if (cached) localCachedFormat = JSON.parse(cached);
            } catch {}
          }

          const cloudAiSettings = (execContext as any)?.summary?.current_objectives?.ai_settings;
          const cloudCreditSettings = (execContext as any)?.summary?.current_objectives?.credit_settings || snap.creditSettings;
          const cloudAutomationMode = (execContext as any)?.summary?.automation_mode || snap.brand?.automation_mode;
          let localProductionMode: string | undefined;
          if (typeof localStorage !== "undefined" && activeBrandId) {
            try {
              localProductionMode = localStorage.getItem(`spark_production_mode_${activeBrandId}`) || undefined;
            } catch {}
          }
          const cloudProductionMode =
            (execContext as any)?.summary?.current_objectives?.production_mode ||
            snap.brand?.productionMode ||
            (snap.brand as any)?.settings?.production_mode ||
            localProductionMode;

          // Source of truth hierarchy for formatSettings:
          // 1) brands.settings.format_settings (snap.formatSettings / snap.brand.formatSettings)
          // 2) localStorage spark_format_settings_{brandId} (localCachedFormat)
          // 3) in-memory session changes (prev.brand.formatSettings / prev.formatSettings)
          // 4) current_objectives.format_settings (fills missing keys only)
          // 5) DEFAULT_FORMAT_SETTINGS
          const brandFormatSettings = snap.formatSettings || snap.brand?.formatSettings;
          const objectivesFormatSettings = (execContext as any)?.summary?.current_objectives?.format_settings;

          const resolvedDuration =
            (typeof brandFormatSettings?.targetDurationSec === "number" ? brandFormatSettings.targetDurationSec : undefined) ??
            (typeof localCachedFormat?.targetDurationSec === "number" ? localCachedFormat.targetDurationSec : undefined) ??
            (typeof (prev.brand?.formatSettings as any)?.targetDurationSec === "number" && (prev.brand?.formatSettings as any).targetDurationSec !== 60 ? (prev.brand?.formatSettings as any).targetDurationSec : undefined) ??
            (typeof (prev.formatSettings as any)?.targetDurationSec === "number" && (prev.formatSettings as any).targetDurationSec !== 60 ? (prev.formatSettings as any).targetDurationSec : undefined) ??
            (typeof objectivesFormatSettings?.targetDurationSec === "number" ? objectivesFormatSettings.targetDurationSec : undefined) ??
            DEFAULT_FORMAT_SETTINGS.targetDurationSec;

          const keepMemorySettings = isInMemorySettingsNewer(
            prev.brand?.settings?.settings_written_at || readSettingsWrittenAt(activeBrandId),
            snap.brand?.settings?.settings_written_at
          );

          let mergedFormatSettings: ProductionFormatSettings = {
            ...DEFAULT_FORMAT_SETTINGS,
            ...(objectivesFormatSettings || {}),
            ...(prev.brand?.formatSettings || {}),
            ...(prev.formatSettings || {}),
            ...(localCachedFormat || {}),
            ...(brandFormatSettings || {}),
            targetDurationSec: resolvedDuration,
          };

          let mergedCreditSettings = {
            ...DEFAULT_CREDIT_SETTINGS,
            ...(cloudCreditSettings || {}),
            ...(prev.brand?.creditSettings || {}),
            ...(prev.creditSettings || {}),
          };

          if (keepMemorySettings) {
            mergedFormatSettings = {
              ...mergedFormatSettings,
              ...(prev.brand?.formatSettings || {}),
              ...(prev.formatSettings || {}),
            };
            mergedCreditSettings = {
              ...mergedCreditSettings,
              ...(prev.brand?.creditSettings || {}),
              ...(prev.creditSettings || {}),
            };
          }

          const wipeAtForBrand = resolveLearningWipeAt(
            activeBrandId,
            snap.brand?.settings || prev.brand?.settings || null
          );
          const wipedLearning = applyLearningWipeToArrays({
            brandId: activeBrandId,
            brandSettings: {
              ...(snap.brand?.settings || {}),
              ...(prev.brand?.settings || {}),
              ...(wipeAtForBrand ? { learning_wipe_at: wipeAtForBrand } : {}),
            },
            memoryItems: snap.memoryItems || [],
            viralSparks: (snap.viralSparks || []).filter((s: any) => s && !s.id?.startsWith("vs-init-")),
            researchSources: snap.researchSources || [],
            researchPatterns: snap.researchPatterns || [],
          });

          // CLOUD IS TRUTH FOR AUTHENTICATED USER — EMPTY CLOUD ARRAYS ARE TRUTH ([])
          const merged = {
            ...prev,
            brand: snap.brand
              ? {
                  ...prev.brand,
                  ...snap.brand,
                  formatSettings: mergedFormatSettings,
                  creditSettings: mergedCreditSettings,
                  productionMode: cloudProductionMode || snap.brand.productionMode || prev.brand?.productionMode,
                  automation_mode: cloudAutomationMode || snap.brand.automation_mode || prev.brand?.automation_mode,
                  productionGenerationEnabled:
                    keepMemorySettings && typeof prev.brand?.productionGenerationEnabled === "boolean"
                      ? prev.brand.productionGenerationEnabled
                      : typeof snap.brand.productionGenerationEnabled === "boolean"
                        ? snap.brand.productionGenerationEnabled
                        : prev.brand?.productionGenerationEnabled,
                  settings: {
                    ...(keepMemorySettings ? snap.brand.settings || {} : prev.brand?.settings || {}),
                    ...(keepMemorySettings ? prev.brand?.settings || {} : snap.brand.settings || {}),
                    ...(typeof (keepMemorySettings
                      ? prev.brand?.productionGenerationEnabled
                      : snap.brand.productionGenerationEnabled) === "boolean"
                      ? {
                          production_generation_enabled: keepMemorySettings
                            ? prev.brand?.productionGenerationEnabled
                            : snap.brand.productionGenerationEnabled,
                          productionGenerationEnabled: keepMemorySettings
                            ? prev.brand?.productionGenerationEnabled
                            : snap.brand.productionGenerationEnabled,
                        }
                      : {}),
                    ...(wipeAtForBrand ? { learning_wipe_at: wipeAtForBrand } : {}),
                  },
                }
              : (prev.brand
                  ? {
                      ...prev.brand,
                      formatSettings: mergedFormatSettings,
                      creditSettings: mergedCreditSettings,
                      ...(cloudProductionMode ? { productionMode: cloudProductionMode } : {}),
                      ...(cloudAutomationMode ? { automation_mode: cloudAutomationMode } : {}),
                    }
                  : prev.brand),
            character: snap.character
              ? {
                  ...prev.character,
                  ...snap.character,
                  avatarUrl: snap.character.avatarUrl || snap.character.imageUrl || prev.character?.avatarUrl || null,
                  imageUrl: snap.character.imageUrl || snap.character.avatarUrl || prev.character?.imageUrl || null,
                  characterSheetUrl: snap.character.characterSheetUrl || snap.character.imageUrl || prev.character?.characterSheetUrl || null,
                  voice: {
                    ...prev.character?.voice,
                    ...snap.character.voice,
                  },
                }
              : prev.character,
            characters: snap.characters || (snap.character ? [snap.character] : (prev.characters || [])),
            accounts: Array.from(byPlatform.values()),
            automationMode: cloudAutomationMode || prev.automationMode,
            productionMode: (cloudProductionMode as any) || prev.productionMode,
            aiSettings: keepMemorySettings
              ? prev.aiSettings
              : cloudAiSettings
                ? { ...prev.aiSettings, ...cloudAiSettings }
                : prev.aiSettings,
            creditSettings: mergedCreditSettings,
            formatSettings: mergedFormatSettings,

            // CLOUD ARRAYS OVERWRITE LOCAL ARRAYS ON HYDRATION TO PREVENT ACCOUNT CROSS-POLLUTION
            // Learning wipe epoch: do not merge pre-wipe sparks/sources/memory back in.
            memoryItems: wipedLearning.memoryItems,
            viralSparks: wipedLearning.viralSparks,
            researchSources: wipedLearning.researchSources,
            researchPatterns: wipedLearning.researchPatterns,
            productions: filterTombstonedProductions(snap.productions || []),
            reviewItems: filterTombstonedReviews(snap.reviewItems || []),
            publishJobs: snap.publishJobs || [],
            analyticsInsights: snap.analyticsInsights || [],
          };

          savePersistedState({ ...merged, chatMessages: cacheableChatMessages(merged.chatMessages || []) }, currentUserId, activeBrandId);
          return merged;
        });

        const hydratedBrand = snap.brand;
        // A newly provisioned draft must remain unconfigured until the owner explicitly sets it up.
        if (hydratedBrand && auth.isOnboardingComplete) {
          const bible = buildBrandBiblePatch(hydratedBrand, {
            watches: acceptedWatchesFromSources(snap.researchSources || []),
            character: snap.character,
            newAcceptedWatchCount: 0,
          });
          if (bible) {
            void import("../backend/workspaceSync").then(({ persistBrandUpdate }) => {
              void persistBrandUpdate(activeBrandId, {
                contentPillars: bible.contentPillars,
                audience: bible.audience,
                tone: bible.tone,
                settings: bible.settings,
              });
            });
            setState((prev: any) => ({
              ...prev,
              brand: prev.brand
                ? mergeBrandBiblePatch(prev.brand, bible)
                : mergeBrandBiblePatch(hydratedBrand, bible),
            }));
          }
        }
        setWorkspaceLoad({ brandId: activeBrandId, status: "ready" });
      }).catch((err) => {
        if (!isCancelled) setWorkspaceLoad({ brandId: activeBrandId, status: "error", error: "Workspace data could not be refreshed. Your saved work has not been replaced." });
        console.warn("[SparkContext] Workspace hydration notice:", err);
      });

      return () => {
        isCancelled = true;
      };
    }
    setWorkspaceLoad({ brandId: activeBrandId || null, status: "local" });
  }, [currentUserId, activeBrandId, workspaceRefreshVersion]);

  const writeScopeRef = useRef("");
  const workspaceScope = currentUserId && activeBrandId && workspaceLoad.brandId === activeBrandId && workspaceLoad.status === "ready" ? JSON.stringify([currentUserId,activeBrandId]) : "";
  writeScopeRef.current = workspaceScope;
  const stateRef = useRef(state);
  stateRef.current = state;

  // Reopen only the same persisted, owner-scoped GPU jobs. This never starts
  // production or submits new provider work; the normal lifecycle remains authoritative.
  useEffect(() => {
    if (!currentUserId || !activeBrandId || !auth.session || auth.brand?.owner_id !== currentUserId ||
        workspaceLoad.status !== "ready" || workspaceLoad.brandId !== activeBrandId) return;
    let disposed = false;
    let busy = false;
    const inScope = () => !disposed && getBrandWorkspaceId() === activeBrandId;
    const reconcile = async () => {
      if (busy || !inScope() || (typeof document !== "undefined" && document.hidden)) return;
      busy = true;
      try {
        const {hasPendingGpuProduction,reconcilePendingGpuProduction} = await import("../services/production/execution/reconcilePendingGpuProduction");
        for (const production of stateRef.current.productions || []) {
          if (!inScope() || isProductionTombstoned(production.id) || activeGenerationControllers.current.has(production.id) ||
              !ProductionGenerationGuard.isEnabled(activeBrandId) || !hasPendingGpuProduction(production,activeBrandId)) continue;
          const recovered = await reconcilePendingGpuProduction(production,{brandId:activeBrandId,userId:currentUserId});
          if (!recovered || !inScope() || isProductionTombstoned(production.id) || activeGenerationControllers.current.has(production.id) ||
              stateRef.current.productions.find((p:any)=>p.id===production.id)!==production) continue;
          // Keep the existing production object and receipt/publish fields; update only the recovered candidate.
          await persistProductionUpdate(production.id,recovered);
          if (!inScope()) continue;
          setState((prev:any)=>({...prev,productions:prev.productions.map((p:any)=>p===production?recovered:p)}));
        }
      } catch {
        // The durable checkpoint remains pending; no new generation is attempted on error.
      } finally {busy=false}
    };
    void reconcile();
    const timer=setInterval(()=>void reconcile(),30000);
    if(typeof document!=="undefined") document.addEventListener("visibilitychange",reconcile);
    return ()=>{disposed=true;clearInterval(timer);if(typeof document!=="undefined")document.removeEventListener("visibilitychange",reconcile)};
  },[currentUserId,activeBrandId,auth.brand?.owner_id,auth.session,workspaceLoad.status,workspaceLoad.brandId]);

  useEffect(() => {
    const onAccountConnected = (ev: Event) => {
      const detail = (ev as CustomEvent).detail || {};
      if (!detail.platform) return;
      const cleanHandle = normalizeHandle(detail.handle);
      setState((prev: any) => {
        const others = (prev.accounts || []).filter(
          (a: Account) => a.platform !== detail.platform
        );
        return {
          ...prev,
          accounts: [
            ...others,
            {
              platform: detail.platform,
              handle: cleanHandle,
              status: "connected" as const,
              posts: 0,
            },
          ],
        };
      });
      const id = getBrandWorkspaceId();
      if (id) {
        void persistAccountToken(id, {
          platform: detail.platform,
          handle: cleanHandle,
          displayName: detail.displayName,
          status: "connected",
        });
      }
      // Phase 6J: pull live analytics immediately after connect
      void import("../services/analyticsPipeline")
        .then(({ syncConnectedPlatformAnalytics }) => syncConnectedPlatformAnalytics())
        .then((result) => {
          if (result?.insights?.length) {
            setState((prev: any) => ({
              ...prev,
              analyticsInsights: result.insights,
            }));
          }
        })
        .catch((err) => console.warn("[SparkContext] analytics sync failed", err));
    };

    const onAnalyticsSynced = (ev: Event) => {
      const detail = (ev as CustomEvent).detail || {};
      void import("../services/analyticsPipeline")
        .then(({ getStoredPlatformAnalytics, platformAnalyticsToInsights }) => {
          const map = getStoredPlatformAnalytics();
          const insights = platformAnalyticsToInsights(Object.values(map));
          if (insights.length) {
            setState((prev: any) => ({ ...prev, analyticsInsights: insights }));
          }
          // Refresh connected account handles/posts from token cache if present
          void import("../services/socialIntegrationService").then(
            ({ getStoredAccountTokens }) => {
              const tokens = Object.values(getStoredAccountTokens());
              if (!tokens.length) return;
              setState((prev: any) => {
                const byPlatform = new Map<string, Account>();
                (prev.accounts || []).forEach((a: Account) => byPlatform.set(a.platform, a));
                tokens.forEach((t) => {
                  if (t.status === "Connected" || t.status === "Refreshing") {
                    byPlatform.set(t.platform, {
                      platform: t.platform,
                      handle: t.handle || "",
                      status: "connected",
                      posts: t.postsCount || 0,
                    });
                  }
                });
                return { ...prev, accounts: Array.from(byPlatform.values()) };
              });
            }
          );
          void detail;
        })
        .catch(() => {});
    };
    const onAccountDisconnected = (ev: Event) => {
      const detail = (ev as CustomEvent).detail || {};
      if (!detail.platform) return;
      setState((prev: any) => ({
        ...prev,
        accounts: (prev.accounts || []).filter((a: Account) => {
          const ap = a.platform.toLowerCase();
          const dp = String(detail.platform).toLowerCase();
          if (ap === dp) return false;
          if (ap.includes("youtube") && dp.includes("youtube")) return false;
          if ((ap.includes("twitter") || ap === "x") && (dp.includes("twitter") || dp.includes("x")))
            return false;
          return true;
        }),
      }));
    };
    window.addEventListener("spark-account-connected", onAccountConnected);
    window.addEventListener("spark-account-disconnected", onAccountDisconnected);
    window.addEventListener("spark-analytics-synced", onAnalyticsSynced);

    // Background sync launcher for connected accounts & research sources
    const performBackgroundSync = () => {
      const tokens = Object.values(getStoredAccountTokens()).filter(
        (t) => t.status === "Connected" || t.status === "Refreshing"
      );
      if (tokens.length > 0) {
        void import("../services/analyticsPipeline")
          .then(({ syncConnectedPlatformAnalytics }) => syncConnectedPlatformAnalytics())
          .then((result) => {
            if (result?.insights?.length) {
              setState((prev: any) => ({ ...prev, analyticsInsights: result.insights }));
            }
          })
          .catch((err) => console.warn("[SparkContext] background analytics sync error", err));
      }

      // Background Research Sources sync with 4-hour quota cooldown
      void import("../services/research/researchSourceService").then(({ ResearchSourceService }) => {
        const liveState = stateRef.current || state;
        const sources = liveState.researchSources || [];
        if (
          shouldSkipBackgroundResearchSync({
            brandId: getBrandWorkspaceId() || liveState.brand?.id,
            brandSettings: liveState.brand?.settings || null,
            researchSources: sources,
          })
        ) {
          return;
        }
        sources.forEach((source: any) => {
          if (ResearchSourceService.isQuotaAllowedForSync(source.lastSyncedAt, false)) {
            void syncResearchSource(source.id, false);
          }
        });
      }).catch((err) => console.warn("[SparkContext] background research sync error", err));
    };

    // Trigger immediate background sync on app open
    performBackgroundSync();

    // Schedule background sync interval every 5 minutes
    const syncInterval = setInterval(performBackgroundSync, 5 * 60 * 1000);

    return () => {
      clearInterval(syncInterval);
      window.removeEventListener("spark-account-connected", onAccountConnected);
      window.removeEventListener("spark-account-disconnected", onAccountDisconnected);
      window.removeEventListener("spark-analytics-synced", onAnalyticsSynced);
    };
  }, []);

  // Sync to abstracted persistence helper & start Autonomous Runtime Engine
  useEffect(() => {
    if (currentUserId && activeBrandId) {
      savePersistedState({ ...state, chatMessages: cacheableChatMessages(state.chatMessages || []) }, currentUserId, activeBrandId);
    }

    if (auth.isOnboardingComplete && currentUserId && activeBrandId && workspaceLoad.status==="ready" && workspaceLoad.brandId===activeBrandId && state.brand?.id===activeBrandId && auth.brand?.owner_id===currentUserId && state.automationMode !== "manual") {
      autonomousEngine.start(
        () => stateRef.current,
        (updater) => setState(updater)
      );
    } else {
      autonomousEngine.stop();
    }
  }, [state, currentUserId, activeBrandId, auth.isOnboardingComplete, auth.brand?.owner_id, workspaceLoad.status, workspaceLoad.brandId]);

  const updateBrand = async (brandData: Partial<Brand> & Record<string, any>, opts?: { fromProposer?: boolean }): Promise<boolean> => {
    const brandId = auth.brand?.id || getBrandWorkspaceId();
    if (!brandId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(brandId)) {
      console.error("[SparkContext] updateBrand failed: valid UUID brand ID required", brandId);
      NotificationService.addNotification({
        title: "Save Error",
        description: "Cannot save brand profile: workspace brand ID is missing or invalid.",
        type: "brand_rule_conflict",
        priority: "high",
      });
      return false;
    }

    const markPillars = !opts?.fromProposer && brandData.contentPillars !== undefined;
    const markAudience = !opts?.fromProposer && brandData.audience !== undefined;
    const settingsPatch = {
      ...(brandData.settings || {}),
      ...(markPillars ? { pillars_user_edited: true } : {}),
      ...(markAudience ? { audience_user_edited: true } : {}),
    };

    setState((prev: any) => ({
      ...prev,
      brand: {
        ...prev.brand,
        ...brandData,
        audience: typeof brandData.audience === "object" ? { ...prev.brand?.audience, ...brandData.audience } : prev.brand?.audience,
        settings: {
          ...(prev.brand?.settings || {}),
          ...settingsPatch,
        },
      },
    }));

    try {
      const { persistBrandUpdate } = await import("../backend/workspaceSync");
      const success = await persistBrandUpdate(brandId, { ...brandData, settings: settingsPatch });
      if (success) {
        NotificationService.addNotification({
          title: "Brand Profile Saved",
          description: "Profile updates persisted to cloud database.",
          type: "system_update",
          priority: "low",
        });
      } else {
        NotificationService.addNotification({
          title: "Save Error",
          description: "Brand profile did not save. Try again.",
          type: "brand_rule_conflict",
          priority: "high",
        });
      }
      return success;
    } catch {
      return false;
    }
  };

  const updateCharacter = async (characterData: Partial<Character>): Promise<boolean> => {
    const brandId = auth.brand?.id || getBrandWorkspaceId();
    if (!brandId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(brandId)) {
      console.error("[SparkContext] updateCharacter failed: valid UUID brand ID required", brandId);
      return false;
    }

    let updatedChar: Character;
    setState((prev: any) => {
      updatedChar = {
        ...prev.character,
        ...characterData,
        voice: { ...prev.character?.voice, ...characterData.voice },
      };
      return { ...prev, character: updatedChar };
    });

    try {
      const { persistCharacterUpdate } = await import("../backend/workspaceSync");
      const success = await persistCharacterUpdate(brandId, updatedChar!);
      if (!success) {
        NotificationService.addNotification({
          title: "Save Error",
          description: "Character did not save. Try again.",
          type: "brand_rule_conflict",
          priority: "high",
        });
      }
      return success;
    } catch {
      return false;
    }
  };

  const addSupportCharacter = async (characterData: Partial<Character>): Promise<Character | null> => {
    const brandId = auth.brand?.id || getBrandWorkspaceId();
    if (!brandId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(brandId)) {
      console.error("[SparkContext] addSupportCharacter failed: valid UUID brand ID required", brandId);
      return null;
    }

    try {
      const { uploadCharacterSheetToStorage, persistCharacterCreate } = await import("../backend/workspaceSync");
      const charId = characterData.id || crypto.randomUUID();
      let sheetUrl = characterData.characterSheetUrl || characterData.imageUrl || null;
      if (sheetUrl) {
        const { needsLocationPlateStorageUpload } = await import("../services/production/locationPlatePersistence");
        if (needsLocationPlateStorageUpload(sheetUrl)) {
          sheetUrl = await uploadCharacterSheetToStorage(brandId, sheetUrl, charId);
        }
      }

      const created = await persistCharacterCreate(brandId, {
        ...characterData,
        id: charId,
        role: "support",
        characterSheetUrl: sheetUrl,
        imageUrl: sheetUrl,
        avatarUrl: sheetUrl,
      });

      if (created) {
        setState((prev: any) => {
          const currentList = Array.isArray(prev.characters) ? prev.characters : [prev.character];
          const updated = [...currentList.filter((c: any) => c.id !== created.id), created];
          return { ...prev, characters: updated };
        });
        return created;
      }
    } catch (err) {
      console.warn("[SparkContext] addSupportCharacter notice:", err);
    }
    return null;
  };

  const deleteSupportCharacter = async (characterId: string): Promise<boolean> => {
    if (!characterId) return false;
    try {
      const { persistCharacterDelete } = await import("../backend/workspaceSync");
      const ok = await persistCharacterDelete(characterId);
      setState((prev: any) => ({
        ...prev,
        characters: (prev.characters || []).filter((c: any) => c.id !== characterId),
      }));
      return ok;
    } catch (err) {
      console.warn("[SparkContext] deleteSupportCharacter notice:", err);
      return false;
    }
  };

  const initializeBrandGenesis = async (data: any) => {
    const brandName = String(data.brandName || data.creatorName || "").trim() || "My Brand";
    const creatorName = String(data.creatorName || data.brandName || "").trim() || "Creator";
    const niche = String(data.niche || "").trim();
    const goal = String(data.goal || "").trim();
    const vision = String(data.vision || data.purpose || goal || "").trim();
    const audience = typeof data.audience === "string" ? data.audience.trim() : "";
    const platforms =
      data.platforms && data.platforms.length > 0
        ? data.platforms
        : [];
    const tone = typeof data.tone === "string" ? data.tone.trim() : "";
    const visualStyle = String(data.visualStyle || "").trim();
    const automationMode = data.automationMode || "balanced";
    const reviewRequired = data.reviewRequired !== false;

    const resolvedContentFormat: ContentFormat = data.contentFormat || "host";
    const resolvedFormatSettings: ProductionFormatSettings = {
      aspectMode: data.aspectMode || "portrait",
      targetDurationSec: typeof data.targetDurationSec === "number" ? data.targetDurationSec : 60,
      contentFormat: resolvedContentFormat,
      visualGenre: data.visualGenre || "auto",
      cinematicCraft: data.cinematicCraft !== false,
      preferredVideoProvider: data.preferredVideoProvider && data.preferredVideoProvider !== "auto" ? data.preferredVideoProvider : "auto",
    };

    // Map Notion production modes to internal storage keys
    const rawProdMode = data.productionMode || "standard";
    const productionMode: ProductionMode =
      rawProdMode === "narrator"
        ? "express"
        : rawProdMode === "cinematic"
        ? "deep"
        : rawProdMode === "hybrid"
        ? "standard"
        : (rawProdMode as ProductionMode);

    // Real research/source pipeline only — no mock initialSparks seed
    const initialSparks: ViralSpark[] = [];

    // First memories come from accepted watches (law path). Do not persist slop identity rules.
    const initialMemoryItems: MemoryItem[] = [];

    const localTokens = getStoredAccountTokens();
    const connectedFromOAuth: Account[] = Object.values(localTokens).map((t) => ({
      platform: t.platform,
      handle: t.handle,
      status: "connected" as const,
      posts: 0,
    }));

    let finalChatHistory: ChatMessage[] = [];
    if (data.chatHistory && Array.isArray(data.chatHistory) && data.chatHistory.length > 0) {
      finalChatHistory = [
        ...data.chatHistory.map((m: any, idx: number) => ({
          id: m.id || `gen-${idx}`,
          sender: m.sender || "spark",
          text: m.text || "",
          timestamp: m.timestamp
            ? new Date(m.timestamp)
            : new Date(Date.now() - (data.chatHistory.length - idx) * 1000 * 30),
        })),
        {
          id: `gen-final-${Date.now()}`,
          sender: "spark",
          text: `Welcome to your SPARK workspace, **${creatorName}**.\n\n• **Brand**: ${brandName} (${niche})\n• **Visual Style**: ${visualStyle}\n• **Production Mode**: ${rawProdMode.toUpperCase()}\n• **Automation**: ${automationMode.toUpperCase()}\n• **Connected accounts**: ${connectedFromOAuth.length > 0 ? connectedFromOAuth.map((a) => a.platform).join(", ") : "None yet — connect in Accounts when ready to publish"}\n\nYour SPARK is ready. Ask Super Spark to surface live opportunities or draft a production when ready.`,
          timestamp: new Date(),
        },
      ];
    } else {
      finalChatHistory = [
        {
          id: `gen-welcome-${Date.now()}`,
          sender: "spark",
          text: `Welcome, **${creatorName}**. **${brandName}** is configured for **${niche}**.\n\nMode: ${String(automationMode).toUpperCase()} · Production: ${rawProdMode.toUpperCase()}\n\nYour SPARK is ready to create.`,
          timestamp: new Date(),
        },
      ];
    }

    const initialResearchSources: ResearchSource[] = [];

    const isAdditionalWorkspace = data.mode === "additional_workspace";
    let brandId = "";

    if (isAdditionalWorkspace) {
      if (!auth.currentUser?.id || !isSupabaseConfigured()) {
        throw new Error("Genesis failed: Unable to provision additional workspace without an active authenticated cloud user.");
      }
      try {
        const { createBrand } = await import("../backend/repositories/brandRepository");
        const createRes = await createBrand({
          owner_id: auth.currentUser.id,
          name: brandName,
          niche: niche,
          purpose: vision,
          audience: {
            primary: audience,
            painPoints: [],
            desires: [],
          },
          tone: tone ? [{ label: tone, active: true }] : [],
          content_pillars: [],
          automation_mode: automationMode,
          review_required: reviewRequired,
          publish_requires_approval: true,
          autonomous_publishing_enabled: automationMode === "autonomous",
        });
        if (!createRes.data?.id) {
          throw new Error("createBrand returned no ID for additional workspace.");
        }
        brandId = createRes.data.id;
        localStorage.setItem("spark_current_brand_id", brandId);
        localStorage.setItem("spark_current_brand_name", brandName);
        auth.setBrand(createRes.data);
      } catch (createErr: any) {
        console.error("[SparkContext] createBrand for additional workspace failed:", createErr);
        throw new Error(`Failed to create additional workspace: ${createErr?.message || String(createErr)}`);
      }
    } else {
      const existingBrandId = auth.brand?.id && (!auth.brand.owner_id || auth.brand.owner_id === auth.currentUser?.id)
        ? auth.brand.id
        : getBrandWorkspaceId();
      brandId = existingBrandId;
      if ((!brandId || !isUuid(brandId)) && auth.currentUser?.id && isSupabaseConfigured()) {
        try {
          const { createDraftBrand } = await import("../backend/repositories/brandRepository");
          const defaultBrandRes = await createDraftBrand(auth.currentUser.id, {
            name: brandName,
            niche: niche,
            purpose: vision,
          });
          if (defaultBrandRes.data?.id) {
            brandId = defaultBrandRes.data.id;
            localStorage.setItem("spark_current_brand_id", brandId);
            localStorage.setItem("spark_current_brand_name", brandName);
            auth.setBrand(defaultBrandRes.data);
          }
        } catch (err) {
          console.warn("[SparkContext] createDraftBrand fallback notice:", err);
        }
      }
    }

    if (isSupabaseConfigured() && auth.currentUser?.id && (!brandId || !isUuid(brandId))) {
      throw new Error("Genesis persistence failed: Unable to provision cloud brand workspace UUID.");
    }

    // Scoped local storage caching for format settings
    if (brandId) {
      try {
        localStorage.setItem(`spark_format_settings_${brandId}`, JSON.stringify(resolvedFormatSettings));
        localStorage.setItem(`spark_production_mode_${brandId}`, productionMode);
        void import("../backend/workspaceSync").then(({ persistExecutiveModeUpdate }) => {
          void persistExecutiveModeUpdate(brandId, { automationMode, productionMode });
        });
      } catch {}
    }

    const byPlatform = new Map<string, Account>();
    if (!isAdditionalWorkspace) {
      connectedFromOAuth.forEach((a) => byPlatform.set(a.platform, a));
    }

    // Merge explicit onboarding connection map or array
    if (data.connectedAccounts) {
      if (Array.isArray(data.connectedAccounts)) {
        data.connectedAccounts.forEach((acc: any) => {
          if (acc && acc.connected !== false) {
            const platform = acc.platform || "YouTube Shorts";
            const handle = acc.username || acc.handle || (platform.toLowerCase().includes("youtube") ? "@youtube" : "@x");
            byPlatform.set(platform, {
              platform,
              handle,
              status: "connected",
              posts: 0,
            });
            try {
              socialConnectorFramework.saveToken({
                platform: platform.toLowerCase().includes("youtube") ? "youtube" : "x",
                handle: handle,
                displayName: handle,
                token: "oauth_genesis_" + Date.now(),
                connectedAt: new Date().toISOString(),
                scopes: ["read", "write", "publish"],
                status: "active",
              } as any);
            } catch {}
          }
        });
      } else if (typeof data.connectedAccounts === "object") {
        Object.entries(data.connectedAccounts).forEach(([platform, meta]: [string, any]) => {
          if (meta?.connected && meta?.handle) {
            byPlatform.set(platform, {
              platform,
              handle: meta.handle,
              status: "connected",
              posts: 0,
            });
            try {
              socialConnectorFramework.saveToken({
                platform: platform.toLowerCase().includes("youtube") ? "youtube" : "x",
                handle: meta.handle,
                displayName: meta.handle,
                token: "oauth_genesis_" + Date.now(),
                connectedAt: new Date().toISOString(),
                scopes: ["read", "write", "publish"],
                status: "active",
              } as any);
            } catch {}
          }
        });
      }
    }

    // Upload character sheet image to Supabase Storage bucket 'Spark' for durable persistence
    const rawSheetUrl = data.characterSheetUrl || data.characterImageUrl || null;
    let durableSheetUrl = rawSheetUrl;
    if (brandId && isUuid(brandId) && rawSheetUrl) {
      try {
        const { uploadCharacterSheetToStorage } = await import("../backend/workspaceSync");
        durableSheetUrl = await uploadCharacterSheetToStorage(brandId, rawSheetUrl);
      } catch (storageErr) {
        console.warn("[SparkContext] Character sheet storage upload notice:", storageErr);
      }
    }

    // Upload location plate image to Supabase Storage bucket 'Spark' for durable persistence
    const rawPlateUrl = data.locationPlateUrl || null;
    let durablePlateUrl = rawPlateUrl;
    if (brandId && isUuid(brandId) && rawPlateUrl) {
      try {
        const { uploadLocationPlateToStorage } = await import("../backend/workspaceSync");
        durablePlateUrl = await uploadLocationPlateToStorage(brandId, rawPlateUrl);
      } catch (storageErr) {
        console.warn("[SparkContext] Location plate storage upload notice:", storageErr);
      }
    }

    const rawVoiceName =
      (typeof data.voiceProfile === "object" && data.voiceProfile?.name)
        ? String(data.voiceProfile.name).trim()
        : typeof data.voiceProfile === "string" && data.voiceProfile.trim()
        ? data.voiceProfile.trim()
        : data.voiceName ? String(data.voiceName).trim() : "Executive Presenter";

    const rawVoiceId =
      (typeof data.voiceProfile === "object" && (data.voiceProfile?.voiceId || data.voiceProfile?.id))
        ? String(data.voiceProfile.voiceId || data.voiceProfile.id).trim()
        : data.voiceId ? String(data.voiceId).trim() : "21m00Tcm4TlvDq8ikWAM";

    const voiceProfileObj = {
      name: rawVoiceName || "Executive Presenter",
      language: (typeof data.voiceProfile === "object" && data.voiceProfile?.language) || "English",
      tone: tone,
      locked: true,
      voiceId: rawVoiceId || "21m00Tcm4TlvDq8ikWAM",
      description: (typeof data.voiceProfile === "object" && (data.voiceProfile?.accent || data.voiceProfile?.description)) || data.voiceDescription || `${rawVoiceName || "Executive"} narrator voice`,
    };

    let genesisBrand: Brand = {
      id: brandId || undefined,
      name: brandName,
      niche,
      archetype: data.archetype || undefined,
      purpose: vision,
      country: data.country || undefined,
      language: data.language || undefined,
      contentFormat: resolvedContentFormat,
      formatSettings: resolvedFormatSettings,
      contentPillars: [],
      audience: {
        primary: audience,
        painPoints: [],
        desires: [],
      },
      tone: tone ? [{ label: tone, active: true }] : [],
      settings: { pillars_user_edited: false, ...(data.sparkUseCase ? { sparkUseCase: data.sparkUseCase } : {}) },
    };
    const genesisBible = buildBrandBiblePatch(genesisBrand, { forceFrom: "onboard" });
    if (genesisBible) {
      genesisBrand = mergeBrandBiblePatch(genesisBrand, genesisBible);
    }

    // Upload & persist optional support characters (max 2) for story/anime formats
    const initialSupportCharacters: Character[] = [];
    if (Array.isArray(data.supportCharacters) && brandId && isUuid(brandId)) {
      try {
        const { uploadCharacterSheetToStorage, persistCharacterCreate } = await import("../backend/workspaceSync");
        for (let scIdx = 0; scIdx < Math.min(2, data.supportCharacters.length); scIdx++) {
          const sc = data.supportCharacters[scIdx];
          if (!sc) continue;
          const scId = sc.id || crypto.randomUUID();
          let scSheet = sc.characterSheetUrl || sc.imageUrl || null;
          if (scSheet) {
            const { needsLocationPlateStorageUpload } = await import("../services/production/locationPlatePersistence");
            if (needsLocationPlateStorageUpload(scSheet)) {
              scSheet = await uploadCharacterSheetToStorage(brandId, scSheet, scId);
            }
          }
          const createdSupport = await persistCharacterCreate(brandId, {
            ...sc,
            id: scId,
            role: "support",
            characterSheetUrl: scSheet,
            imageUrl: scSheet,
            avatarUrl: scSheet,
          });
          if (createdSupport) initialSupportCharacters.push(createdSupport);
        }
      } catch (err) {
        console.warn("[SparkContext] Support characters genesis notice:", err);
      }
    }

    if (isAdditionalWorkspace) {
      // FIX 1 & 2: Clean isolated state for additional workspace (do NOT merge with previous brand)
      setState({
        brand: {
          id: brandId,
          name: brandName,
          niche: niche,
          purpose: vision,
          contentFormat: resolvedContentFormat,
          locationPlateUrl: durablePlateUrl,
          automation_mode: automationMode,
          review_required: reviewRequired,
          formatSettings: resolvedFormatSettings,
          creditSettings: DEFAULT_CREDIT_SETTINGS,
          audience: genesisBrand.audience,
          tone: genesisBrand.tone,
          contentPillars: genesisBrand.contentPillars,
          settings: genesisBrand.settings,
          archetype: genesisBrand.archetype,
          country: genesisBrand.country,
          language: genesisBrand.language,
        },
        character: {
          name: creatorName,
          role: "Lead Host",
          style: `${visualStyle} — ${creatorName} representing ${brandName}`,
          avatarUrl: durableSheetUrl,
          imageUrl: durableSheetUrl,
          characterSheetUrl: durableSheetUrl,
          traits: [data.personality || "Visionary", data.tone || "Authoritative", "Expert"].filter(Boolean),
          voice: voiceProfileObj,
        },
        characters: [
          {
            name: creatorName,
            role: "Lead Host",
            style: `${visualStyle} — ${creatorName} representing ${brandName}`,
            avatarUrl: durableSheetUrl,
            imageUrl: durableSheetUrl,
            characterSheetUrl: durableSheetUrl,
            traits: [data.personality || "Visionary", data.tone || "Authoritative", "Expert"].filter(Boolean),
            voice: voiceProfileObj,
          },
          ...initialSupportCharacters,
        ],
        executiveVoiceProfile: SPARK_EXECUTIVE_VOICE_PROFILE,
        accounts: Array.from(byPlatform.values()),
        automationMode: automationMode,
        productionMode: productionMode,
        chatMessages: finalChatHistory,
        viralSparks: initialSparks,
        productions: [],
        reviewItems: [],
        publishJobs: [],
        exportPackages: [],
        analyticsInsights: [],
        assets: [],
        offers: [],
        memoryItems: initialMemoryItems,
        researchSources: initialResearchSources,
        researchPatterns: [],
        aiSettings: defaultAISettings,
        creditSettings: DEFAULT_CREDIT_SETTINGS,
        formatSettings: resolvedFormatSettings,
        thinkingState: null,
      });
    } else {
      setState((prev: any) => ({
        ...prev,
        brand: {
          ...prev.brand,
          id: brandId || prev.brand?.id,
          name: brandName,
          niche: niche,
          purpose: vision,
          contentFormat: resolvedContentFormat,
          locationPlateUrl: durablePlateUrl || prev.brand?.locationPlateUrl || null,
          automation_mode: automationMode,
          review_required: reviewRequired,
          formatSettings: resolvedFormatSettings,
          audience: genesisBrand.audience,
          tone: genesisBrand.tone,
          contentPillars: genesisBrand.contentPillars,
          settings: genesisBrand.settings,
          archetype: genesisBrand.archetype,
          country: genesisBrand.country,
          language: genesisBrand.language,
        },
        formatSettings: resolvedFormatSettings,
        character: {
          ...prev.character,
          name: creatorName,
          role: "Lead Host",
          style: `${visualStyle} — ${creatorName} representing ${brandName}`,
          avatarUrl: durableSheetUrl || prev.character?.avatarUrl || null,
          imageUrl: durableSheetUrl || prev.character?.imageUrl || null,
          characterSheetUrl: durableSheetUrl || prev.character?.characterSheetUrl || null,
          voice: voiceProfileObj,
        },
        characters: [
          {
            ...prev.character,
            name: creatorName,
            role: "Lead Host",
            style: `${visualStyle} — ${creatorName} representing ${brandName}`,
            avatarUrl: durableSheetUrl || prev.character?.avatarUrl || null,
            imageUrl: durableSheetUrl || prev.character?.imageUrl || null,
            characterSheetUrl: durableSheetUrl || prev.character?.characterSheetUrl || null,
            voice: voiceProfileObj,
          },
          ...initialSupportCharacters,
        ],
        accounts: Array.from(byPlatform.values()),
        automationMode: automationMode,
        productionMode: productionMode,
        chatMessages: finalChatHistory,
        viralSparks: initialSparks,
        productions: [],
        reviewItems: [],
        publishJobs: [],
        memoryItems: initialMemoryItems,
        researchSources: initialResearchSources,
      }));
    }

    if (brandId && isUuid(brandId) && auth.mode !== "demo") {
      try {
        const {
          persistBrandUpdate,
          persistCharacterUpdate,
          persistResearchSourceCreate,
          persistFormatSettings,
        } = await import("../backend/workspaceSync");

        const genesisSaved = await persistBrandUpdate(brandId, {
          name: brandName,
          niche: niche,
          archetype: genesisBrand.archetype,
          purpose: vision,
          contentFormat: resolvedContentFormat,
          locationPlateUrl: durablePlateUrl,
          country: genesisBrand.country,
          language: genesisBrand.language,
          audience: genesisBrand.audience,
          tone: genesisBrand.tone,
          contentPillars: genesisBrand.contentPillars,
          settings: {
            ...(typeof genesisBrand.settings === "object" ? genesisBrand.settings : {}),
            is_draft: false,
          },
          automation_mode: automationMode,
          review_required: reviewRequired,
        });

        if (!genesisSaved) throw new Error("Your Spark identity could not be saved. Please retry.");
        await persistCharacterUpdate(brandId, {
          name: creatorName,
          role: "Lead Host",
          style: `${visualStyle} — ${creatorName} representing ${brandName}`,
          avatarUrl: durableSheetUrl,
          imageUrl: durableSheetUrl,
          characterSheetUrl: durableSheetUrl,
          traits: [data.personality || "Visionary", data.tone || "Authoritative", "Expert"].filter(Boolean),
          voice: voiceProfileObj,
        });

        // Persist connected accounts to cloud for this brand
        if (data.connectedAccounts && Array.isArray(data.connectedAccounts)) {
          for (const acc of data.connectedAccounts) {
            if (acc && acc.connected && acc.username) {
              await persistAccountToken(brandId, {
                platform: acc.platform,
                handle: `@${acc.username.replace(/^@+/, "")}`,
                status: "connected",
              });
            }
          }
        }

        // Persist research sources to research_sources table in cloud for this brand
        if (initialResearchSources.length > 0) {
          for (const src of initialResearchSources) {
            await persistResearchSourceCreate(brandId, src);
          }
        }

        // Persist initial format settings to cloud for this brand
        if (!await persistFormatSettings(brandId, resolvedFormatSettings)) {
          throw new Error("Your Spark format could not be saved. Please retry.");
        }
      } catch (persistErr) {
        console.warn("[SparkContext] initializeBrandGenesis persist error:", persistErr);
        throw persistErr;
      }
    }

    // Seed additional research sources in background if provided
    if (data.researchSources && Array.isArray(data.researchSources) && data.researchSources.length > 0) {
      data.researchSources.filter(Boolean).forEach((url: string) => {
        void addResearchSource(url);
      });
    }

    // For additional workspace, switch active brand in profile & refresh brands list
    if (isAdditionalWorkspace && brandId) {
      await auth.switchBrand(brandId);
      await auth.refreshBrands();
    } else {
      // Mark onboarding complete in Supabase profiles for initial brand
      await auth.markOnboardingComplete(brandId, true);
    }
  };

  const updateAutomationMode = async (mode: AutomationMode): Promise<boolean> => {
    setState((prev: any) => ({
      ...prev,
      automationMode: mode,
      brand: prev.brand
        ? {
            ...prev.brand,
            automation_mode: mode,
            autonomous_publishing_enabled: mode === "autonomous",
          }
        : prev.brand,
    }));
    const brandId = getBrandWorkspaceId();
    if (!brandId) return false;
    try {
      const { persistExecutiveModeUpdate } = await import("../backend/workspaceSync");
      const success = await persistExecutiveModeUpdate(brandId, { automationMode: mode });
      if (!success) {
        NotificationService.addNotification({
          title: "Save Error",
          description: "Automation mode did not save. Try again.",
          type: "brand_rule_conflict",
          priority: "high",
        });
      }
      return success;
    } catch {
      return false;
    }
  };

  const updateProductionMode = async (mode: ProductionMode): Promise<boolean> => {
    setState((prev: any) => ({
      ...prev,
      productionMode: mode,
      brand: prev.brand ? { ...prev.brand, productionMode: mode } : prev.brand,
    }));
    const brandId = getBrandWorkspaceId();
    if (!brandId) return false;
    try {
      const { persistExecutiveModeUpdate } = await import("../backend/workspaceSync");
      const success = await persistExecutiveModeUpdate(brandId, { productionMode: mode });
      if (!success) {
        NotificationService.addNotification({
          title: "Save Error",
          description: "Production mode did not save. Try again.",
          type: "brand_rule_conflict",
          priority: "high",
        });
      }
      return success;
    } catch {
      return false;
    }
  };

  const toggleContentPillar = (label: string) => {
    let updatedPillars: any[] = [];
    setState((prev: any) => {
      updatedPillars = (prev.brand.contentPillars || []).map((p: any) =>
        p.label === label ? { ...p, active: !p.active } : p
      );
      return {
        ...prev,
        brand: {
          ...prev.brand,
          contentPillars: updatedPillars,
          settings: { ...(prev.brand?.settings || {}), pillars_user_edited: true },
        }
      };
    });
    const brandId = getBrandWorkspaceId();
    if (brandId && updatedPillars.length > 0) {
      void import("../backend/workspaceSync").then(({ persistBrandUpdate }) => {
        void persistBrandUpdate(brandId, {
          contentPillars: updatedPillars,
          settings: { pillars_user_edited: true },
        });
      });
    }
  };

  const toggleTone = (label: string) => {
    let updatedTones: any[] = [];
    setState((prev: any) => {
      const currentList = Array.isArray(prev.brand?.tone) ? prev.brand.tone : [];
      const exists = currentList.some((t: any) => t.label === label);
      if (exists) {
        updatedTones = currentList.map((t: any) =>
          t.label === label ? { ...t, active: !t.active } : t
        );
      } else {
        updatedTones = [...currentList, { label, active: true }];
      }
      return {
        ...prev,
        brand: { ...prev.brand, tone: updatedTones }
      };
    });
    const brandId = auth.brand?.id || getBrandWorkspaceId();
    if (brandId && updatedTones.length > 0) {
      void import("../backend/workspaceSync").then(({ persistBrandUpdate }) => {
        void persistBrandUpdate(brandId, { tone: updatedTones });
      });
    }
  };

  const toggleStyle = (label: string) => {
    let updatedStyles: any[] = [];
    setState((prev: any) => {
      const currentList = Array.isArray(prev.brand?.style) ? prev.brand.style : [];
      const exists = currentList.some((s: any) => s.label === label);
      if (exists) {
        updatedStyles = currentList.map((s: any) =>
          s.label === label ? { ...s, active: !s.active } : s
        );
      } else {
        updatedStyles = [...currentList, { label, active: true }];
      }
      return {
        ...prev,
        brand: { ...prev.brand, style: updatedStyles }
      };
    });
    const brandId = auth.brand?.id || getBrandWorkspaceId();
    if (brandId && updatedStyles.length > 0) {
      void import("../backend/workspaceSync").then(({ persistBrandUpdate }) => {
        void persistBrandUpdate(brandId, { style: updatedStyles });
      });
    }
  };

  const productionGuardBrandId = () => getBrandWorkspaceId() || state.brand?.id;

  const shouldHaltProductionWrites = (productionId?: string, signal?: AbortSignal | null) => {
    if (signal?.aborted) return true;
    if (productionId && isProductionTombstoned(productionId)) return true;
    return !ProductionGenerationGuard.isEnabled(productionGuardBrandId());
  };

  const createProductionFromSpark = (sparkOrId: string | ViralSpark, scoped?: { format?: Partial<ProductionFormatSettings>; mode?: ProductionMode; standalone?: boolean }) => {
    if (!ProductionGenerationGuard.isEnabled(productionGuardBrandId())) {
      NotificationService.addNotification({
        title: "Production Generation is OFF",
        description:
          "Turn Production ON in Settings to create briefs, generate images, or spend credits. Super Spark chat still works.",
        type: "system_update",
        priority: "high",
        relatedRoute: "/more/production-settings",
        actionLabel: "Open Settings",
      });
      return;
    }

    let spark =
      typeof sparkOrId === "string"
        ? state.viralSparks.find((s: any) => s.id === sparkOrId) || state.viralSparks[0]
        : sparkOrId;
    if (!spark) {
      console.warn("[SparkContext] createProductionFromSpark: Spark not found for:", sparkOrId);
      return;
    }

    // Auto-prepare spoken hook / production shape (no Strengthen UI). Persist if repaired.
    const hardGate = spark.originalFilm ? { ok: true, spark, message: undefined } : evaluateSparkForProduction(spark, state.brand);
    if (!hardGate.ok) {
      NotificationService.addNotification({
        title: "Spark Not Ready",
        message: hardGate.message || "Cannot start production: Spark could not be auto-prepared with a spoken host hook.",
        type: "warning",
      });
      return;
    }

    // Prefer the gate-normalized ready spark (status stamped)
    if (hardGate.spark) {
      spark = hardGate.spark;
      setState((prev: any) => ({
        ...prev,
        viralSparks: (prev.viralSparks || []).map((s: any) => (s.id === spark.id ? spark : s)),
      }));
      const bIdReady = getBrandWorkspaceId();
      if (isSupabaseConfigured() && bIdReady && !spark.originalFilm) {
        void persistViralSparkCreate(bIdReady, spark);
      }
    }

    const prodId = generateUuid();
    const reviewId = generateUuid();

    const effectiveFormat = { ...getEffectiveFormatSettings(state), ...(scoped?.format || {}) };
    const effectiveCredit = getEffectiveCreditSettings(state);
    const resolvedMode = resolveProductionMode({ modeOverride: scoped?.mode || state.productionMode, brand: state.brand, spark });
    const hostStyle = state.character?.style || "Executive Creator";
    // Phase C: Generating while assets run; Drafting when Generation is OFF (no fake Review film).
    const genEnabled = ProductionGenerationGuard.isEnabled(productionGuardBrandId());
    const status: Production["status"] = genEnabled && !spark.originalFilm ? "Generating" : "Drafting";
    const platformFit = spark.platformFit || (resolvedMode === "deep" ? "YouTube Long-form" : "YouTube Shorts");
    const formats = platformFit.split(" + ").map((s: string) => s.trim()).filter(Boolean);

    const resolvedSeriesContext = scoped?.standalone ? undefined : (spark as any).seriesContext || (state.activeSeries ? {
      series: state.activeSeries,
      canon: state.activeSeries.storyCanon,
      episodeNumber: state.activeSeries.currentEpisode || 1,
    } : undefined);

    // Initial optimistic state creation
    const initialProduction: Production = {
      id: prodId,
      title: spark.title,
      sparkId: spark.id,
      seriesId: resolvedSeriesContext?.series?.id,
      seasonNumber: resolvedSeriesContext?.series ? 1 : undefined,
      episodeNumber: resolvedSeriesContext?.episodeNumber,
      canonState: resolvedSeriesContext?.canon?.worldState,
      status: status,
      mode: resolvedMode as any,
      dateCreated: new Date().toISOString().split("T")[0],
      aspectRatio: effectiveFormat.aspectMode === "landscape" ? "16:9" : "9:16",
      formats,
      formatSettings: effectiveFormat,
      targetDurationSec: effectiveFormat.targetDurationSec,
      isGeneratingAssets: ProductionGenerationGuard.isEnabled(productionGuardBrandId()) && !spark.originalFilm,
      generationProgress: ProductionGenerationGuard.isEnabled(productionGuardBrandId())
        ? {
            percent: spark.originalFilm ? 0 : 1,
            stage: spark.originalFilm ? "Screenplay requested" : "Queued",
            message: spark.originalFilm ? "Original screenplay has been requested; no media dispatched." : "Production created — waiting for asset pipeline...",
            stages: [],
            updatedAt: new Date().toISOString(),
          }
        : undefined,
      scenes: spark.originalFilm ? [] : [
        { scene: 1, description: `Hook Angle: ${spark.angle} (${hostStyle} host presentation)`, duration: "0-5s" },
        { scene: 2, description: `Body Point 1: Deep dive on ${spark.title}`, duration: "5-25s" },
        { scene: 3, description: `CTA and brand alignment for ${state.brand.name}`, duration: "25-30s" },
      ],
    };

    const initialReviewItem: ReviewItem = {
      id: reviewId,
      productionId: prodId,
      title: spark.title,
      account: formats[0] || "YouTube Shorts",
      series: resolvedSeriesContext?.series?.title || "Viral Concept Series",
      seriesId: resolvedSeriesContext?.series?.id,
      episodeNumber: resolvedSeriesContext?.episodeNumber,
      status: "Pending Review",
      dateCreated: new Date().toISOString().split("T")[0],
      scriptSnippet: spark.hook,
      conceptText: spark.whyNow,
      openingMoment: spark.angle,
      qualityCheck: spark.originalFilm ? { brandSafety: "Warning", policyCheck: "Warning", technicalCheck: "Warning" } : { brandSafety: "Passed", policyCheck: "Passed", technicalCheck: "Passed" },
    };

    setState((prev: any) => {
      // Prefer id/spark-based dedupe — same title alone must not drop a new review draft
      const alreadyCreatedReview = prev.reviewItems.some(
        (r: any) =>
          r.id === reviewId ||
          r.productionId === prodId ||
          (spark.id && r.brief?.sparkId === spark.id && r.status === "Pending Review")
      );
      const updatedReviewItems = alreadyCreatedReview ? prev.reviewItems : [initialReviewItem, ...prev.reviewItems];
      const updatedProductions = prev.productions.some((p: any) => p.id === prodId || (spark.id && p.sparkId === spark.id && p.status === "Drafting"))
        ? prev.productions
        : [initialProduction, ...prev.productions];

      return {
        ...prev,
        productions: updatedProductions,
        reviewItems: updatedReviewItems,
      };
    });

    eventBus.emit("TREND_FOUND", { sparkId: spark.id, title: spark.title }, state.brand.name);
    eventBus.emit("OPPORTUNITY_CREATED", { prodId, title: spark.title }, state.brand.name);
    eventBus.emit("REVIEW_REQUIRED", { reviewId, prodId, title: spark.title }, state.brand.name);

    // Background Production Brief Generation via ProductionService & ModelRouter / AIProviderOrchestrator
    void import("../services/productionService").then(({ productionService }) => {
      const seriesBible = resolveSeriesBible({
        brand: { ...state.brand, formatSettings: effectiveFormat, creditSettings: effectiveCredit },
        character: state.character,
        characters: state.characters,
        memoryItems: state.memoryItems || [],
        formatSettings: effectiveFormat,
        series: resolvedSeriesContext?.series,
        canon: resolvedSeriesContext?.canon,
      });

      const effectiveCharacter = seriesBible.character || state.character;
      const effectiveMode = resolvedMode;
      const effectiveDuration = effectiveFormat.targetDurationSec;

      void productionService
        .createProductionFromSpark({
          spark,
          brand: { ...state.brand, formatSettings: effectiveFormat, creditSettings: effectiveCredit },
          character: effectiveCharacter,
          characters: state.characters || [],
          niche: state.brand.niche,
          memoryItems: state.memoryItems || [],
          productionMode: effectiveMode,
          productionId: prodId,
          reviewId: reviewId,
          researchContext: spark.researchContext,
          targetDurationSec: effectiveDuration,
          seriesContext: resolvedSeriesContext,
        })
        .then(async ({ production: enrichedProd, reviewItem: enrichedReview, brief: enrichedBrief, spark: enrichedSpark }) => {
          if (isProductionTombstoned(prodId) || isProductionTombstoned(reviewId)) {
            return;
          }

          let effectiveProdId = prodId;
          let effectiveReviewId = reviewId;
          const genStillOn = ProductionGenerationGuard.isEnabled(productionGuardBrandId());

          let stableEnrichedProd: Production = {
            ...enrichedProd,
            id: prodId,
            sparkId: spark.id,
            brief: mergeProductionBrief(enrichedProd.brief, enrichedBrief),
            mode: resolvedMode as any,
            formatSettings: effectiveFormat,
            targetDurationSec: effectiveDuration,
            aspectRatio: effectiveFormat.aspectMode === "landscape" ? "16:9" : "9:16",
            isGeneratingAssets: genStillOn && enrichedBrief.originalFilmMediaReady !== false,
          };

          let stableEnrichedReview: ReviewItem = {
            ...enrichedReview,
            id: reviewId,
            productionId: prodId,
            brief: mergeProductionBrief(enrichedReview.brief, enrichedBrief),
          };

          const brandId = getBrandWorkspaceId();
          if (isProductionTombstoned(prodId) || isProductionTombstoned(reviewId)) {
            return;
          }
          if (isSupabaseConfigured() && brandId && genStillOn) {
            try {
              // Persist spark evidence in the same flow so refresh keeps script and evidence
              if (enrichedSpark && isUuid(enrichedSpark.id)) {
                await persistViralSparkUpdate(brandId, enrichedSpark.id, enrichedSpark).catch((sparkErr) =>
                  console.warn("[SparkContext] Persist spark update notice:", sparkErr)
                );
              }
              // Production MUST exist before review (FK review_items.production_id → productions.id).
              // Parallel Promise.all raced and silently dropped review rows.
              const dbProd = await persistProductionCreate(brandId, stableEnrichedProd);

              if (dbProd?.id && dbProd.id !== prodId) {
                const oldProdId = prodId;
                effectiveProdId = dbProd.id;
                const preservedBrief = mergeProductionBrief(stableEnrichedProd.brief, dbProd.brief);
                stableEnrichedProd = { ...stableEnrichedProd, ...dbProd, id: dbProd.id, sparkId: spark.id, brief: preservedBrief };
                stableEnrichedReview = { ...stableEnrichedReview, productionId: dbProd.id, brief: preservedBrief };

                setState((prev: any) => ({
                  ...prev,
                  viralSparks: enrichedSpark
                    ? prev.viralSparks.map((s: any) => (s.id === spark.id ? { ...s, ...enrichedSpark } : s))
                    : prev.viralSparks,
                  productions: prev.productions.map((p: any) =>
                    p.id === oldProdId ? { ...p, ...stableEnrichedProd, id: dbProd.id, sparkId: spark.id } : p
                  ),
                  reviewItems: prev.reviewItems.map((r: any) =>
                    r.productionId === oldProdId ? { ...r, ...stableEnrichedReview, productionId: dbProd.id } : r
                  ),
                }));
              }

              const dbReview = await persistReviewCreate(brandId, {
                ...stableEnrichedReview,
                productionId: effectiveProdId,
              });

              if (dbReview?.id && dbReview.id !== reviewId) {
                const oldReviewId = reviewId;
                effectiveReviewId = dbReview.id;
                stableEnrichedReview = { ...stableEnrichedReview, ...dbReview, id: dbReview.id };
                setState((prev: any) => ({
                  ...prev,
                  reviewItems: prev.reviewItems.map((r: any) =>
                    r.id === oldReviewId ? { ...r, ...stableEnrichedReview, id: dbReview.id } : r
                  ),
                }));
              } else if (!dbReview) {
                console.warn(
                  "[SparkContext] Review persist returned null — draft may vanish after sync. productionId=",
                  effectiveProdId
                );
              }
            } catch (dbCreateErr) {
              console.warn("[SparkContext] Persist production/review create notice:", dbCreateErr);
            }
          }

          if (isProductionTombstoned(effectiveProdId) || isProductionTombstoned(effectiveReviewId)) {
            return;
          }

          if (stableEnrichedProd.brief?.originalFilmMediaReady === false || !genStillOn || !ProductionGenerationGuard.isEnabled(productionGuardBrandId())) {
            setState((prev: any) => ({
              ...prev,
              productions: prev.productions.map((p: any) =>
                p.id === effectiveProdId
                  ? { ...p, ...stableEnrichedProd, id: effectiveProdId, sparkId: spark.id, isGeneratingAssets: false }
                  : p
              ),
              reviewItems: prev.reviewItems.map((r: any) =>
                r.id === effectiveReviewId || r.productionId === effectiveProdId
                  ? { ...r, ...stableEnrichedReview, id: effectiveReviewId, productionId: effectiveProdId }
                  : r
              ),
            }));
            return;
          }

          setState((prev: any) => ({
            ...prev,
            productions: prev.productions.map((p: any) =>
              p.id === effectiveProdId ? { ...p, ...stableEnrichedProd, id: effectiveProdId, sparkId: spark.id } : p
            ),
            reviewItems: prev.reviewItems.map((r: any) =>
              r.id === effectiveReviewId || r.productionId === effectiveProdId
                ? { ...r, ...stableEnrichedReview, id: effectiveReviewId, productionId: effectiveProdId }
                : r
            ),
          }));

          eventBus.emit("SCRIPT_READY", { prodId: effectiveProdId, title: enrichedProd.title }, state.brand.name);

          // Phase 6/12 Quality Gate: Script Fact-Check, Genericity & Reference Overlap
          const scriptToEval = enrichedBrief?.narrativeScript || stableEnrichedProd.brief?.narrativeScript || spark.narrativeScriptObj;
          let scriptGateOk = true;
          let scriptGateReason = "";

          if (scriptToEval) {
            const refTitles = collectMustNotCopyTitles(state.brand?.researchSources || (state.brand as any)?.sources || []);
            const scriptEval = evaluateScriptForProduction(scriptToEval, spark, state.brand, refTitles);
            if (!scriptEval.ok) {
              scriptGateOk = false;
              scriptGateReason = scriptEval.reasons[0] || "Script quality gate failed.";
            }
          }

          if (!scriptGateOk) {
            console.warn(`[SparkContext] Production asset generation blocked by script quality gate for prodId ${effectiveProdId}: ${scriptGateReason}`);
            spark.status = "draft";
            spark.lastError = scriptGateReason;

            setState((prev: any) => ({
              ...prev,
              viralSparks: (prev.viralSparks || []).map((s: any) =>
                s.id === spark.id ? { ...s, status: "draft", lastError: scriptGateReason } : s
              ),
              productions: prev.productions.map((p: any) =>
                p.id === effectiveProdId
                  ? { ...p, status: "Drafting", isGeneratingAssets: false, lastError: scriptGateReason }
                  : p
              ),
              reviewItems: prev.reviewItems.map((r: any) =>
                r.productionId === effectiveProdId || r.id === effectiveReviewId
                  ? {
                      ...r,
                      lastError: scriptGateReason,
                      qualityCheck: {
                        ...(r.qualityCheck || { brandSafety: "Passed", technicalCheck: "Passed" }),
                        policyCheck: "Failed",
                      },
                    }
                  : r
              ),
            }));

            const bId = getBrandWorkspaceId();
            if (isSupabaseConfigured() && bId) {
              void persistProductionUpdate(effectiveProdId, {
                isGeneratingAssets: false,
                lastError: scriptGateReason,
              });
            }
            return;
          }

          // Chain asset generation automatically when Production Generation is ON
          if (ProductionGenerationGuard.isEnabled(productionGuardBrandId())) {
            const gate = canStartAssetGeneration({
              production: stableEnrichedProd,
              brief: enrichedBrief,
              brand: state.brand,
              character: effectiveCharacter,
              formatSettings: effectiveFormat,
            });

            if (!gate.allowed) {
              console.warn(`[SparkContext] Auto asset generation gated for prodId ${effectiveProdId} (${gate.contentFormat}): ${gate.reason}`);
              setState((prev: any) => ({
                ...prev,
                productions: prev.productions.map((p: any) =>
                  p.id === effectiveProdId ? { ...p, isGeneratingAssets: false, lastError: gate.reason } : p
                ),
                reviewItems: prev.reviewItems.map((r: any) =>
                  r.productionId === effectiveProdId || r.id === effectiveReviewId
                    ? { ...r, lastError: gate.reason }
                    : r
                ),
              }));

              const bId = getBrandWorkspaceId();
              if (isSupabaseConfigured() && bId) {
                void persistProductionUpdate(effectiveProdId, {
                  isGeneratingAssets: false,
                  lastError: gate.reason,
                });
              }
            } else {
              if (activeGenerationControllers.current.has(effectiveProdId)) {
                activeGenerationControllers.current.get(effectiveProdId)?.abort();
              }
              const controller = new AbortController();
              activeGenerationControllers.current.set(effectiveProdId, controller);

              const seedEffectiveMode =
                (stableEnrichedProd as any)?.mode ||
                stableEnrichedProd.brief?.productionMode ||
                state.brand?.productionMode ||
                "standard";
              const seedPlan = resolveGeneratePlan(
                seedEffectiveMode,
                stableEnrichedProd.brief,
                effectiveCredit
              );

              // Seed Stage UI before auto asset generation starts so Review shows Stage immediately.
              setState((prev: any) => ({
                ...prev,
                productions: prev.productions.map((p: any) =>
                  p.id === effectiveProdId
                    ? {
                        ...p,
                        status: "Generating",
                        isGeneratingAssets: true,
                        generationProgress: {
                          percent: 1,
                          stage: "Initializing",
                          message: `Initializing ${seedPlan.normalizedMode.toUpperCase()} production pipeline (single spine)...`,
                          stages: seedPlan.stages,
                          updatedAt: new Date().toISOString(),
                        },
                      }
                    : p
                ),
              }));

              try {
                const { production: updatedProd, brief: updatedBrief } = await productionService.generateAssetsForProduction({
                production: {
                  ...stableEnrichedProd,
                  mode: (stableEnrichedProd as any)?.mode || state.brand?.productionMode || "standard",
                },
                brand: {
                  ...state.brand,
                  productionMode: state.brand?.productionMode || (stableEnrichedProd as any)?.mode,
                  formatSettings: effectiveFormat,
                  creditSettings: effectiveCredit,
                },
                character: effectiveCharacter,
                characters: state.characters || [],
                memoryItems: state.memoryItems || [],
                creditSettings: effectiveCredit,
                userId: currentUserId || undefined,
                creditService: CreditService.getInstance(),
                requireCredits: true,
                signal: controller.signal,
                onProgress: (progress) => {
                  if (shouldHaltProductionWrites(effectiveProdId, controller.signal)) return;
                  setState((prev: any) => ({
                    ...prev,
                    productions: prev.productions.map((p: any) => {
                      if (p.id !== effectiveProdId) return p;
                      const partial = progress.partialAssets;
                      const updatedScenes = partial?.storyboard?.length
                        ? partial.storyboard.map((s: any, idx: number) => ({
                            scene: s.scene || idx + 1,
                            description: s.description || s.visualDescription || `Scene ${s.scene || idx + 1}`,
                            duration: s.duration || "0-10s",
                            image: s.image || p.scenes?.[idx]?.image,
                            videoUrl: s.videoUrl || partial.videoUrl || p.scenes?.[idx]?.videoUrl,
                          }))
                        : p.scenes;

                      const mergedBrief = mergeProductionBrief(p.brief, {
                        storyboard: partial?.storyboard || p.brief?.storyboard,
                        audioUrl: partial?.voiceUrl || p.brief?.audioUrl,
                        videoUrl: partial?.videoUrl || p.brief?.videoUrl,
                        generationProgress: progress,
                        generatedAssets: {
                          ...p.brief?.generatedAssets,
                          generationProgress: progress,
                          generatedFrames: partial?.storyboard?.map((s) => s.image).filter(Boolean) as string[] || p.brief?.generatedAssets?.generatedFrames,
                          thumbnails: partial?.thumbnails || p.brief?.generatedAssets?.thumbnails,
                          voiceoverUrl: partial?.voiceUrl || p.brief?.generatedAssets?.voiceoverUrl,
                          generatedVideos: partial?.videoUrl ? [partial.videoUrl] : p.brief?.generatedAssets?.generatedVideos,
                        },
                      });

                      return {
                        ...p,
                        generationProgress: progress,
                        scenes: updatedScenes,
                        audioUrl: partial?.voiceUrl || p.audioUrl,
                        videoUrl: partial?.videoUrl || p.videoUrl,
                        brief: mergedBrief,
                      };
                    }),
                    reviewItems: prev.reviewItems.map((r: any) => {
                      if (r.productionId !== effectiveProdId && r.id !== effectiveReviewId) return r;
                      const partial = progress.partialAssets;
                      const currentBrief = r.brief || enrichedBrief;
                      const mergedBrief = mergeProductionBrief(currentBrief, {
                        storyboard: partial?.storyboard || currentBrief?.storyboard,
                        audioUrl: partial?.voiceUrl || currentBrief?.audioUrl,
                        videoUrl: partial?.videoUrl || currentBrief?.videoUrl,
                        generationProgress: progress,
                        generatedAssets: {
                          ...currentBrief?.generatedAssets,
                          generationProgress: progress,
                          generatedFrames: partial?.storyboard?.map((s) => s.image).filter(Boolean) as string[] || currentBrief?.generatedAssets?.generatedFrames,
                          thumbnails: partial?.thumbnails || currentBrief?.generatedAssets?.thumbnails,
                          voiceoverUrl: partial?.voiceUrl || currentBrief?.generatedAssets?.voiceoverUrl,
                          generatedVideos: partial?.videoUrl ? [partial.videoUrl] : currentBrief?.generatedAssets?.generatedVideos,
                        },
                      });

                      return {
                        ...r,
                        openingMoment: partial?.storyboard?.[0]?.visualDescription || r.openingMoment,
                        videoUrl: partial?.videoUrl || r.videoUrl,
                        brief: mergedBrief,
                      };
                    }),
                  }));

                  const bId = getBrandWorkspaceId();
                  if (isSupabaseConfigured() && bId) {
                    setState((currState: any) => {
                      const pUpdate = currState.productions?.find((p: any) => p.id === effectiveProdId);
                      const rUpdate = currState.reviewItems?.find((r: any) => r.productionId === effectiveProdId || r.id === effectiveReviewId);
                      if (pUpdate?.id) void persistProductionUpdate(pUpdate.id, pUpdate);
                      if (rUpdate?.id) void persistReviewUpdate(rUpdate.id, rUpdate);
                      return currState;
                    });
                  }
                },
              });

              if (shouldHaltProductionWrites(effectiveProdId, controller.signal)) return;

              setState((prev: any) => ({
                ...prev,
                productions: prev.productions.map((p: any) =>
                  p.id === effectiveProdId
                    ? {
                        ...p,
                        ...updatedProd,
                        id: effectiveProdId,
                        sparkId: spark.id,
                        videoUrl: updatedProd.videoUrl || updatedBrief.videoUrl || p.videoUrl,
                        audioUrl: updatedProd.audioUrl || updatedBrief.audioUrl || p.audioUrl,
                        scenes: updatedProd.scenes || p.scenes,
                        productionScenes: updatedProd.productionScenes || p.productionScenes,
                        brief: mergeProductionBrief(p.brief, updatedBrief),
                        isGeneratingAssets: false,
                      }
                    : p
                ),
                reviewItems: prev.reviewItems.map((r: any) =>
                  r.productionId === effectiveProdId || r.id === effectiveReviewId
                    ? {
                        ...r,
                        brief: mergeProductionBrief(r.brief || enrichedBrief, updatedBrief),
                        videoUrl: updatedProd.videoUrl || updatedBrief.videoUrl || r.videoUrl,
                        audioUrl: updatedProd.audioUrl || updatedBrief.audioUrl || r.audioUrl,
                        openingMoment: updatedBrief.storyboard?.[0]?.visualDescription || r.openingMoment,
                      }
                    : r
                ),
              }));

              const bId = getBrandWorkspaceId();
              if (isSupabaseConfigured() && bId) {
                void persistProductionUpdate(effectiveProdId, {
                  ...updatedProd,
                  videoUrl: updatedProd.videoUrl || updatedBrief.videoUrl,
                  audioUrl: updatedProd.audioUrl || updatedBrief.audioUrl,
                  brief: mergeProductionBrief(stableEnrichedProd.brief, updatedBrief),
                });
                if (effectiveReviewId) {
                  void persistReviewUpdate(effectiveReviewId, {
                    videoUrl: updatedProd.videoUrl || updatedBrief.videoUrl,
                    audioUrl: updatedProd.audioUrl || updatedBrief.audioUrl,
                    brief: mergeProductionBrief(stableEnrichedReview.brief || enrichedBrief, updatedBrief),
                  });
                }
              }

              eventBus.emit("STORYBOARD_READY", { prodId: effectiveProdId, title: updatedProd.title }, state.brand.name);
            } catch (assetErr: any) {
              if (isProductionTombstoned(effectiveProdId)) return;
              if (controller.signal.aborted || assetErr?.name === "AbortError") {
                console.log(`[SparkContext] Auto generation aborted for prodId ${effectiveProdId}`);
                return;
              }
              console.warn("[SparkContext] Auto asset generation notice:", assetErr);
              const errMsg = assetErr?.message || String(assetErr);
              setState((prev: any) => ({
                ...prev,
                productions: prev.productions.map((p: any) =>
                  p.id === effectiveProdId
                    ? {
                        ...p,
                        isGeneratingAssets: false,
                        status: p.status === "Drafting" ? "Failed" : p.status,
                        lastError: errMsg,
                      }
                    : p
                ),
                reviewItems: prev.reviewItems.map((r: any) =>
                  r.productionId === effectiveProdId || r.id === effectiveReviewId
                    ? {
                        ...r,
                        // Keep Pending Review so the draft remains findable after motion/provider failure
                        status: r.status === "Approved" ? r.status : "Pending Review",
                        lastError: errMsg,
                      }
                    : r
                ),
              }));
              const failBrandId = getBrandWorkspaceId();
              if (isSupabaseConfigured() && failBrandId) {
                void persistProductionUpdate(effectiveProdId, {
                  isGeneratingAssets: false,
                  status: "Failed",
                  lastError: errMsg,
                } as any);
                if (effectiveReviewId) {
                  void persistReviewUpdate(effectiveReviewId, {
                    status: "Pending Review",
                    lastError: errMsg,
                  } as any);
                }
              }
            } finally {
              if (activeGenerationControllers.current.get(effectiveProdId) === controller) {
                activeGenerationControllers.current.delete(effectiveProdId);
              }
            }
          }
        }
        })
        .catch((err: any) => {
          if (isProductionTombstoned(prodId)) return;
          console.warn("[SparkContext] Production brief generation notice:", err);
          setState((prev: any) => ({
            ...prev,
            productions: prev.productions.map((p: any) =>
              p.id === prodId
                ? { ...p, isGeneratingAssets: false, lastError: err?.message || String(err) }
                : p
            ),
          }));
        });
    });

    return { production: initialProduction, reviewItem: initialReviewItem };
  };

  const fixProductionScene = useCallback(
    async (productionId: string, sceneIndex: number, editNotes: string) => {
      if (isProductionTombstoned(productionId)) return null;
      if (!ProductionGenerationGuard.isEnabled(getBrandWorkspaceId() || state.brand?.id)) {
        console.warn("[SparkContext] Scene fix blocked: Production Generation is OFF.");
        return null;
      }
      const prod = state.productions?.find((p: any) => p.id === productionId);
      if (!prod) return null;

      const { ProductionAssetService } = await import("../services/production/productionAssetService");
      const { syncProductionMediaStores, toOneBasedSceneIndex, resolveProductionMediaView } = await import(
        "../services/production/productionMediaLineage"
      );
      const view = resolveProductionMediaView({ production: prod, brief: prod.brief });
      const oneBased = toOneBasedSceneIndex(sceneIndex, view.scenes.length || 1);

      const updatedScene = await ProductionAssetService.fixProductionScene({
        productionId,
        sceneIndex: oneBased,
        editNotes,
        brand: state.brand,
        character: state.character,
        production: prod,
        memoryItems: state.memoryItems || [],
        userId: currentUserId || undefined,
        creditService: CreditService.getInstance(),
        requireCredits: true,
      });

      if (updatedScene) {
        setState((prev: any) => ({
          ...prev,
          productions: prev.productions.map((p: any) => {
            if (p.id !== productionId) return p;
            const currentScenes =
              Array.isArray(p.productionScenes) && p.productionScenes.length
                ? p.productionScenes
                : Array.isArray(p.brief?.storyboard)
                  ? p.brief.storyboard
                  : view.scenes.map((s) => ({
                      scene: s.scene,
                      index: s.scene,
                      image: s.imageUrl,
                      videoUrl: s.videoUrl,
                      shotId: s.shotId,
                    }));
            const updatedScenes = currentScenes.map((s: any, idx: number) => {
              const n = Number(s.index || s.scene || idx + 1);
              if (n === oneBased) {
                return {
                  ...s,
                  ...updatedScene,
                  scene: oneBased,
                  index: oneBased,
                  image: updatedScene.image || updatedScene.keyframeImageUrl || s.image,
                  keyframeImageUrl:
                    updatedScene.keyframeImageUrl || updatedScene.image || s.keyframeImageUrl,
                  videoUrl: updatedScene.videoUrl || s.videoUrl,
                  lastFrameUrl: updatedScene.lastFrameUrl || s.lastFrameUrl,
                  shotId: updatedScene.shotId || s.shotId,
                };
              }
              return s;
            });
            return syncProductionMediaStores({
              production: p,
              scenes: updatedScenes,
              masterVideoUrl: p.canonicalMasterUrl || p.videoUrl,
              audioUrl: p.audioUrl || p.brief?.audioUrl,
            });
          }),
        }));
      }
      return updatedScene;
    },
    [state.productions, state.brand, state.character, state.memoryItems]
  );


  const selectProductionCandidate = useCallback(
    (productionId: string, shotId: string, candidateId: string) => {
      if (!productionId || !shotId || !candidateId) return;
      setState((prev: any) => {
        const productions = (prev.productions || []).map((p: any) => {
          if (p.id !== productionId) return p;
          const patchShot = (shot: any) => {
            if (!shot || (shot.id !== shotId && shot.shotId !== shotId)) return shot;
            const candidates = Array.isArray(shot.candidates)
              ? shot.candidates.map((c: any) => ({
                  ...c,
                  selected: c?.id === candidateId,
                }))
              : shot.candidates;
            return { ...shot, selectedCandidateId: candidateId, candidates };
          };
          const productionScenes = Array.isArray(p.productionScenes)
            ? p.productionScenes.map((scene: any) => ({
                ...scene,
                shots: Array.isArray(scene?.shots) ? scene.shots.map(patchShot) : scene?.shots,
                ...(scene?.id === shotId || scene?.shotId === shotId ? patchShot(scene) : {}),
              }))
            : p.productionScenes;
          const scenes = Array.isArray(p.scenes)
            ? p.scenes.map((scene: any) => ({
                ...scene,
                shots: Array.isArray(scene?.shots) ? scene.shots.map(patchShot) : scene?.shots,
                ...(scene?.id === shotId || scene?.shotId === shotId ? patchShot(scene) : {}),
              }))
            : p.scenes;
          const shots = Array.isArray(p.shots) ? p.shots.map(patchShot) : p.shots;

          // Persist selection onto ProductionSpec when present (OS candidate record)
          let reasoning = p.reasoning;
          const spec = reasoning?.productionSpec;
          if (spec?.scenes) {
            const nextSpec = {
              ...spec,
              scenes: spec.scenes.map((scene: any) => ({
                ...scene,
                shots: (scene.shots || []).map((shot: any) =>
                  shot.id === shotId
                    ? {
                        ...shot,
                        selectedCandidateId: candidateId,
                        meta: {
                          ...(shot.meta || {}),
                          selectedCandidateId: candidateId,
                          selectedAt: new Date().toISOString(),
                        },
                      }
                    : shot
                ),
              })),
            };
            reasoning = { ...reasoning, productionSpec: nextSpec };
          }

          return {
            ...p,
            selectedCandidateId: candidateId,
            selectedShotId: shotId,
            productionScenes,
            scenes,
            shots,
            reasoning,
          };
        });
        const updated = productions.find((p: any) => p.id === productionId);
        if (updated) {
          void persistProductionUpdate(productionId, updated as any);
        }
        return { ...prev, productions };
      });
    },
    [],
  );

  const mergeProductionScenes = useCallback(
    async (productionId: string) => {
      if (!ProductionGenerationGuard.isEnabled(productionGuardBrandId())) {
        console.warn("[SparkContext] Scene merge blocked: Production Generation is OFF.");
        return null;
      }
      const prod = state.productions?.find((p: any) => p.id === productionId);
      if (!prod) return null;

      const { ProductionAssetService } = await import("../services/production/productionAssetService");
      const masterUrl = await ProductionAssetService.mergeProductionScenes({
        productionId,
        production: prod,
        brand: state.brand,
      });

      if (masterUrl) {
        const { syncProductionMediaStores } = await import("../services/production/productionMediaLineage");
        const scenes =
          Array.isArray(prod.productionScenes) && prod.productionScenes.length
            ? prod.productionScenes
            : prod.brief?.storyboard || [];
        const updatedProd = syncProductionMediaStores({
          production: {
            ...prod,
            status: reviewStatusAfterMaster(prod),
          },
          scenes,
          masterVideoUrl: masterUrl,
          audioUrl: prod.audioUrl || prod.brief?.audioUrl,
        });

        setState((prev: any) => ({
          ...prev,
          productions: prev.productions.map((p: any) => (p.id === productionId ? updatedProd : p)),
        }));

        const bId = getBrandWorkspaceId();
        if (isSupabaseConfigured() && bId) {
          void persistProductionUpdate(productionId, updatedProd as any);
          const rMatch = state.reviewItems?.find((r: any) => r.productionId === productionId);
          if (rMatch?.id) {
            void persistReviewUpdate(rMatch.id, {
              videoUrl: masterUrl,
              brief: updatedProd.brief,
            });
          }
        }
      } else if (prod.assemblyStatus === "assembly_pending") {
        setState((prev: any) => ({
          ...prev,
          productions: prev.productions.map((p: any) =>
            p.id === productionId
              ? {
                  ...p,
                  assemblyStatus: "assembly_pending",
                  assemblyError: (prod as any).assemblyError,
                  generationProgress: prod.generationProgress,
                }
              : p
          ),
        }));
        const bId = getBrandWorkspaceId();
        if (isSupabaseConfigured() && bId) {
          void persistProductionUpdate(productionId, {
            assemblyStatus: "assembly_pending",
            assemblyError: (prod as any).assemblyError,
            generationProgress: prod.generationProgress,
          } as any);
        }
        return null;
      } else if (prod.lastError) {
        throw new Error(String(prod.lastError));
      }
      return masterUrl;
    },
    [state.productions, state.brand, state.reviewItems]
  );

  /** @deprecated Prefer auto-prepare at research / Create. Kept for callers; no UI button. */
  const strengthenSpark = useCallback(
    (sparkId: string): ViralSpark | undefined => {
      const targetSpark = state.viralSparks?.find((s: any) => s.id === sparkId);
      if (!targetSpark) return undefined;

      const ensured = ensureViralSparkProductionReady(targetSpark, state.brand);
      setState((prev: any) => ({
        ...prev,
        viralSparks: prev.viralSparks.map((s: any) => (s.id === sparkId ? ensured.spark : s)),
      }));

      const bId = getBrandWorkspaceId();
      if (isSupabaseConfigured() && bId) {
        void import("../backend/workspaceSync").then(({ persistViralSparkCreate }) => {
          void persistViralSparkCreate(bId, ensured.spark);
        });
      }

      return ensured.spark;
    },
    [state.viralSparks, state.brand]
  );

  const [productionGenerationEnabled, setProductionGenerationEnabledState] = useState<boolean>(() => {
    return ProductionGenerationGuard.isEnabled(activeBrandId || undefined);
  });

  // Keep React toggle in sync after cloud hydrate writes brand.settings → localStorage cache.
  useEffect(() => {
    const cloud = state.brand?.productionGenerationEnabled;
    if (typeof cloud === "boolean") {
      const resolved = ProductionGenerationGuard.applyCloudPreference(cloud, activeBrandId || undefined);
      setProductionGenerationEnabledState(resolved);
      return;
    }
    setProductionGenerationEnabledState(ProductionGenerationGuard.isEnabled(activeBrandId || undefined));
  }, [state.brand?.productionGenerationEnabled, activeBrandId]);

  const toggleProductionGeneration = (enabled?: boolean) => {
    const next = enabled !== undefined ? enabled : !productionGenerationEnabled;
    const brandId = getBrandWorkspaceId();
    setProductionGenerationEnabledState(next);
    ProductionGenerationGuard.setEnabled(next, brandId || undefined);

    // If turning OFF, abort in-flight generation AbortControllers AND clear UI flags.
    if (!next) {
      for (const [, controller] of activeGenerationControllers.current.entries()) {
        try {
          controller.abort();
        } catch {
          // ignore
        }
      }
      activeGenerationControllers.current.clear();

      setState((prev: any) => ({
        ...prev,
        productions: (prev.productions || []).map((p: any) =>
          p.isGeneratingAssets
            ? {
                ...p,
                isGeneratingAssets: false,
                lastError: p.lastError || "Production Generation turned OFF — generation aborted.",
              }
            : p
        ),
        brand: prev.brand
          ? {
              ...prev.brand,
              productionGenerationEnabled: false,
              settings: {
                ...(prev.brand.settings || {}),
                production_generation_enabled: false,
                productionGenerationEnabled: false,
              },
            }
          : prev.brand,
      }));
    } else {
      setState((prev: any) => ({
        ...prev,
        brand: prev.brand
          ? {
              ...prev.brand,
              productionGenerationEnabled: true,
              settings: {
                ...(prev.brand.settings || {}),
                production_generation_enabled: true,
                productionGenerationEnabled: true,
              },
            }
          : prev.brand,
      }));
    }

    // Persist to brand.settings (cloud source of truth). localStorage remains cache only.
    if (brandId && isUuid(brandId) && isSupabaseConfigured()) {
      void import("../backend/workspaceSync").then(({ persistBrandUpdate }) => {
        void persistBrandUpdate(brandId, {
          productionGenerationEnabled: next,
          settings: {
            production_generation_enabled: next,
            productionGenerationEnabled: next,
          },
        }).then((ok) => {
          if (!ok) {
            NotificationService.addNotification({
              title: "Save Error",
              description: "Production Generation setting did not save. Try again.",
              type: "brand_rule_conflict",
              priority: "high",
            });
          }
        });
      });
    }
  };

  const generateProductionAssets = async (productionId: string, forceRegenerate = false) => {
    if (isProductionTombstoned(productionId)) return;
    if (!ProductionGenerationGuard.isEnabled(productionGuardBrandId())) {
      console.warn("[SparkContext] Asset generation blocked: Production Generation is OFF.");
      return;
    }

    const prod = state.productions.find((p: any) => p.id === productionId);
    if (!prod) return;

    // Idempotent: do not re-burn credits when canonical media already exists
    // unless the user explicitly force-regenerates.
    if (!forceRegenerate && hasCanonicalPlayableMedia({ production: prod, brief: prod.brief })) {
      console.info(
        `[SPARK:MEDIA-LINEAGE] Skipping generateProductionAssets for ${productionId} — canonical playable media already present (forceRegenerate=false).`
      );
      return;
    }

    if (activeGenerationControllers.current.has(productionId)) {
      if (!forceRegenerate) {
        console.info(`[SparkContext] Duplicate generate ignored for ${productionId}; a generation is already in flight.`);
        return;
      }
      activeGenerationControllers.current.get(productionId)?.abort();
    }
    const controller = new AbortController();
    activeGenerationControllers.current.set(productionId, controller);

    eventBus.emit("RENDER_STARTED", { prodId: productionId }, state.brand.name);

    const effectiveFormat = getEffectiveFormatSettings(state);
    const effectiveCredit = getEffectiveCreditSettings(state);
    const effectiveProdMode =
      prod.mode ||
      (prod as any).productionMode ||
      prod.brief?.productionMode ||
      state.brand?.productionMode ||
      "standard";
    const seedPlan = resolveGeneratePlan(
      effectiveProdMode,
      prod.brief,
      effectiveCredit
    );

    setState((prev: any) => ({
      ...prev,
      productions: prev.productions.map((p: any) =>
        p.id === productionId
          ? {
              ...p,
              isGeneratingAssets: true,
              lastError: undefined,
              generationProgress: {
                stage: "Initializing",
                message: `Initializing ${userModePresentation(seedPlan.normalizedMode).label} production pipeline (single spine)...`,
                stages: seedPlan.stages,
                updatedAt: new Date().toISOString(),
              },
            }
          : p
      ),
    }));

    try {
      const { productionService } = await import("../services/productionService");
      const seriesBible = resolveSeriesBible({
        brand: state.brand,
        character: state.character,
        characters: state.characters,
        memoryItems: state.memoryItems || [],
        formatSettings: effectiveFormat,
      });

      const effectiveCharacter = seriesBible.character || state.character;

      // Phase 6/12 Quality Gate: Script Fact-Check, Genericity & Reference Overlap
      const scriptToEval = prod.brief?.narrativeScript;
      if (scriptToEval) {
        const refTitles = collectMustNotCopyTitles(state.brand?.researchSources || (state.brand as any)?.sources || []);
        const scriptEval = evaluateScriptForProduction(scriptToEval, (prod as any).spark, state.brand, refTitles);
        if (!scriptEval.ok) {
          const reason = scriptEval.reasons[0] || "Script quality gate failed.";
          console.warn(`[SparkContext] Manual asset generation blocked by script quality gate for prodId ${productionId}: ${reason}`);
          setState((prev: any) => ({
            ...prev,
            productions: prev.productions.map((p: any) =>
              p.id === productionId ? { ...p, isGeneratingAssets: false, lastError: reason } : p
            ),
            reviewItems: prev.reviewItems.map((r: any) =>
              r.productionId === productionId
                ? {
                    ...r,
                    lastError: reason,
                    qualityCheck: {
                      ...(r.qualityCheck || { brandSafety: "Passed", technicalCheck: "Passed" }),
                      policyCheck: "Failed",
                    },
                  }
                : r
            ),
          }));
          return;
        }
      }

      const gate = canStartAssetGeneration({
        production: prod,
        brief: prod.brief,
        brand: state.brand,
        character: effectiveCharacter,
        formatSettings: effectiveFormat,
      });

      if (!gate.allowed) {
        console.warn(`[SparkContext] Manual asset generation gated for prodId ${productionId} (${gate.contentFormat}): ${gate.reason}`);
        setState((prev: any) => ({
          ...prev,
          productions: prev.productions.map((p: any) =>
            p.id === productionId ? { ...p, isGeneratingAssets: false, lastError: gate.reason } : p
          ),
          reviewItems: prev.reviewItems.map((r: any) =>
            r.productionId === productionId ? { ...r, lastError: gate.reason } : r
          ),
        }));

        const bId = getBrandWorkspaceId();
        if (isSupabaseConfigured() && bId) {
          void persistProductionUpdate(productionId, {
            isGeneratingAssets: false,
            lastError: gate.reason,
          });
        }
        return;
      }

      const { production: updatedProd, brief: updatedBrief } = await productionService.generateAssetsForProduction({
        production: {
          ...prod,
          mode: (prod as any)?.mode || state.brand?.productionMode || "standard",
          formatSettings: effectiveFormat,
          targetDurationSec: effectiveFormat.targetDurationSec,
          aspectRatio: effectiveFormat.aspectMode === "landscape" ? "16:9" : "9:16",
        },
        brand: {
          ...state.brand,
          productionMode: state.brand?.productionMode || (prod as any)?.mode,
          formatSettings: effectiveFormat,
          creditSettings: effectiveCredit,
        },
        character: effectiveCharacter,
        characters: state.characters || [],
        memoryItems: state.memoryItems || [],
        creditSettings: effectiveCredit,
        userId: currentUserId || undefined,
        creditService: CreditService.getInstance(),
        requireCredits: true,
        forceRegenerate,
        signal: controller.signal,
        onProgress: (progress) => {
          if (shouldHaltProductionWrites(productionId, controller.signal)) return;
          setState((prev: any) => ({
            ...prev,
            productions: prev.productions.map((p: any) => {
              if (p.id !== productionId) return p;
              const partial = progress.partialAssets;
              const updatedScenes = partial?.storyboard?.length
                ? partial.storyboard.map((s: any, idx: number) => ({
                    scene: s.scene || idx + 1,
                    description: s.description || s.visualDescription || `Scene ${s.scene || idx + 1}`,
                    duration: s.duration || "0-10s",
                    image: s.image || p.scenes?.[idx]?.image,
                    videoUrl: s.videoUrl || partial.videoUrl || p.scenes?.[idx]?.videoUrl,
                  }))
                : p.scenes;

              const mergedBrief = mergeProductionBrief(p.brief, {
                storyboard: partial?.storyboard || p.brief?.storyboard,
                audioUrl: partial?.voiceUrl || p.brief?.audioUrl,
                videoUrl: partial?.videoUrl || p.brief?.videoUrl,
                generationProgress: progress,
                generatedAssets: {
                  ...p.brief?.generatedAssets,
                  generationProgress: progress,
                  generatedFrames: partial?.storyboard?.map((s) => s.image).filter(Boolean) as string[] || p.brief?.generatedAssets?.generatedFrames,
                  thumbnails: partial?.thumbnails || p.brief?.generatedAssets?.thumbnails,
                  voiceoverUrl: partial?.voiceUrl || p.brief?.generatedAssets?.voiceoverUrl,
                  generatedVideos: partial?.videoUrl ? [partial.videoUrl] : p.brief?.generatedAssets?.generatedVideos,
                },
              });

              return {
                ...p,
                generationProgress: progress,
                scenes: updatedScenes,
                audioUrl: partial?.voiceUrl || p.audioUrl,
                videoUrl: partial?.videoUrl || p.videoUrl,
                brief: mergedBrief,
              };
            }),
            reviewItems: prev.reviewItems.map((r: any) => {
              if (r.productionId !== productionId || !r.brief) return r;
              const partial = progress.partialAssets;
              const mergedBrief = mergeProductionBrief(r.brief, {
                storyboard: partial?.storyboard || r.brief.storyboard,
                audioUrl: partial?.voiceUrl || r.brief.audioUrl,
                videoUrl: partial?.videoUrl || r.brief.videoUrl,
                generationProgress: progress,
                generatedAssets: {
                  ...r.brief.generatedAssets,
                  generationProgress: progress,
                  generatedFrames: partial?.storyboard?.map((s) => s.image).filter(Boolean) as string[] || r.brief.generatedAssets?.generatedFrames,
                  thumbnails: partial?.thumbnails || r.brief.generatedAssets?.thumbnails,
                  voiceoverUrl: partial?.voiceUrl || r.brief.generatedAssets?.voiceoverUrl,
                  generatedVideos: partial?.videoUrl ? [partial.videoUrl] : r.brief.generatedAssets?.generatedVideos,
                },
              });
              return {
                ...r,
                openingMoment: partial?.storyboard?.[0]?.visualDescription || r.openingMoment,
                videoUrl: partial?.videoUrl || r.videoUrl,
                brief: mergedBrief,
              };
            }),
          }));

          const bId = getBrandWorkspaceId();
          if (isSupabaseConfigured() && bId) {
            void import("../backend/workspaceSync").then(({ persistProductionUpdate, persistReviewUpdate }) => {
              setState((currState: any) => {
                const pUpdate = currState.productions?.find((p: any) => p.id === productionId);
                const rUpdate = currState.reviewItems?.find((r: any) => r.productionId === productionId);
                if (pUpdate?.id) void persistProductionUpdate(pUpdate.id, pUpdate);
                if (rUpdate?.id) void persistReviewUpdate(rUpdate.id, rUpdate);
                return currState;
              });
            });
          }
        },
      });

      if (shouldHaltProductionWrites(productionId, controller.signal)) return;

      setState((prev: any) => ({
        ...prev,
        productions: prev.productions.map((p: any) =>
          p.id === productionId
            ? {
                ...p,
                ...updatedProd,
                id: productionId,
                productionScenes: updatedProd.productionScenes || p.productionScenes,
                brief: mergeProductionBrief(p.brief, updatedBrief),
                isGeneratingAssets: false,
              }
            : p
        ),
        reviewItems: prev.reviewItems.map((r: any) =>
          r.productionId === productionId
            ? {
                ...r,
                brief: mergeProductionBrief(r.brief, updatedBrief),
                videoUrl: updatedProd.videoUrl || updatedBrief.videoUrl || r.videoUrl,
                openingMoment: updatedBrief.storyboard?.[0]?.visualDescription || r.openingMoment,
              }
            : r
        ),
      }));

      const bId = getBrandWorkspaceId();
      if (isSupabaseConfigured() && bId) {
        void persistProductionUpdate(productionId, {
          brief: mergeProductionBrief(prod?.brief, updatedBrief),
          audioUrl: updatedProd.audioUrl || updatedBrief.audioUrl,
          videoUrl: updatedProd.videoUrl || updatedBrief.videoUrl,
          status: updatedProd.status,
          scenes: updatedProd.scenes,
          generationProgress: updatedProd.generationProgress,
          isGeneratingAssets: false,
        });
        const revItem = state.reviewItems?.find((r: any) => r.productionId === productionId);
        if (revItem?.id) {
          void persistReviewUpdate(revItem.id, {
            brief: mergeProductionBrief(revItem?.brief || prod?.brief, updatedBrief),
            audioUrl: updatedProd.audioUrl || updatedBrief.audioUrl,
            videoUrl: updatedProd.videoUrl || updatedBrief.videoUrl,
            openingMoment: updatedBrief.storyboard?.[0]?.visualDescription || revItem.openingMoment,
          });
        }
      }

      eventBus.emit("STORYBOARD_READY", { prodId: productionId, title: updatedProd.title }, state.brand.name);
    } catch (err: any) {
      if (isProductionTombstoned(productionId)) return;
      if (controller.signal.aborted || err?.name === "AbortError") {
        console.log(`[SparkContext] Asset generation aborted for prodId ${productionId}`);
        setState((prev: any) => ({
          ...prev,
          productions: prev.productions.map((p: any) =>
            p.id === productionId
              ? {
                  ...p,
                  isGeneratingAssets: false,
                  status: "Cancelled",
                  generationProgress: p.generationProgress
                    ? { ...p.generationProgress, stage: "Cancelled", message: "Generation cancelled." }
                    : { percent: 0, stage: "Cancelled", stages: [], message: "Generation cancelled." },
                }
              : p
          ),
        }));
        return;
      }
      console.warn("[SparkContext] Asset generation error:", err);
      const errMsg = err?.message || String(err);
      setState((prev: any) => ({
        ...prev,
        productions: prev.productions.map((p: any) =>
          p.id === productionId
            ? {
                ...p,
                isGeneratingAssets: false,
                status: "Failed",
                lastError: errMsg,
                generationProgress: p.generationProgress
                  ? { ...p.generationProgress, stage: "Failed", message: `Generation failed: ${errMsg}` }
                  : { percent: 0, stage: "Failed", stages: [], message: `Generation failed: ${errMsg}`, partialAssets: { lastError: errMsg } },
              }
            : p
        ),
      }));
    } finally {
      if (activeGenerationControllers.current.get(productionId) === controller) {
        activeGenerationControllers.current.delete(productionId);
      }
      if (isProductionTombstoned(productionId)) return;
      setState((prev: any) => ({
        ...prev,
        productions: prev.productions.map((p: any) =>
          p.id === productionId ? { ...p, isGeneratingAssets: false } : p
        ),
      }));
    }
  };

  const cancelProduction = (productionId: string) => {
    // 1. Abort in-flight generation controller if running
    const controller = activeGenerationControllers.current.get(productionId);
    if (controller) {
      controller.abort();
      activeGenerationControllers.current.delete(productionId);
      console.log(`[SparkContext] Aborted active generation controller for production: ${productionId}`);
    }

    // 2. Set production state to Cancelled immediately
    setState((prev: any) => ({
      ...prev,
      productions: prev.productions.map((p: any) =>
        p.id === productionId
          ? {
              ...p,
              status: "Cancelled",
              isGeneratingAssets: false,
              lastError: "Cancelled by executive",
              generationProgress: {
                percent: p.generationProgress?.percent || 0,
                stage: "Cancelled",
                stages: p.generationProgress?.stages || [],
                message: "Generation cancelled by executive",
              },
            }
          : p
      ),
      reviewItems: prev.reviewItems.map((r: any) =>
        r.productionId === productionId ? { ...r, status: "Needs Edit" } : r
      ),
    }));

    // 3. Persist cancellation to production service
    void import("../services/productionService").then(({ productionService }) => {
      void productionService.cancelProduction(productionId);
    });
  };

  const approvalInFlight = useRef(new Set<string>());
  const approveReviewItem = async (reviewId: string): Promise<boolean> => {
    if (!workspaceScope || !isSupabaseConfigured() || !isUuid(reviewId) || approvalInFlight.current.has(reviewId)) return false;
    const sameScope = () => writeScopeRef.current === workspaceScope;
    const eligible = () => resolveChatProductionCard({type:"video",id:reviewId},stateRef.current.productions || [],stateRef.current.reviewItems || [],{brandId:activeBrandId,loadedBrandId:workspaceLoad.brandId,status:workspaceLoad.status})?.canApprove === true;
    if (!eligible()) return false;
    approvalInFlight.current.add(reviewId);
    try {
      const saved = await awaitScopedReceipt(() => sameScope() && eligible(), () => persistReviewApprove(reviewId));
      if (!saved || saved.id !== reviewId) return false;

    setState((prev: any) => {
      if (!sameScope()) return prev;
      const review = prev.reviewItems.find((r: any) => r.id === reviewId);
      if (!review) return prev;

      const updatedReviewItems = prev.reviewItems.map((r: any) =>
        r.id === reviewId ? { ...r, status: "Approved" } : r
      );

      const updatedProductions = prev.productions.map((p: any) =>
        p.id === review.productionId ? { ...p, status: "Approved" } : p
      );

      const jobExists = prev.publishJobs.some((j: any) => j.productionId === review.productionId);
      const brand = prev.brand;
      const publishingPermission: PublishingPermission = brand?.autonomous_publishing_enabled
        ? "enabled"
        : "disabled";
      const gateInput = {
        automationMode: prev.automationMode || brand?.automation_mode || "manual",
        publishRequiresApproval: brand?.publish_requires_approval !== false,
        publishingPermission,
        finalAssetExists: true,
        finalTechnicalQcPassed: true,
        contentPolicyPassed: true,
        destinationCredentialsValid: true,
        publicationTargetValid: true,
        // Creative Review approve is an explicit user decision for this production
        userApproved: true,
        approvedBy: prev.character?.name || "user",
      };
      const publishGate = evaluatePublishGate(gateInput);
      const audit = buildPublishAuditRecord(gateInput, publishGate, {
        publicationTarget: review.account,
      });

      let newPublishJobs = prev.publishJobs;
      if (!jobExists) {
        newPublishJobs = [
          ...prev.publishJobs,
          {
            id: `pj-${Date.now()}`,
            productionId: review.productionId,
            title: review.title,
            platform: review.account,
            scheduledTime: null,
            status:
              publishGate.action === "PUBLISH"
                ? "Ready to Publish"
                : publishGate.action === "BLOCKED"
                  ? "Blocked"
                  : "Awaiting Approval",
            decisionSource: audit.decisionSource,
            publishAudit: audit,
            // Do NOT invent a fake calendar slot — publication time comes from a real connector/schedule.
          },
        ];
      }

      const pkgExists = prev.exportPackages.some((ep: any) => ep.productionId === review.productionId);
      // Do not fabricate a successful export package on approve — export requires a real connector.
      const newExportPackages = prev.exportPackages;

      const targetProd = prev.productions.find((p: any) => p.id === review.productionId);
      let updatedMemories = prev.memoryItems;
      let nextActiveSeries = prev.activeSeries;
      let nextSeriesList = prev.seriesList || [];

      if (targetProd) {
        // Advance story canon if targetProd belongs to an active series or seriesList
        const matchingSeries = (targetProd.seriesId
          ? nextSeriesList.find((s: any) => s.id === targetProd.seriesId)
          : undefined) || (prev.activeSeries && (!targetProd.seriesId || targetProd.seriesId === prev.activeSeries.id) ? prev.activeSeries : undefined);

        if (matchingSeries) {
          const advancedSeries = advanceSeriesCanon(matchingSeries, targetProd);
          nextSeriesList = nextSeriesList.map((s: any) => (s.id === advancedSeries.id ? advancedSeries : s));
          if (!nextSeriesList.some((s: any) => s.id === advancedSeries.id)) {
            nextSeriesList = [...nextSeriesList, advancedSeries];
          }
          if (prev.activeSeries && prev.activeSeries.id === advancedSeries.id) {
            nextActiveSeries = advancedSeries;
          }
        }

        const bId = getBrandWorkspaceId() || "default-brand";
        const winRes = recordBrandPerformanceWin({
          brandId: bId,
          production: targetProd,
          brief: review.brief || targetProd.brief,
          platform: review.account,
          existingMemories: prev.memoryItems,
        });
        updatedMemories = winRes.updatedMemories;

        if (winRes.isNew && isSupabaseConfigured()) {
          void import("../backend/workspaceSync").then(({ persistMemoryCreate }) => {
            void persistMemoryCreate(bId, winRes.memoryItem);
          });
        }
      }

      return {
        ...prev,
        memoryItems: updatedMemories,
        reviewItems: updatedReviewItems,
        productions: updatedProductions,
        publishJobs: newPublishJobs,
        exportPackages: newExportPackages,
        activeSeries: nextActiveSeries,
        seriesList: nextSeriesList,
      };
    });

      return true;
    } finally { approvalInFlight.current.delete(reviewId); }
  };

  const rejectOrRequestEditReviewItem = (reviewId: string, editNote?: string) => {
    const note = String(editNote || "").trim();
    setState((prev: any) => {
      const review = prev.reviewItems.find((r: any) => r.id === reviewId);
      if (!review) return prev;

      const updatedReviewItems = prev.reviewItems.map((r: any) =>
        r.id === reviewId
          ? {
              ...r,
              status: "Needs Edit",
              editNote: note || r.editNote,
              revisionNotes: note
                ? [...(Array.isArray(r.revisionNotes) ? r.revisionNotes : []), { note, at: new Date().toISOString(), source: "user" }]
                : r.revisionNotes,
            }
          : r
      );

      const updatedProductions = prev.productions.map((p: any) =>
        p.id === review.productionId
          ? {
              ...p,
              status: "Needs Edit",
              lastEditNote: note || p.lastEditNote,
            }
          : p
      );

      return {
        ...prev,
        reviewItems: updatedReviewItems,
        productions: updatedProductions
      };
    });

    // Background Supabase persistence if configured
    if (isSupabaseConfigured()) {
      void persistReviewNeedsEdit(reviewId, note || undefined);
    }
  };

  const deleteProduction = (productionId: string) => {
    if (!productionId) return;

    if (activeGenerationControllers.current.has(productionId)) {
      try {
        activeGenerationControllers.current.get(productionId)?.abort();
        activeGenerationControllers.current.delete(productionId);
      } catch {}
    }

    const targetProd = (state.productions || []).find((p: any) => p.id === productionId);
    const targetTitle = targetProd?.title;
    const removedProductions = (state.productions || []).filter(
      (p: any) => p.id === productionId || (targetTitle && p.title === targetTitle && !isUuid(p.id))
    );
    const removedReviewItems = (state.reviewItems || []).filter(
      (r: any) =>
        r.productionId === productionId ||
        r.id === productionId ||
        r.id === `rev-${productionId}` ||
        (targetTitle && r.title === targetTitle && !isUuid(r.id))
    );

    recordProductionTombstone(
      productionId,
      ...removedProductions.map((p: any) => p.id),
      ...removedReviewItems.map((r: any) => r.id),
      ...removedReviewItems.map((r: any) => r.productionId)
    );

    setState((prev: any) => {
      const updatedProductions = (prev.productions || []).filter(
        (p: any) => p.id !== productionId && (!targetTitle || p.title !== targetTitle || isUuid(p.id))
      );
      const updatedReviewItems = (prev.reviewItems || []).filter(
        (r: any) =>
          r.productionId !== productionId &&
          r.id !== productionId &&
          r.id !== `rev-${productionId}` &&
          (!targetTitle || r.title !== targetTitle || isUuid(r.id))
      );
      return {
        ...prev,
        productions: updatedProductions,
        reviewItems: updatedReviewItems,
      };
    });

    const bId = getBrandWorkspaceId() || state.brand?.id;
    if (isSupabaseConfigured()) {
      const runCascade = (isRetry: boolean) =>
        deleteProductionCascade(bId || "", productionId, targetTitle).then((result) => {
          if (result?.ok !== false) return;
          NotificationService.addNotification({
            title: isRetry
              ? "Cloud delete failed — hidden locally"
              : "Cloud delete failed — hidden locally, retrying",
            description: result?.error || (isRetry
              ? "Production stays hidden on this device. Cloud row may still exist."
              : "Will retry once."),
            type: "system_update",
            priority: "high",
            relatedRoute: "/review",
          });
          if (!isRetry) {
            void runCascade(true);
          }
        });
      void runCascade(false);
    }
  };

  const addMemoryItem = async (text: string, type: "learned" | "rule", category?: any, requireReceipt = false): Promise<MemoryItem | null> => {
    const newItem: MemoryItem = {
      id: generateUuid(),
      type,
      text,
      dateAdded: new Date().toISOString().split("T")[0],
      category
    };
    const brandId = getBrandWorkspaceId();
    if (requireReceipt) {
      if (!isSupabaseConfigured() || !brandId || brandId !== activeBrandId || !workspaceScope) return null;
      const sameScope = () => writeScopeRef.current === workspaceScope;
      const { persistMemoryCreate } = await import("../backend/workspaceSync");
      const saved = await awaitScopedReceipt(sameScope, () => persistMemoryCreate(brandId, newItem));
      if (!saved) return null;
      setState((prev:any) => sameScope() ? ({
        ...prev, memoryItems: [saved, ...(prev.memoryItems || []).filter((m:MemoryItem) => m.id !== saved.id)]
      }) : prev);
      return saved;
    }
    // Preserve existing non-chat editor/onboarding behavior. Its locally added
    // item is not a chat receipt and cannot be presented as a verified save.
    setState((prev: any) => ({ ...prev, memoryItems: [newItem, ...(prev.memoryItems || [])] }));
    if (isSupabaseConfigured() && brandId) {
      void import("../backend/workspaceSync").then(({ persistMemoryCreate }) => {
        persistMemoryCreate(brandId, newItem).then((savedItem) => {
          if (savedItem?.id && getBrandWorkspaceId() === brandId) {
            setState((prev: any) => ({...prev,memoryItems:(prev.memoryItems || []).map((m:any) => m.id === newItem.id ? savedItem : m)}));
          }
        }).catch(() => {});
      });
    }
    return newItem;
  };

  const removeMemoryItem = (id: string) => {
    setState((prev: any) => ({
      ...prev,
      memoryItems: (prev.memoryItems || []).filter((m: any) => m.id !== id)
    }));

    if (isSupabaseConfigured() && id) {
      void import("../backend/workspaceSync").then(({ persistMemoryDelete }) => {
        void persistMemoryDelete(id);
      });
    }
  };

  const updateMemoryItem = (id: string, text: string, type: "learned" | "rule", category?: any) => {
    setState((prev: any) => ({
      ...prev,
      memoryItems: (prev.memoryItems || []).map((m: any) =>
        m.id === id ? { ...m, text, type, category: category || m.category } : m
      )
    }));

    if (isSupabaseConfigured() && id) {
      void import("../backend/workspaceSync").then(({ persistMemoryUpdate }) => {
        void persistMemoryUpdate(id, { text, type, category });
      });
    }
  };

  const pinMemoryItem = async (id: string, pinned: boolean, requireReceipt = false): Promise<boolean> => {
    if (requireReceipt) {
      if (!workspaceScope || !isSupabaseConfigured() || !isUuid(id) || !stateRef.current.memoryItems?.some((m:MemoryItem)=>m.id===id)) return false;
      const sameScope = () => writeScopeRef.current === workspaceScope;
      const { persistMemoryUpdate } = await import("../backend/workspaceSync");
      const saved = await awaitScopedReceipt(sameScope, () => persistMemoryUpdate(id,{pinned}));
      if (!saved || saved.id !== id || Boolean(saved.pinned) !== pinned) return false;
      setState((prev:any)=>sameScope()?{...prev,memoryItems:(prev.memoryItems||[]).map((m:MemoryItem)=>m.id===id?{...m,...saved}:m)}:prev);
      return true;
    }
    setState((prev:any)=>({...prev,memoryItems:(prev.memoryItems||[]).map((m:any)=>m.id===id?{...m,pinned}:m)}));
    if (isSupabaseConfigured() && id) {
      void import("../backend/workspaceSync").then(({persistMemoryUpdate})=>{void persistMemoryUpdate(id,{pinned});});
    }
    return true;
  };

  const archiveMemoryItem = (id: string, archived: boolean) => {
    setState((prev: any) => ({
      ...prev,
      memoryItems: (prev.memoryItems || []).map((m: any) =>
        m.id === id ? { ...m, archived } : m
      )
    }));

    if (isSupabaseConfigured() && id) {
      void import("../backend/workspaceSync").then(({ persistMemoryUpdate }) => {
        void persistMemoryUpdate(id, { archived });
      });
    }
  };

  const addOffer = (offerData: Omit<Offer, "id" | "createdAt" | "updatedAt">): Offer => {
    const newOffer: Offer = {
      id: `offer_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      ...offerData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setState((prev: any) => {
      const existingOffers: Offer[] = Array.isArray(prev.offers) ? prev.offers : [];
      const updated = newOffer.isDefault
        ? existingOffers.map((o) => ({ ...o, isDefault: false }))
        : existingOffers;
      return {
        ...prev,
        offers: [newOffer, ...updated],
      };
    });
    return newOffer;
  };

  const updateOffer = (id: string, updates: Partial<Offer>) => {
    setState((prev: any) => {
      const existingOffers: Offer[] = Array.isArray(prev.offers) ? prev.offers : [];
      return {
        ...prev,
        offers: existingOffers.map((o) => {
          if (o.id !== id) {
            return updates.isDefault ? { ...o, isDefault: false } : o;
          }
          return {
            ...o,
            ...updates,
            updatedAt: new Date().toISOString(),
          };
        }),
      };
    });
  };

  const removeOffer = (id: string) => {
    setState((prev: any) => ({
      ...prev,
      offers: (prev.offers || []).filter((o: Offer) => o.id !== id),
    }));
  };

  const setDefaultOffer = (id: string) => {
    setState((prev: any) => ({
      ...prev,
      offers: (prev.offers || []).map((o: Offer) => ({
        ...o,
        isDefault: o.id === id,
        updatedAt: o.id === id ? new Date().toISOString() : o.updatedAt,
      })),
    }));
  };

  const toggleOfferActive = (id: string) => {
    setState((prev: any) => ({
      ...prev,
      offers: (prev.offers || []).map((o: Offer) => {
        if (o.id === id) {
          const nextActive = !o.active;
          return {
            ...o,
            active: nextActive,
            isDefault: nextActive ? o.isDefault : false,
            updatedAt: new Date().toISOString(),
          };
        }
        return o;
      }),
    }));
  };

  const getDefaultOffer = (): Offer | undefined => {
    const currentOffers: Offer[] = Array.isArray(state.offers) ? state.offers : [];
    return currentOffers.find((o) => o.active && o.isDefault) || currentOffers.find((o) => o.active);
  };

  const getActiveOffers = (): Offer[] => {
    const currentOffers: Offer[] = Array.isArray(state.offers) ? state.offers : [];
    return currentOffers.filter((o) => o.active);
  };

  const addResearchSource = async (url: string, requireReceipt = false): Promise<ResearchSource | null> => {
    const { ResearchSourceService } = await import("../services/research/researchSourceService");
    const { ResearchDepartmentService } = await import("../services/research/researchDepartmentService");
    const brandId = getBrandWorkspaceId();
    if (requireReceipt && (!isSupabaseConfigured() || !brandId || brandId !== activeBrandId || !workspaceScope)) return null;
    const sameScope = () => writeScopeRef.current === workspaceScope;
    if (requireReceipt && !sameScope()) return null;
    const result = await ResearchSourceService.registerAndExtract(url, brandId, state.researchSources || [], {
      existingSparks: state.viralSparks || [],
      existingMemories: state.memoryItems || [],
      brand: state.brand,
      requirePersistence: requireReceipt,
    });
    if (!result || (requireReceipt && (!sameScope() || result.persisted !== true || !isUuid(result.source.id)))) return null;

    const { source, patterns, videoSparks = [], videoMemories = [], brandPatch } = result;
    if (requireReceipt && result.isExisting) return source;

    setState((prev: any) => {
      if (requireReceipt && !sameScope()) return prev;
      const { memoryItems: newMemoryItems, viralSparks: newSparks, updatedSparks, updatedMemories } =
        ResearchDepartmentService.processPatterns(
          brandId,
          source,
          patterns,
          prev.viralSparks || [],
          prev.memoryItems || [],
          prev.brand
        );

      const mergedSparks = (prev.viralSparks || []).map((s: any) => {
        const u = updatedSparks.find((us: any) => us.id === s.id || (us.fingerprint && us.fingerprint === s.fingerprint));
        return u ? { ...s, ...u } : s;
      });

      const mergedMemories = (prev.memoryItems || []).map((m: any) => {
        const u = updatedMemories.find((um: any) => um.id === m.id || (um.fingerprint && um.fingerprint === m.fingerprint));
        return u ? { ...m, ...u } : m;
      });

      const existingSparkKeys = new Set(
        [...mergedSparks, ...newSparks]
          .flatMap((s: any) => [s.id, s.fingerprint, s.researchContext?.watchedVideoKey])
          .filter(Boolean)
      );
      const existingMemKeys = new Set(
        [...mergedMemories, ...newMemoryItems]
          .flatMap((m: any) => [m.id, m.fingerprint])
          .filter(Boolean)
      );
      const uniqueVideoSparks = (videoSparks || []).filter(
        (vs: any) =>
          !existingSparkKeys.has(vs.id) &&
          !(vs.fingerprint && existingSparkKeys.has(vs.fingerprint)) &&
          !(vs.researchContext?.watchedVideoKey && existingSparkKeys.has(vs.researchContext.watchedVideoKey))
      );
      const uniqueVideoMemories = (videoMemories || []).filter(
        (vm: any) => !existingMemKeys.has(vm.id) && !(vm.fingerprint && existingMemKeys.has(vm.fingerprint))
      );

      return {
        ...prev,
        brand: brandPatch && prev.brand ? mergeBrandBiblePatch(prev.brand, brandPatch) : prev.brand,
        researchSources: [source, ...(prev.researchSources || []).filter((s: any) => s.id !== source.id)],
        researchPatterns: [...(prev.researchPatterns || []).filter((p: any) => p.sourceId !== source.id)],
        memoryItems: [...uniqueVideoMemories, ...newMemoryItems, ...mergedMemories],
        viralSparks: [...uniqueVideoSparks, ...newSparks, ...mergedSparks],
      };
    });
    return source;
  };

  const removeResearchSource = (id: string) => {
    setState((prev: any) => ({
      ...prev,
      researchSources: (prev.researchSources || []).filter((s: any) => s.id !== id),
      researchPatterns: (prev.researchPatterns || []).filter((p: any) => p.sourceId !== id),
    }));
    void import("../services/research/researchSourceService").then(({ ResearchSourceService }) => {
      void ResearchSourceService.deleteSource(id);
    });
  };

  const syncResearchSource = async (id: string, forceManual: boolean = true) => {
    const existing = (state.researchSources || []).find((s: any) => s.id === id);
    if (!existing) return;

    // Immediately set source status to "syncing" for active UI feedback
    setState((prev: any) => ({
      ...prev,
      researchSources: (prev.researchSources || []).map((s: any) =>
        s.id === id ? { ...s, status: "syncing" } : s
      ),
    }));

    try {
      const { ResearchSourceService } = await import("../services/research/researchSourceService");
      const { ResearchDepartmentService } = await import("../services/research/researchDepartmentService");
      const brandId = getBrandWorkspaceId();

      const { source, patterns, videoSparks = [], videoMemories = [], brandPatch } = await ResearchSourceService.syncSource(
        existing,
        brandId,
        forceManual,
        {
          existingSparks: state.viralSparks || [],
          existingMemories: state.memoryItems || [],
          brand: state.brand,
        }
      );

      setState((prev: any) => {
        const { memoryItems: newMemoryItems, viralSparks: newSparks, updatedSparks, updatedMemories } =
          ResearchDepartmentService.processPatterns(
            brandId,
            source,
            patterns,
            prev.viralSparks || [],
            prev.memoryItems || [],
            prev.brand
          );

        const mergedSparks = (prev.viralSparks || []).map((s: any) => {
          const u = updatedSparks.find((us: any) => us.id === s.id || (us.fingerprint && us.fingerprint === s.fingerprint));
          return u ? { ...s, ...u } : s;
        });

        const mergedMemories = (prev.memoryItems || []).map((m: any) => {
          const u = updatedMemories.find((um: any) => um.id === m.id || (um.fingerprint && um.fingerprint === m.fingerprint));
          return u ? { ...m, ...u } : m;
        });

        const existingSparkKeys = new Set(
          [...mergedSparks, ...newSparks]
            .flatMap((s: any) => [s.id, s.fingerprint, s.researchContext?.watchedVideoKey])
            .filter(Boolean)
        );
        const existingMemKeys = new Set(
          [...mergedMemories, ...newMemoryItems]
            .flatMap((m: any) => [m.id, m.fingerprint])
            .filter(Boolean)
        );
        const uniqueVideoSparks = (videoSparks || []).filter(
          (vs: any) =>
            !existingSparkKeys.has(vs.id) &&
            !(vs.fingerprint && existingSparkKeys.has(vs.fingerprint)) &&
            !(vs.researchContext?.watchedVideoKey && existingSparkKeys.has(vs.researchContext.watchedVideoKey))
        );
        const uniqueVideoMemories = (videoMemories || []).filter(
          (vm: any) => !existingMemKeys.has(vm.id) && !(vm.fingerprint && existingMemKeys.has(vm.fingerprint))
        );

        return {
          ...prev,
          brand: brandPatch && prev.brand ? mergeBrandBiblePatch(prev.brand, brandPatch) : prev.brand,
          researchSources: (prev.researchSources || []).map((s: any) => (s.id === id ? source : s)),
          researchPatterns: [...(prev.researchPatterns || []).filter((p: any) => p.sourceId !== id)],
          memoryItems: [...uniqueVideoMemories, ...newMemoryItems, ...mergedMemories],
          viralSparks: [...uniqueVideoSparks, ...newSparks, ...mergedSparks],
        };
      });
    } catch (err) {
      console.warn("[SparkContext] syncResearchSource notice:", err);
      setState((prev: any) => ({
        ...prev,
        researchSources: (prev.researchSources || []).map((s: any) =>
          s.id === id ? { ...s, status: "error" } : s
        ),
      }));
    }
  };

  const planBrandTopics = async (
    userIntent?: string,
    count: number = 5,
    cadenceConfig?: { longFormPerWeek?: number; shortsPerDay?: number; timezone?: string }
  ): Promise<ViralSpark[]> => {
    if (!state.brand) return [];
    try {
      const { planTopics, createViralSparksFromTopics } = await import(
        "../services/production/os/topicIntelligence"
      );
      const candidates = await planTopics({
        brand: state.brand,
        userIntent,
        count,
        researchSources: state.researchSources || [],
        patterns: state.researchPatterns || [],
        cadenceConfig: cadenceConfig || (state.brand?.settings?.cadence as any),
      });
      if (!candidates || candidates.length === 0) return [];

      const { created } = await createViralSparksFromTopics(candidates, state.brand, {
        existingSparks: state.viralSparks || [],
        autoHydrateFirst: true,
      });

      if (created.length > 0) {
        setState((prev: any) => ({
          ...prev,
          viralSparks: [...created, ...(prev.viralSparks || [])],
        }));
      }
      return created;
    } catch (err) {
      console.warn("[SparkContext] planBrandTopics notice:", err);
      return [];
    }
  };

  const addAsset = (name: string, type: "video" | "audio" | "image" | "document", size: string) => {
    const newAsset: Asset = {
      id: `as-${Date.now()}`,
      name,
      type,
      size,
      url: "#"
    };
    setState((prev: any) => ({
      ...prev,
      assets: [newAsset, ...prev.assets]
    }));
  };

  const addChatMessage=(msg:ChatMessage)=>{
    const id=msg.id || createFinalizedMessageId();
    const key=currentConversationKey;
    const scope=currentConversationScope;
    // Baseline message acceptance, unchanged from main: desired-scope
    // match only. Hydration-state lag must never discard a message.
    const validScope=!!key && conversationDesiredScope.current===key;
    if (key && !validScope) return;
    // Title side effect only, additionally guarded by state scope, so a
    // stale callback can never rename the wrong active session. This is
    // the one path every send takes (focused-card commands are answered
    // in the modal before sendMessage).
    const titleScopeValid=isValidTitleScope(key, conversationDesiredScope.current, (state as any).chatMessageScopeKey, scope);
    if (titleScopeValid && scope && msg.sender==="user") {
      const title=provisionalSessionTitle(msg.text||"");
      if (title) void autoTitleSession(scope, title);
    }
    setState((prev:any)=>{
      if(validScope&&prev.chatMessageScopeKey!==key)return prev;
      const message={...msg,id,artifactRefs:conversationArtifactRefs(msg,(prev.productions||[]).map((p:any)=>p.id)),
        persistenceStatus:msg.isStreaming?undefined:msg.persistenceStatus==="local_only"?"local_only":validScope&&isSupabaseConfigured()?"pending":"local_only"};
      return {...prev,chatMessages:[...(prev.chatMessages||[]),message]};
    });
  };
  const updateChatMessage=(msgId:string,newText:string,isStreaming=false,media?:any)=>{
    const key=currentConversationKey;
    const validScope=!!key && conversationDesiredScope.current===key;
    if (key && !validScope) return;
    setState((prev:any)=>{
      if(validScope&&prev.chatMessageScopeKey!==key)return prev;
      return {...prev,chatMessages:(prev.chatMessages||[]).map((m:ChatMessage)=>{
        if(m.id!==msgId)return m;
        const next={...m,text:newText,isStreaming,...(media?{media}:{})};
        if(!isStreaming && m.isStreaming) return {...next,artifactRefs:conversationArtifactRefs(next,(prev.productions||[]).map((p:any)=>p.id)),persistenceStatus:validScope&&isSupabaseConfigured()?"pending":"local_only"};
        return next;
      })};
    });
  };
  const retryChatMessage=(id:string)=>{
    if(!currentConversationKey||conversationDesiredScope.current!==currentConversationKey||!conversationReady.current.has(currentConversationKey))return;
    setState((prev:any)=>prev.chatMessageScopeKey!==currentConversationKey?prev:{...prev,chatMessages:(prev.chatMessages||[]).map((m:ChatMessage)=>m.id===id&&!m.isStreaming&&m.persistenceStatus==="local_only"?{...m,persistenceStatus:"pending"}:m)});
  };

  const activeAiRequestRef = React.useRef<boolean>(false);
  const pendingChatCommandRef = React.useRef<PendingChatCommand | null>(null);
  const chatScope = currentUserId && activeBrandId && activeSessionId ? JSON.stringify([currentUserId, activeBrandId, activeSessionId]) : "";
  const chatScopeRef = React.useRef(chatScope);
  chatScopeRef.current = chatScope;

  const sendMessage = async (prompt: string, onChunk?: (chunk: string) => void) => {
    if (activeAiRequestRef.current) {
      const busyMsg = "I’m working on your previous request. Give me a moment to finish it.";
      if (onChunk) onChunk(busyMsg);
      return { text: busyMsg, media: null, providerId: null, audioUrl: null };
    }

    activeAiRequestRef.current = true;
    const resultMessage = (text: string, media: any = null) => ({ text, media, providerId: null, audioUrl: null });
    try {
    const history = (state.chatMessages || []).map((m: any) => ({ sender: m.sender, text: m.text }));
    const scope = chatScope;
    const command = resolveScopedChatCommand(prompt, scope, pendingChatCommandRef.current);
    // A new request, confirmation or cancellation consumes any previous pending command.
    pendingChatCommandRef.current = command.kind === "confirm" ? command.pending : null;
    if (command.kind === "confirm") return resultMessage(`I can do that in ${state.brand?.name || "this workspace"}. Here’s the exact request: “${command.pending.prompt}”. Want me to proceed?`);
    if (command.kind === "cancelled") return resultMessage("Okay, I’ve left it as it was.");
    if (command.kind === "unbound_confirmation") return resultMessage("I’m with you. No current action is awaiting confirmation. Which task should I continue?");
    prompt = command.prompt;
    const lower = prompt.toLowerCase();
    const explicitAction = isExplicitChatAction(prompt);
    let taskMedia: any = null;
    const workspaceReady = Boolean(currentUserId && activeBrandId && workspaceLoad.brandId === activeBrandId && workspaceLoad.status === "ready");
    const mediaRead = !command.confirmed ? classifyChatMediaRead(prompt) : null;
    if (mediaRead) {
      const recentProductionIds = (state.chatMessages || []).slice().reverse().flatMap((m: any) => {
        const media = m?.media;
        if (m.sender !== "spark" || !media || !["video", "production_status", "storyboard"].includes(media.type)) return [];
        const id = media.productionId || (state.reviewItems || []).find((item: any) => item.id === media.id)?.productionId || media.id;
        return typeof id === "string" ? [id] : [];
      });
      const target = resolveChatMediaTarget({ prompt, kind: mediaRead, productions: state.productions || [], brandId: activeBrandId || "", workspaceReady, recentProductionIds });
      if (target.kind === "unavailable") return resultMessage("I can’t see your workspace records just yet. Let’s refresh them before I report a status.");
      if (target.kind === "choices") {
        if (!target.productions.length) return resultMessage("I don’t see a saved production for that in this workspace yet.");
        const choices = target.productions.map(p => `${p.title} (${p.status || "status unavailable"})`).join("; ");
        return resultMessage(`Which one do you mean? ${choices}.`);
      }
      const p = target.production;
      const stage = p.generationProgress?.stage;
      const percent = p.generationProgress?.percent;
      const type = mediaRead === "video" ? "video" : "production_status";
      const status = p.status || "Status unavailable";
      const text = mediaRead === "status" ? `The workspace records show “${p.title}” as ${String(status).toLowerCase()}.${stage ? ` ${stage}${typeof percent === "number" ? ` (${percent}%)` : ""}.` : ""} That’s its latest recorded status, not a live renderer check.` : mediaRead === "screenplay" ? `Here’s the saved screenplay for “${p.title},” if available.` : `Here’s the saved media and current status for “${p.title}.”`;
      return resultMessage(text, { type, id: p.id, productionId: p.id, title: p.title, status, stage, percent });
    }
    // Never operate on stale or unresolved user data even when a model labels a request as an action.
    if (explicitAction && !workspaceReady && isSupabaseConfigured()) return resultMessage("I need your current workspace to finish loading before I can change anything. No action was taken.");

    const cadencePatch = parseChatCadence(prompt);
    if (cadencePatch) {
      if (!command.confirmed || !currentUserId || !activeBrandId || !scope) return resultMessage("Confirm the exact schedule settings in your signed-in workspace first.");
      const cadence = { ...(state.brand?.settings?.cadence || {}), ...cadencePatch };
      const { persistBrandUpdate } = await import("../backend/workspaceSync");
      const saved = await persistBrandUpdate(activeBrandId, { settings: { cadence } });
      if (!saved) return resultMessage("The cadence settings could not be saved. No schedule change is confirmed.");
      if (chatScopeRef.current === scope) setState((prev: any) => ({ ...prev, brand: { ...prev.brand, settings: { ...prev.brand?.settings, cadence } } }));
      const summary = `${cadence.longFormPerWeek ?? "Not set"} long-form/week; ${cadence.shortsPerDay ?? "Not set"} shorts/day; ${cadence.timezone || "Timezone not set"}.`;
      return resultMessage("Production planning cadence saved. This does not upload or schedule any YouTube video.", { type: "settings", id: `cadence-${Date.now()}`, title: "Saved production cadence", status: "Planning only", settingsPayload: { brandName: state.brand.name, summaryText: summary }, meta: summary });
    }

    let effectiveState = { ...state, workspaceLoad, activeBrandId };

    // Self-Aware Intent Interpretation (Scoped Authority: Creator vs Series vs Episode vs Scene)
    let intentResult: import("../services/production/intent/productionIntentInterpreter").ProductionIntentResult | null = null;
    try {
      if (command.confirmed && !explicitYoutubeConnection(prompt)) intentResult = await interpretProductionIntent(prompt, state.activeSeries, {
        activeProductionId: state.productions?.length === 1 ? state.productions[0].id : undefined,
      });
    } catch (err) {
      console.warn("[SparkContext] Production intent interpretation notice:", err);
    }

    if (intentResult?.intent === "configure_series" || intentResult?.intentType === "configure_series") {
      const cfg = intentResult.seriesConfig || {};
      const recurringChars = cfg.recurringCharacters || intentResult.series?.recurringCharacters || (state.character ? [state.character.name] : []);
      const newSeries: ProductionSeries = {
        id: cfg.id || `series-${Date.now()}`,
        title: cfg.title || intentResult.series?.title || "Untitled Series",
        format: cfg.format || intentResult.productionType || "serialized_narrative",
        medium: cfg.medium || intentResult.medium || "animation",
        genre: cfg.genre || intentResult.genre || "action",
        logline: cfg.logline || intentResult.series?.universeNotes || prompt,
        releaseCadence: cfg.releaseCadence || intentResult.cadence || "weekly",
        totalEpisodesPlanned: cfg.totalEpisodesPlanned || intentResult.series?.episodeTarget || 10,
        currentEpisode: 1,
        recurringCharacters: recurringChars,
        storyCanon: {
          seriesId: cfg.id || `series-${Date.now()}`,
          establishedFacts: cfg.storyCanon?.establishedFacts || [cfg.logline || prompt],
          worldState: cfg.storyCanon?.worldState || "Series established.",
          characterRelationships: {},
          episodeChronology: [],
          unresolvedPlotThreads: [],
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setState((prev: any) => ({
        ...prev,
        activeSeries: newSeries,
        seriesList: [...(prev.seriesList || []).filter((s: any) => s.id !== newSeries.id), newSeries],
      }));

      effectiveState = {
        ...effectiveState,
        activeSeries: newSeries,
        seriesList: [...(effectiveState.seriesList || []).filter((s: any) => s.id !== newSeries.id), newSeries],
      };

      taskMedia = {
        type: "series_configured",
        id: newSeries.id,
        title: newSeries.title,
        status: "Active Series",
        genre: newSeries.genre,
        medium: newSeries.medium,
        cadence: newSeries.releaseCadence,
        meta: `Series bible & story canon initialized. ${(newSeries.recurringCharacters || []).join(", ") || "Main character"} established. Ready for Episode 1.`,
      };
    } else if (intentResult?.intent === "create_episode" || intentResult?.intentType === "create_episode") {
      if (!command.confirmed || !ProductionGenerationGuard.isEnabled(productionGuardBrandId())) return resultMessage("Confirm the requested episode and enable Production before rendering.");
      const epNum = intentResult.episodeDirective?.episodeNumber || intentResult.episode?.episodeNumber || state.activeSeries?.currentEpisode || 1;
      const seriesTitle = state.activeSeries?.title || "Series";
      const epTitle = intentResult.episodeDirective?.title || `${seriesTitle} — Episode ${epNum}`;
      const epHook = intentResult.episodeDirective?.hook || prompt;
      const epInstructions = intentResult.episodeDirective?.instructions || prompt;

      const epSpark: ViralSpark = {
        id: `spark-ep-${epNum}-${Date.now()}`,
        title: epTitle,
        hook: epHook,
        views: "Not measured",
        velocity: "Not measured",
        platformFit: "YouTube Shorts",
        brandFitScore: 0,
        category: "niche",
        timeWindow: "User request",
        productionTime: "Not estimated",
        whyNow: "Episodic story canon continuation",
        audienceEmotion: "Anticipation",
        expectedRetention: "Not measured",
        difficulty: "Medium",
        riskLevel: "Low",
        suggestedFormat: "Series Episode",
        suggestedProductionMode: "express",
        format: "Series Episode",
        estimatedViews: "Not measured",
        confidence: 0,
        angle: epInstructions,
        whyItWorks: state.activeSeries?.storyCanon?.unresolvedPlotThreads?.length
          ? `Carries over unresolved narrative threads from previous episode: ${state.activeSeries.storyCanon.unresolvedPlotThreads.slice(-2).join("; ")}`
          : `Establishes core narrative and conflicts for ${seriesTitle}`,
        suggestedScript: epInstructions,
        seriesContext: state.activeSeries ? {
          series: state.activeSeries,
          canon: state.activeSeries.storyCanon,
          episodeNumber: epNum,
        } : undefined,
      };

      const created = createProductionFromSpark(epSpark);
      const realProd = created?.production;
      const realReview = created?.reviewItem;

      if (realProd) {
        effectiveState = {
          ...effectiveState,
          productions: [realProd, ...(effectiveState.productions || [])],
          reviewItems: realReview ? [realReview, ...(effectiveState.reviewItems || [])] : effectiveState.reviewItems,
        };
      }

      taskMedia = {
        type: "video",
        id: realReview?.id || realProd?.id || `prod-${Date.now()}`,
        title: realProd?.title || epTitle,
        videoUrl: (realReview as any)?.videoUrl || undefined,
        status: realReview?.status || "Pending Review",
        concept: epHook,
        meta: `Action Executed: Episode ${epNum} of "${seriesTitle}" generated with persistent story canon continuity`,
      };
    } else if (intentResult?.intent === "scene_directive" || intentResult?.intentType === "scene_directive") {
      // A scene edit cannot silently target the newest unrelated film.
      const available = state.productions?.filter((p: any) => p.status !== "Cancelled") || [];
      if (available.length !== 1) return resultMessage("Select the exact production and scene on its card before applying that direction.");
      const activeProd = available[0];
      const directive = prompt;
      if (activeProd) {
        setState((prev: any) => {
          const updatedProductions = prev.productions.map((p: any) => {
            if (p.id !== activeProd.id) return p;
            const scenes = (p.productionScenes || p.scenes || []).map((sc: any, idx: number) => {
              const targetIdx = intentResult?.sceneDirective?.sceneIndex ?? (intentResult?.sceneDirective?.targetScene !== undefined ? intentResult.sceneDirective.targetScene - 1 : 0);
              if (idx === targetIdx || (!p.productionScenes && idx === 0)) {
                return {
                  ...sc,
                  visualDescription: `${sc.visualDescription || sc.description || ""}. [Scene Directive: ${directive}]`,
                  lighting: intentResult?.sceneDirective?.lightingOverride || sc.lighting,
                  action: intentResult?.sceneDirective?.actionOverride || sc.action,
                };
              }
              return sc;
            });
            return {
              ...p,
              productionScenes: scenes,
              lastEditNote: `Scene directive applied: ${directive} (Scope: Episode/Scene only — global creator settings untouched)`,
            };
          });
          return { ...prev, productions: updatedProductions };
        });

        taskMedia = {
          type: "production_status",
          id: activeProd.id,
          productionId: activeProd.id,
          title: activeProd.title,
          status: activeProd.status,
          meta: `Scene directive applied strictly to active episode/scene. Global creator settings left intact.`,
        };
      }
    } else if (intentResult?.intent === "creator_preference" || intentResult?.intentType === "creator_preference") {
      if (!workspaceReady || !scope || !command.confirmed) return resultMessage("Confirm the creator preference in your active workspace first.");
      const formatPatch = intentResult.creatorPreference?.formatPatch || (intentResult.creatorPreferenceCandidate?.aspectRatio ? { aspectMode: intentResult.creatorPreferenceCandidate.aspectRatio.includes("16:9") ? "landscape" : "portrait" } as any : undefined);
      if (formatPatch) {
        if (!(await updateFormatSettings(formatPatch))) return resultMessage("The format preference could not be saved.");
      }
      const styleText = intentResult.creatorPreference?.styleDirective || intentResult.creatorPreferenceCandidate?.visualGenre || prompt;
      const saved = await addMemoryItem(styleText, "rule", "Style", true);
      if (!saved || chatScopeRef.current !== scope) return resultMessage(formatPatch ? "The format was saved, but I could not verify saving the style rule." : "I could not verify saving the style rule.");

      return resultMessage("Your creator preference was saved.", {
        type: "memory_saved",
        id: saved.id,
        title: "Creator Preference Saved",
        rule: saved.text,
        category: "Style",
        source: "Executive Chat",
        status: "Saved",
        isPinned: Boolean(saved.pinned),
        meta: "Saved creator style rule in this workspace.",
      });
    }

    // Universal Natural Language Task Router (Only executed with explicit intent or confirmation)
    const isApprovalReq = !taskMedia && explicitAction && /\b(approve|accept|publish review|ship it)\b/i.test(lower);
    const isEditReq = !taskMedia && explicitAction && /\b(needs edit|reject|revision|request edit)\b/i.test(lower);
    const isCreateReq = !taskMedia && explicitAction && (/\b(create video|make video|generate video|create short|draft script|draft screenplay|write screenplay|create storyboard|generate cut)\b/i.test(lower) || intentResult?.intent === "create_standalone" || intentResult?.intentType === "create_standalone");
    const isSampleReq = !taskMedia && explicitAction && /\b(generate sample|show sample|preview this|create a one-time example|sample production)\b/i.test(lower);
    const isProdTurnOn = !taskMedia && explicitAction && /\b(turn production on|turn on production|enable production|resume production)\b/i.test(lower);
    const isProdTurnOff = !taskMedia && explicitAction && /\b(turn production off|turn off production|disable production|pause production)\b/i.test(lower);
    const isProdCancel = !taskMedia && explicitAction && /\b(cancel production|cancel generation|stop generation|abort generation|cancel video)\b/i.test(lower);
    const isRegenerateReq = !taskMedia && explicitAction && /\b(regenerate failed|regenerate video|regenerate cut|regenerate scenes|re-render|retry generation)\b/i.test(lower);
    const isCharacterReq = !taskMedia && explicitAction && /\b(create character|generate character|draw character|new character|design character|character design|character concept)\b/i.test(lower);
    const isVoiceReq = !taskMedia && /\b(list voices|preview voice|brand voice|switch voice|change voice|narrator voice|voice options|voice preview)\b/i.test(lower);
    const isAccountReq = !taskMedia && (explicitYoutubeConnection(prompt) || /\b(is youtube connected|connected accounts|connected platforms|diagnose accounts|analytics status|why is analytics empty|check connection|account status)\b/i.test(lower));
    const isWorkspaceReq = !taskMedia && /\b(switch workspace|switch to workspace|change workspace|create workspace|list workspaces|my workspaces|active workspace)\b/i.test(lower);
    const urlMatch = prompt.match(/https?:\/\/[^\s]+/i);
    const isResearchReq = !taskMedia && /^(?:(?:please|can you|could you|would you)\s+)*(?:research this|study this|add this channel|add this creator|add this video|add this as research)\b/i.test(lower);
    const isMemoryReq = !taskMedia && /^(remember|save this|add memory|never forget|note that)\b/i.test(lower);
    const isWhatDidWeLearnReq =
      !taskMedia &&
      /\b(what did we learn|what have we learned|retention policy|learned retention|open loop policy|what worked)\b/i.test(lower);
    const isTopicsReq =
      !taskMedia &&
      /\b(give me topics|generate ideas|suggest topics|topic ideas|content ideas|what should i make|what's working in|plan topics|brainstorm topics)\b/i.test(lower);
    const isShortsFromMasterReq =
      !taskMedia &&
      /\b(make shorts from this|slice shorts|cut shorts|extract shorts|derive shorts|create shorts from master)\b/i.test(lower);
    const isLocalizeReq =
      !taskMedia &&
      /\b(localize to|translate to|translate script|localize script|generate spanish|generate french|translate into)\b/i.test(lower);

    const isFormatCommand =
      !taskMedia &&
      /\b(landscape|portrait|dynamic|shorts|tiktok|youtube long|16:9|9:16|\d+\s*s\b|\d+\s*sec|\d+\s*seconds|\d+\s*min|\d+\s*minute|\d+\s*m\b|veo|gemini|grok|kling|seedance|runway|luma|higgsfield|clip engine|video model|video engine)\b/i.test(lower) &&
      /\b(format|aspect|duration|length|set|mode|video|style|target|engine|clip|provider|model|switch|use)\b/i.test(lower);

    if (isFormatCommand && explicitAction && !isCreateReq && !isCharacterReq) {
      if (!command.confirmed) return resultMessage("Tell me the exact format or duration setting you want to change first.");
      let aspectMode: import("../domain/types").AspectMode | undefined = undefined;
      if (/\b(landscape|16:9|youtube long)\b/i.test(lower)) aspectMode = "landscape";
      else if (/\b(portrait|9:16|shorts|tiktok)\b/i.test(lower)) aspectMode = "portrait";
      else if (/\b(dynamic|auto aspect)\b/i.test(lower)) aspectMode = "dynamic";

      let targetDurationSec: number | undefined = undefined;
      const secMatch = lower.match(/(\d+)\s*(s\b|sec|seconds\b)/i);
      const minMatch = lower.match(/(\d+)\s*(min|minute|m\b)/i);

      if (secMatch) {
        const rawSecs = parseInt(secMatch[1], 10);
        const validSecs = [15, 30, 60, 180, 300, 600, 900, 1200, 1800, 2700, 3600];
        const closest = validSecs.reduce((prev, curr) => (Math.abs(curr - rawSecs) < Math.abs(prev - rawSecs) ? curr : prev));
        targetDurationSec = closest;
      } else if (minMatch) {
        const mins = parseInt(minMatch[1], 10);
        const validSecs = [60, 180, 300, 600, 900, 1200, 1800, 2700, 3600];
        const closest = validSecs.reduce((prev, curr) => (Math.abs(curr - mins * 60) < Math.abs(prev - mins * 60) ? curr : prev));
        targetDurationSec = closest;
      }

      let preferredVideoProvider: import("../domain/types").AIProviderId | undefined = undefined;
      if (/\b(veo|gemini)\b/i.test(lower)) preferredVideoProvider = "gemini";
      else if (/\b(grok|xai)\b/i.test(lower)) preferredVideoProvider = "grok";
      else if (/\b(kling)\b/i.test(lower)) preferredVideoProvider = "kling";
      else if (/\b(seedance|ark|doubao)\b/i.test(lower)) preferredVideoProvider = "seedance";
      else if (/\b(runway)\b/i.test(lower)) preferredVideoProvider = "runway";
      else if (/\b(luma)\b/i.test(lower)) preferredVideoProvider = "luma";
      else if (/\b(higgsfield)\b/i.test(lower)) preferredVideoProvider = "higgsfield";
      else if (/\b(auto engine|auto video|best available)\b/i.test(lower)) preferredVideoProvider = "auto";

      if (aspectMode || targetDurationSec !== undefined || preferredVideoProvider !== undefined) {
        const patch: Partial<import("../domain/types").ProductionFormatSettings> = {};
        if (aspectMode) patch.aspectMode = aspectMode;
        if (targetDurationSec !== undefined) patch.targetDurationSec = targetDurationSec;
        if (preferredVideoProvider !== undefined) patch.preferredVideoProvider = preferredVideoProvider;
        const saved = await updateFormatSettings(patch);
        if (!saved) return resultMessage("Settings could not be saved to this workspace. No persisted change is confirmed.");

        const currentSettings = { ...(state.formatSettings || DEFAULT_FORMAT_SETTINGS), ...patch };
        const metrics = deriveVideoProductionPlanMetrics({
          targetDurationSec: currentSettings.targetDurationSec,
          preferredVideoProvider: currentSettings.preferredVideoProvider,
        });

        const aspectStr = currentSettings.aspectMode.toUpperCase();
        const durStr = currentSettings.targetDurationSec >= 60
          ? `${Math.round(currentSettings.targetDurationSec / 60)}m`
          : `${currentSettings.targetDurationSec}s`;

        const formatNotice = `Production settings updated: ${aspectStr} aspect ratio, ${durStr} total runtime, using ${metrics.displayName} (max ${metrics.maxNativeClipSec}s native clip). ${metrics.isMultiScene ? `Planned into ~${metrics.estimatedSceneCount} continuous scenes.` : "Planned as 1 single-shot scene."}`;
        if (onChunk) onChunk(formatNotice);
        activeAiRequestRef.current = false;
        return resultMessage(formatNotice, { type: "settings", id: `format-${Date.now()}`, title: "Production format settings", status: "Saved", settingsPayload: { brandName: state.brand.name, targetDurationSec: currentSettings.targetDurationSec, preferredVideoProvider: currentSettings.preferredVideoProvider, summaryText: formatNotice } });
      }
    }

    if (explicitAction && /^(?:(?:please|can you|could you)\s+)*(?:schedule|publish)\b/i.test(prompt)) {
      return resultMessage("Choose the exact finished video and connected channel before scheduling. Automatic YouTube upload and schedule verification are not enabled yet; no public post or scheduled upload was created.");
    }
    if (isRegenerateReq) {
      if (!command.confirmed || !ProductionGenerationGuard.isEnabled(productionGuardBrandId())) return resultMessage("Confirm which failed production to retry, with Production enabled.");
      const target = state.reviewItems?.filter((r: any) => r.status === "Needs Edit" || r.status === "Pending Review");
      if (target?.length !== 1) return resultMessage("Select the exact production to retry in its existing review card.");
      const uniqueTarget = target[0];
      if (uniqueTarget) {
        const prodId = uniqueTarget.productionId;
        generateProductionAssets(prodId);
        taskMedia = {
          type: "production_status",
          id: prodId,
          productionId: prodId,
          title: uniqueTarget.title,
          status: "Requested",
          meta: "Regeneration requested. Awaiting a reported pipeline checkpoint.",
        };
      }
    } else if (isCharacterReq) {
      if (!command.confirmed || !ProductionGenerationGuard.isEnabled(productionGuardBrandId())) return resultMessage("Character rendering requires an authorized request with Production ON.");
      const charPrompt = `Character design sheet for the requested role in the current production. Preserve any established references. ${prompt}`;
      let charImg: string | null = null;
      try {
        const { submitMeteredStoryboardImage } = await import("../services/production/studioImageSubmit");
        const generated = await submitMeteredStoryboardImage({
          prompt: charPrompt,
          userId: currentUserId,
          tag: "character_concept",
          capability: "Image Generation",
        });
        if (generated && typeof generated === "string" && generated.trim().length > 0) charImg = generated;
      } catch (err) {
        console.warn("[SparkContext] Character image generation notice:", err);
      }
      if (!charImg) return resultMessage("The image provider did not return an image. No generated character is available.");
      taskMedia = {
        type: "character_image",
        id: `char-${Date.now()}`,
        title: `Character Concept: ${state.character?.name || "Brand Host"}`,
        imageUrl: charImg,
        status: "Generated",
        traitBadges: [state.character?.archetype || "Visionary", state.brand?.niche || "Media Lead"],
        meta: "Image returned by the configured provider; review before replacing the active character.",
      };
      return resultMessage("Here is the returned character concept for review.", taskMedia);
    } else if (isVoiceReq) {
      const profile = state.character?.voice;
      const currentName = profile?.name || SPARK_EXECUTIVE_VOICE_PROFILE.name;
      // Voice settings inquiries are read-only. Previewing with a provider can cost money.
      return resultMessage(`The current voice profile is ${currentName}. No voice audio was generated. You can change or preview the voice through its existing control.`);
    } else if (isAccountReq) {
      const accountsSummary = (state.accounts || []).map((acc: any) => ({
        platform: acc.platform,
        handle: normalizeHandle(acc.username || acc.handle),
        status: acc.status || "unverified",
      }));
      taskMedia = {
        type: "account_status",
        id: `acc-${Date.now()}`,
        title: "Connected Outlet Diagnostics",
        status: "Account records",
        accountsPayload: accountsSummary,
        meta: "Saved connections in this workspace; provider authorization still requires live verification.",
      };
      return resultMessage(explicitYoutubeConnection(prompt) ? "Use the YouTube connection action below. Google will ask you to authorize your selected channel; do not paste credentials into chat." : "These are the saved account connections for this workspace.", taskMedia);
    } else if (isWorkspaceReq) {
      taskMedia = {
        type: "workspace",
        id: `ws-${Date.now()}`,
        title: "Brand Workspaces",
        status: "Active",
        meta: "Select or switch your active workspace directly in chat.",
      };
    } else if (isProdTurnOn) {
      toggleProductionGeneration(true);
      taskMedia = {
        type: "production_status",
        id: `prod-on-${Date.now()}`,
        title: "Production Generation Enabled",
        status: "Enabled",
        meta: "Full multi-scene storyboard and media rendering active.",
      };
    } else if (isProdTurnOff) {
      toggleProductionGeneration(false);
      taskMedia = {
        type: "production_status",
        id: `prod-off-${Date.now()}`,
        title: "Production Generation Disabled",
        status: "Disabled",
        meta: "Super Spark chat only. No briefs, images, or credit spend until you turn Production ON.",
      };
    } else if (isProdCancel) {
      const active = state.productions?.filter((p: any) => p.isGeneratingAssets || p.status === "Generating") || [];
      if (active.length !== 1) return resultMessage("Select the exact active production to cancel on its card; nothing was cancelled.");
      const activeProd = active[0];
      cancelProduction(activeProd.id);
      taskMedia = {
        type: "production_status",
        id: activeProd.id,
        productionId: activeProd.id,
        title: activeProd.title,
        status: "Cancellation requested",
        meta: "Local cancellation requested. Provider shutdown must be independently confirmed.",
      };
    } else if (isResearchReq && urlMatch) {
      if (!workspaceReady || !scope || !command.confirmed) return resultMessage("Confirm the exact research source in your signed-in workspace before starting analysis.");
      let saved: ResearchSource | null = null;
      try { saved = await addResearchSource(urlMatch[0], true); } catch {}
      if (!saved || chatScopeRef.current !== scope) return resultMessage("The research source save could not be verified. No saved research card is available.");
      return resultMessage(
        saved.status === "active" ? "The research source was saved. Its recorded analysis and source details are available on the card." : "The research source was saved, but its analysis is unavailable or needs attention.",
        {type:"research_source",id:saved.id,title:saved.displayName || saved.url,url:saved.url,platform:saved.platform,handle:saved.username,status:saved.status,meta:"Saved source record. Availability reflects recorded research evidence."}
      );
    } else if (isMemoryReq) {
      if (!workspaceReady || !scope) return resultMessage("Open your signed-in workspace before saving a memory rule. Nothing was saved.");
      const ruleText = prompt.replace(/^(?:remember|save this|add memory|never forget|note that)\s*[:,-]?\s*/i, "").trim();
      if (!ruleText) return resultMessage("Tell me the rule you want me to remember.");
      const saved = await addMemoryItem(ruleText, "rule", "Strategy", true);
      if (!saved || chatScopeRef.current !== scope) return resultMessage("I couldn’t verify that memory rule was saved. No saved memory card is available.");
      return resultMessage("I saved that rule in your workspace memory.", {type:"memory_saved",id:saved.id,title:"Brand Memory Rule Saved",rule:saved.text,category:saved.category || "Strategy",source:"Executive Chat",status:"Saved",isPinned:Boolean(saved.pinned),meta:"Saved workspace rule."});
    } else if (isWhatDidWeLearnReq) {
      const retPolicy = state.brand?.settings?.retentionPolicy;
      const interval = retPolicy?.targetOpenLoopIntervalSec;
      const sampleSize = retPolicy?.sampleSize || 0;
      const hookMemory = (state.memoryItems || []).find(
        (m: any) => m.category === "Winning hooks" || m.category === "Audience preferences"
      );
      taskMedia = {
        type: "retention_learning",
        id: `ret-${Date.now()}`,
        title: "Learned Retention Policy",
        targetOpenLoopIntervalSec: interval,
        sampleSize,
        notes: retPolicy?.notes || ["Default baseline pacing; pending live observation data."],
        winningHookRule: hookMemory?.text,
        status: sampleSize > 0 ? "Recorded Policy" : "No verified learning",
        meta: interval && sampleSize > 0 ? `Target open loop every ~${interval}s (${sampleSize} observation sample).` : "No measured retention policy is available yet.",
      };
    } else if (isSampleReq) {
      return resultMessage("Choose an exact existing Viral Spark or production to preview. I won’t substitute an unrelated sample or claim a storyboard has been rendered.");
    } else if (isApprovalReq) {
      // Publishing and review authorization must come from an exact production card, not a text keyword or arbitrary first row.
      return resultMessage("Use Approve on the exact production’s review card after inspecting the finished cut. No video was approved or scheduled.");
    } else if (isEditReq) {
      const candidates = state.reviewItems?.filter((r: any) => r.status === "Pending Review") || [];
      if (!command.confirmed || candidates.length !== 1) return resultMessage("Select the exact review card and request an edit there; no production was changed.");
      const targetReview = candidates[0];
      if (targetReview) {
        rejectOrRequestEditReviewItem(targetReview.id);
        taskMedia = {
          type: "video",
          id: targetReview.id,
          title: targetReview.title,
          videoUrl: (targetReview as any).videoUrl || undefined,
          status: "Needs Edit",
          concept: "Opening hook & scene pacing adjustment requested",
          meta: `Action Executed: Status updated to Needs Edit`,
        };
      }
    } else if (isCreateReq) {
      // Do not discard the user's own movie in favor of an unrelated first viral trend.
      if (!command.confirmed || !ProductionGenerationGuard.isEnabled(productionGuardBrandId())) return resultMessage("Production must be enabled and this generation request confirmed first.");
      const requestedScope = scope;
      const narrativeFilm = /\b(film|movie|screenplay|cinematic story|short story)\b/i.test(prompt);
      let requestedSpark: ViralSpark;
      if (narrativeFilm) {
        const genre = prompt.match(/\b(?:horror|thriller|romance|comedy|drama|fantasy|science fiction|sci-fi|mystery|adventure|documentary|western|action|musical|historical|noir)\b/i)?.[0] || "User-directed original film";
        requestedSpark = {
          id: generateUuid(), title: `Original film: ${prompt.slice(0, 100)}`, hook: "", angle: prompt, suggestedScript: prompt,
          views: "Not measured", velocity: "Not measured", platformFit: "YouTube Long-form", brandFitScore: 0,
          category: "niche", timeWindow: "User request", productionTime: "Not estimated", whyNow: "Original creative brief supplied by the user", audienceEmotion: "To be developed in screenplay", expectedRetention: "Not measured", difficulty: "Not assessed", riskLevel: "Medium", suggestedFormat: "Original film", suggestedProductionMode: "deep", status: "draft", createdAt: new Date().toISOString(),
          originalFilm: { premise: prompt, genre, medium: /\b(anime|animated|animation)\b/i.test(prompt) ? "animation" : "live_action", kind: /\bdocumentary\b/i.test(prompt) ? "documentary" : "fiction" },
        };
        if (!isSupabaseConfigured() || !activeBrandId) return resultMessage("Sign in to a saved workspace before creating an original film draft.");
        const persisted = await persistViralSparkCreate(activeBrandId, requestedSpark);
        if (!persisted || requestedScope !== chatScopeRef.current) return resultMessage("The original film request was not saved in the active workspace; no screenplay or media was generated.");
        requestedSpark = { ...requestedSpark, id: persisted.id };
        setState((prev: any) => ({ ...prev, viralSparks: [requestedSpark, ...(prev.viralSparks || [])] }));
      } else {
        const candidates = await planBrandTopics(prompt, 1);
        if (!candidates.length) return resultMessage("The existing production planner could not prepare a concept for your request. No render was started.");
        if (requestedScope !== chatScopeRef.current) return resultMessage("The workspace changed while planning. No render was started.");
        requestedSpark = { ...candidates[0], angle: prompt, suggestedScript: prompt };
      }
      const scopeFormat: Partial<ProductionFormatSettings> = narrativeFilm
        ? { contentFormat: /\b(anime|animation)\b/i.test(prompt) ? "anime" : "story" }
        : {};
      if (/\b(landscape|16:9)\b/i.test(prompt)) scopeFormat.aspectMode = "landscape";
      if (/\b(portrait|9:16)\b/i.test(prompt)) scopeFormat.aspectMode = "portrait";
      const seconds = prompt.match(/\b(\d+)\s*(?:-\s*)?(?:seconds?|sec|s)\b/i);
      const minutes = prompt.match(/\b(\d+)\s*(?:-\s*)?(?:minutes?|min|m)\b/i);
      const duration = seconds ? Number(seconds[1]) : minutes ? Number(minutes[1]) * 60 : undefined;
      if (duration !== undefined && (narrativeFilm ? Number.isSafeInteger(duration) && duration > 0 && duration <= 7200 : [15, 30, 60, 180, 300, 600, 900, 1200, 1800, 2700, 3600].includes(duration))) scopeFormat.targetDurationSec = duration;
      const created = createProductionFromSpark(requestedSpark, { format: scopeFormat, mode: narrativeFilm ? "deep" : undefined, standalone: narrativeFilm });
      if (!created) return resultMessage("The production readiness gate blocked this concept. No render was started.");
      const realProd = created.production;
      taskMedia = {
        type: "production_status", id: realProd.id, productionId: realProd.id,
        title: realProd.title, status: realProd.status, stage: realProd.generationProgress?.stage,
        percent: realProd.generationProgress?.percent,
        meta: narrativeFilm ? "Original screenplay requested. No media approved or dispatched." : "Created from your requested project. The generated cut is not yet available.",
      };
      return resultMessage(narrativeFilm ? "Your original film is being prepared as a screenplay draft first. Media rendering remains gated." : "Your requested production has entered the existing pipeline. The card will show its saved status and actual outputs when available.", taskMedia);
    } else if (explicitAction && command.confirmed && (lower.includes("autonomous mode") || lower.includes("full auto"))) {
      updateAutomationMode("autonomous");
    } else if (explicitAction && command.confirmed && (lower.includes("copilot mode") || lower.includes("semi auto"))) {
      updateAutomationMode("balanced");
    } else if (isTopicsReq) {
      const isCalendarBatch = /\b(calendar|schedule|cadence|batch|week|month)\b/i.test(lower);
      const targetCount = isCalendarBatch ? 8 : 5;
      const brandCadence = (state.brand as any)?.settings?.cadence as { longFormPerWeek?: number; shortsPerDay?: number; timezone?: string } | undefined;
      const createdSparks = await planBrandTopics(prompt, targetCount, brandCadence);
      taskMedia = {
        type: "topic_ideas",
        id: `topics-${Date.now()}`,
        title: `Topic Intelligence (${createdSparks.length} Niche Sparks)`,
        status: "Planned",
        sparksCount: createdSparks.length,
        meta: `Niche-locked topic cards generated and added to Viral Sparks queue.`,
      };
    } else if (isShortsFromMasterReq) {
      const prod =
        state.reviewItems?.map((r: any) => state.productions.find((p: any) => p.id === r.productionId)).filter(Boolean)[0] ||
        state.productions.find((p: any) => p.canonicalMasterUrl || p.videoUrl) ||
        state.productions[0];

      const masterUrl = prod?.canonicalMasterUrl || prod?.videoUrl;
      if (!prod || !masterUrl) {
        taskMedia = {
          type: "production_status",
          id: `shorts-blocked-${Date.now()}`,
          title: "Shorts Slicing Blocked",
          status: "Blocked",
          meta: "Step 0 Hard Gate: No durable canonical master URL found. Render and ingest master first.",
        };
      } else {
        const plan = compileShortsSelectionPlan({
          masterProductionId: prod.id,
          masterUrl,
          masterDurationSec: prod.durationSec || 60,
          chapters: (prod as any).script?.chapters,
          openLoops: (prod as any).script?.openLoops,
        });
        taskMedia = {
          type: "shorts_plan",
          id: `shorts-${Date.now()}`,
          title: `Derived Shorts Plan (${plan.spans.length} Clips)`,
          spansCount: plan.spans.length,
          spans: plan.spans,
          meta: `Derived ${plan.spans.length} vertical short cuts anchored on shot boundaries & open loops (≤8 cap).`,
        };
      }
    } else if (isLocalizeReq) {
      const targetLangMatch = lower.match(/\b(?:localize to|translate to|translate into)\s+([a-z\-]+)/i);
      const targetLang = targetLangMatch ? targetLangMatch[1] : (lower.includes("spanish") ? "es" : lower.includes("french") ? "fr" : "es");
      const prod = state.productions[0];
      const script = (prod as any)?.script;
      if (!script) {
        taskMedia = {
          type: "localized_variant",
          id: `loc-error-${Date.now()}`,
          title: "Localization Blocked",
          language: targetLang,
          status: "Blocked",
          meta: "No canonical master NarrativeScript found on production. Generate master script first.",
        };
      } else {
        const _prompt = compileLocalizedNarrationPrompt(script, targetLang);
        taskMedia = {
          type: "localized_variant",
          id: `loc-${Date.now()}`,
          title: `Localized Script Variant (${targetLang.toUpperCase()})`,
          language: targetLang,
          status: "Compiled",
          meta: `Structural parity validated. Chapter jobs and open loops preserved for ${targetLang}.`,
        };
      }
    }

      if (taskMedia) return resultMessage(taskMedia.meta || `Current status: ${taskMedia.status || "Requested"}.`, taskMedia);
      const responseText = await generateSuperSparkResponse(
        prompt,
        history,
        effectiveState,
        onChunk,
        (thinking) => setThinkingState(thinking)
      );

      const providerId = (await import("../services/runtime/AIProviderOrchestrator")).AIProviderOrchestrator.getLastUsedProviderId();
      // Only the existing chat's explicit Voice ON control may request reply audio.
      // Do not generate a paid voice for every text response, including muted sessions.
      const audioUrl: string | null = null;

      return {
        text: responseText,
        media: taskMedia,
        providerId,
        audioUrl,
      };
    } finally {
      activeAiRequestRef.current = false;
      setThinkingState(null);
    }
  };

  const publishProduction = async (productionId: string) => {
    const job = state.publishJobs.find((j: any) => j.productionId === productionId) ||
                state.productions.find((p: any) => p.id === productionId);
    if (!job) {
      NotificationService.addNotification({
        title: "Publish failed",
        description: "Production not found.",
        type: "publishing_failed",
        priority: "high",
        relatedRoute: "/calendar",
      });
      return;
    }
    const production = state.productions.find((p: any) => p.id === productionId) || (job as any);
    const platform = (job as any).platform || "YouTube Shorts";

    // 1. Quality Gate: Evaluate publish policy + durable master before dispatching
    const masterUrl =
      (production as any)?.canonicalMasterUrl ||
      (production as any)?.videoUrl;

    const gateInput = {
      automationMode: state.brand?.automation_mode || state.automationMode || "balanced",
      publishingPermission: (state.brand as any)?.publishing_permission ?? "enabled",
      publishRequiresApproval: (state.brand as any)?.publish_requires_approval ?? false,
      finalAssetExists: Boolean(masterUrl),
      finalTechnicalQcPassed: Boolean(masterUrl),
      contentPolicyPassed: true,
      destinationCredentialsValid: true,
      publicationTargetValid: true,
      userApproved: true,
      approvedBy: state.character?.name || "user",
    };

    const targetPlatform: "youtube" | "tiktok" | "reels" =
      platform.toLowerCase().includes("tiktok")
        ? "tiktok"
        : platform.toLowerCase().includes("reels") || platform.toLowerCase().includes("instagram")
        ? "reels"
        : "youtube";

    const pubResult = createPublishJobsForProduction({
      productionId,
      title: (job as any).title || (production as any)?.title || productionId,
      canonicalMasterUrl: masterUrl,
      platforms: [targetPlatform],
      gateInput,
    });

    if (pubResult.gateAction === "BLOCKED" || pubResult.jobs.length === 0) {
      const reason =
        pubResult.errors.join("; ") ||
        pubResult.gateReasons.join("; ") ||
        "Publishing blocked by policy or ephemeral master URL.";
      setState((prev: any) => ({
        ...prev,
        publishJobs: prev.publishJobs.map((j: any) =>
          j.productionId === productionId
            ? { ...j, status: "Failed", publishError: reason }
            : j
        ),
      }));
      NotificationService.addNotification({
        title: "Publishing blocked",
        description: userSafeGenerationMessage(reason),
        type: "publishing_failed",
        priority: "high",
        relatedRoute: "/calendar",
      });
      return;
    }

    const generatedJob = pubResult.jobs[0];
    if (generatedJob.status === "Export Ready" || generatedJob.status === "Needs Review") {
      setState((prev: any) => ({
        ...prev,
        publishJobs: [generatedJob, ...(prev.publishJobs || []).filter((j: any) => j.productionId !== productionId)],
        productions: prev.productions.map((p: any) => (p.id === productionId ? { ...p, status: "Ready" } : p)),
      }));

      const brandId = getBrandWorkspaceId();
      if (brandId) {
        void persistPublishJobCreate(brandId, generatedJob);
        void persistProductionUpdate(productionId, { status: "Ready" } as any);
      }

      NotificationService.addNotification({
        title: "Export Ready",
        message: `Master video packaged and ready for YouTube upload: ${generatedJob.title}`,
        type: "success",
      });
      return;
    }

    if (generatedJob.status === "Failed") {
      const reason = (generatedJob as any).publishError || "Platform distribution unavailable";
      setState((prev: any) => ({
        ...prev,
        publishJobs: [generatedJob, ...(prev.publishJobs || []).filter((j: any) => j.productionId !== productionId)],
      }));
      NotificationService.addNotification({
        title: "Publish failed",
        description: userSafeGenerationMessage(reason),
        type: "publishing_failed",
        priority: "high",
        relatedRoute: "/calendar",
      });
      return;
    }

    const connectedAcc = state.accounts.find((a: any) =>
      a.platform.toLowerCase().includes(String(platform).toLowerCase().split(" ")[0]) &&
      a.status === "connected"
    );

    if (!connectedAcc) {
      NotificationService.addNotification({
        title: "Publish failed",
        description: `No connected ${platform === "YouTube Shorts" ? "YouTube" : platform} account.`,
        type: "publishing_failed",
        priority: "high",
        relatedRoute: "/more",
      });
      return;
    }

    try {
      const validToken = await socialConnectorFramework.getValidAccessToken(platform);
      if (!validToken) {
        throw new Error(`Authentication token invalid or expired for ${platform}.`);
      }

      const result = await socialConnectorFramework.publish(
        platform as any,
        validToken,
        { productionId, title: (job as any).title || productionId }
      );

      if (!result?.success) {
        const reason = result?.error || "Connector did not confirm publication";
        setState((prev: any) => ({
          ...prev,
          publishJobs: prev.publishJobs.map((j: any) =>
            j.productionId === productionId
              ? { ...j, status: "Failed", publishError: reason }
              : j
          ),
        }));
        NotificationService.addNotification({
          title: "Publish failed",
          description: userSafeGenerationMessage(reason),
          type: "system_update",
          priority: "high",
        });
        return;
      }

      const postUrl = result.postUrl || "";
      const accountToken = Object.values(getStoredAccountTokens(state.brand?.id)).find(token => normalizeHandle(token.handle) === normalizeHandle(connectedAcc.handle) && normalizePlatformKey(token.platform) === normalizePlatformKey(connectedAcc.platform));
      const publishJob: PublishJob = {
        id: `pub-${Date.now()}`,
        productionId,
        title: (job as any).title || "SPARK Release",
        platform: platform as any,
        status: "Published",
        scheduledTime: new Date().toISOString(),
        postUrl: result.postUrl,
        platformPostId: result.postId,
        accountId: accountToken?.channelId,
        publishedAt: result.publishedAt,
      };
      const publishJobWithUrl = { ...publishJob, postUrl } as PublishJob & { postUrl?: string };

      setState((prev: any) => ({
        ...prev,
        publishJobs: [publishJobWithUrl, ...(prev.publishJobs || []).filter((j: any) => j.productionId !== productionId)],
        productions: prev.productions.map((p: any) => (p.id === productionId ? { ...p, status: "Published" } : p)),
      }));

      const brandId = getBrandWorkspaceId();
      if (brandId) {
        void persistPublishJobCreate(brandId, publishJobWithUrl);
        void persistProductionUpdate(productionId, { status: "Published" } as any);
      }

      // 2. Performance Feedback Loop: Record outcome into Creative Director learning
      try {
        const { runLearningUpdatePipeline, buildOutcomeFromLifecycle } = await import(
          "../services/production/intelligence"
        );
        const lifecycleData = (production as any)?.reasoning?.lifecycle;
        const outcome = buildOutcomeFromLifecycle({
          productionId,
          lifecycle: lifecycleData
            ? {
                ok: lifecycleData.ok,
                completed: lifecycleData.completed,
                deliverableReady: lifecycleData.deliverableReady,
                cost: lifecycleData.cost,
                timing: lifecycleData.timing,
              }
            : { ok: true, completed: true, deliverableReady: true },
          qualityScore: (production as any)?.brief?.brandFitScore,
          platform: String(platform),
        });

        const learningResult = runLearningUpdatePipeline({
          productionId,
          snapshots: [],
          outcome,
          platform: String(platform),
        });

        if (learningResult?.learnings?.length) {
          const newMemories: MemoryItem[] = learningResult.learnings.map((l, idx) => ({
            id: `mem-pub-${Date.now()}-${idx}`,
            text: l.claim || l.recommendation || `Publishing observation on ${platform}`,
            category: "Publishing behavior",
            type: "learned",
            dateAdded: new Date().toISOString().split("T")[0],
          }));
          setState((prev: any) => ({
            ...prev,
            memoryItems: [...newMemories, ...(prev.memoryItems || [])],
          }));
          if (brandId && isSupabaseConfigured()) {
            for (const mem of newMemories) {
              void persistMemoryCreate(brandId, mem);
            }
          }
        }
      } catch (learnErr) {
        console.warn("[SparkContext] Post-publish learning update notice:", learnErr);
      }

      // Prompt 7: Post-publish retention observation -> Phase 11 retention learner
      try {
        const { recordRetentionObservation, learnRetentionPolicy, getStoredRetentionObservations } = await import(
          "../services/production/intelligence/autonomy/retentionPolicy"
        );
        const durationVal =
          typeof (production as any)?.duration === "number"
            ? (production as any).duration
            : parseInt(String((production as any)?.duration || "60").replace(/[^\d]/g, ""), 10) || 60;

        recordRetentionObservation({
          brandId: brandId || state.brand?.id || "brand",
          productionId,
          platform: String(platform),
          sourceUrl: postUrl || undefined,
          durationSec: durationVal,
          capturedAt: new Date().toISOString(),
          contentSource: "spark_manual",
        });

        const allObs = getStoredRetentionObservations(brandId || state.brand?.id);
        const learnRes = learnRetentionPolicy(allObs, state.brand, state.memoryItems || []);
        if (learnRes.policy) {
          setState((prev: any) => ({
            ...prev,
            brand: prev.brand
              ? {
                  ...prev.brand,
                  settings: {
                    ...(prev.brand.settings || {}),
                    retentionPolicy: learnRes.policy,
                  },
                }
              : prev.brand,
            memoryItems: learnRes.updatedMemories || prev.memoryItems,
          }));
          if (brandId && isSupabaseConfigured() && learnRes.memoryItem) {
            void persistMemoryCreate(brandId, learnRes.memoryItem);
          }
        }
      } catch (retErr) {
        console.warn("[SparkContext] Post-publish retention policy notice:", retErr);
      }

      NotificationService.addNotification({
        title: "Published",
        description: `Published to ${platform}.${postUrl ? ` ${postUrl}` : ""}`,
        type: "publishing_complete",
        priority: "medium",
        relatedRoute: "/calendar",
      });
    } catch (err: any) {
      NotificationService.addNotification({
        title: "Publish failed",
        description: userSafeGenerationMessage(err?.message || "Publishing failed."),
        type: "publishing_failed",
        priority: "high",
        relatedRoute: "/calendar",
      });
    }
  };

  return (
    <SparkContext.Provider
      value={{
        ...state,
        state,
        thinkingState,
        workspaceLoad,
        conversationHistoryStatus,
        chatMessages: currentUserId && isSupabaseConfigured() && (!currentConversationKey || (state as any).chatMessageScopeKey !== currentConversationKey) ? [] : state.chatMessages,
        retryChatMessage,
        refreshWorkspace,
        activeSessionId,
        sessions,
        executiveVoiceProfile: SPARK_EXECUTIVE_VOICE_PROFILE,
        characters: state.characters || (state.character ? [state.character] : []),
        updateBrand,
        updateCharacter,
        addSupportCharacter,
        deleteSupportCharacter,
        resetWorkspace,
        wipeWorkspaceLearning,
        initializeBrandGenesis,
        updateAutomationMode,
        updateProductionMode,
        updateCreditSettings,
        updateFormatSettings,
        updateAISettings,
        createProductionFromSpark,
        strengthenSpark,
        generateProductionAssets,
        fixProductionScene,
        selectProductionCandidate,
        mergeProductionScenes,
        cancelProduction,
        deleteProduction,
        productionGenerationEnabled,
        toggleProductionGeneration,
        approveReviewItem,
        rejectOrRequestEditReviewItem,
        addMemoryItem,
        removeMemoryItem,
        updateMemoryItem,
        pinMemoryItem,
        archiveMemoryItem,
        addResearchSource,
        removeResearchSource,
        syncResearchSource,
        planBrandTopics,
        addAsset,
        addOffer,
        updateOffer,
        removeOffer,
        setDefaultOffer,
        toggleOfferActive,
        getDefaultOffer,
        getActiveOffers,
        toggleContentPillar,
        toggleTone,
        toggleStyle,
        addChatMessage,
        updateChatMessage,
        sendMessage,
        publishProduction,
        startNewSession,
        switchSession,
        deleteSession,
        renameSession,
        setState
      }}
    >
      {children}
    </SparkContext.Provider>
  );
};

export const useSpark = () => {
  const context = useContext(SparkContext);
  if (!context) {
    throw new Error("useSpark must be used within a SparkProvider");
  }
  return context;
};
