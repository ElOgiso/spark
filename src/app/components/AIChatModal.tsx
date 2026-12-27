import {loadResume,saveResume,visionFromPath,pathForVision,isVisionPath,hasExplicitScreenPath,initialVisionForPath} from "../state/resumeState";
import {SparkV16InlineCard,makeV16CardText,v16ReadOnlyIntent,v16SnapshotKind,checkoutSelection,parseScheduledCreate} from "./muse/SparkV16InlineCards";
import {SparkV16Studio} from "./muse/SparkV16Studio";
import {SparkVisionScreens,type VisionSurface} from "./muse/SparkVisionScreens";
import {SparkV16Navigation} from "./muse/SparkV16Navigation";
import "./muse/spark-v16.css";
import {SparkMuseMobileHeader} from "./muse/SparkMuseMobileHeader";
import {useSparkMuseViewport} from "./muse/SparkMuseMobileShell";
import {activityFromExistingSpark} from "./muse/sparkAgentActivity";
import {ApprovedScreenplayDraftCard} from "./muse/ApprovedScreenplayDraftCard";
import {ApprovedMobileChatNav} from "./muse/ApprovedMobileChatNav";
import {ApprovedMobileHistory} from "./muse/ApprovedMobileHistory";
import {ApprovedChatSettingsOverlay,type ApprovedSettingsPage} from "./muse/ApprovedChatSettingsOverlay";
import "./muse/muse-chat-integration.css";
import { ChatProductionMedia } from "./ChatProductionMedia";
import { isProductionChatMedia, resolveChatProductionCard, safeChatMediaUrl } from "../services/production/ui/chatProductionCard";
import { openProductionReviewDetail } from "../services/production/homeReviewCardMedia";
import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import {
  X,
  Settings,
  ChevronLeft,
  ChevronRight,
  Mic,
  Volume2,
  VolumeX,
  Send,
  User,
  AudioLines,
  Loader2,
  Sparkles,
  CheckCircle2,
  Plus,
  Search,
  History,
  Clock,
  Trash2,
  Edit2,
  MoreVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Copy,
  Play,
  Pause,
  ExternalLink,
  Film,
  Bookmark,
  Pin,
  Radio,
  Layers,
  AlertTriangle,
  Sliders,
  ShieldCheck,
  Check,
  RotateCcw,
  Youtube,
  Twitter,
  Link as LinkIcon,
} from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { useSpark } from "../state/SparkContext";
import { useAuth } from "../state/AuthContext";
import { eventBus } from "../services/runtime/eventBus";
import { useXaiRealtime } from "../hooks/useXaiRealtime";
import { SparkLogo } from "./SparkLogo";
import { SPARK_EXECUTIVE_VOICE_PROFILE } from "../services/geminiService";
import { ProductionGenerationGuard } from "../services/production/ProductionGenerationGuard";
import { DepartmentActivity, DepartmentStep } from "./DepartmentActivity";
import { getStoredTheme, applyTheme } from "../theme";
import { ConversationSession, GenerationCreditSettings, DEFAULT_CREDIT_SETTINGS } from "../domain/types";
import { generateExecutiveReturnBriefing } from "../services/executiveBriefingService";
import { AIProviderOrchestrator } from "../services/runtime/AIProviderOrchestrator";
import { normalizeHandle, normalizePlatformKey } from "../domain/accountUtils";
import { getOAuthAuthorizationUrl } from "../services/socialIntegrationService";
import { getProviderLogo } from "./ui/AIProviderLogos";
import { LegalFlow, BrandGenesisFlow } from "./onboarding/BrandGenesisFlow";
import { setupOutstanding, setupReminderDue, setupReminderShouldHide, SETUP_REMINDER_TEXT, SETUP_REMINDER_SPOKEN } from "../services/chat/setupReminder";
import { CharacterStudioModal } from "./ui/CharacterStudioModal";
import { VoiceStudioModal } from "./ui/VoiceStudioModal";
import {parseChatSetupRequest} from "../services/chat/chatOnboarding";
import { SPARK_USE_CASES, useCaseDefinition } from "../domain/sparkExperience";
import { uploadBrandAssetFile, persistBrandUpdate } from "../backend/workspaceSync";
import { deriveVideoProductionPlanMetrics } from "../services/runtime/providerCapabilities";
import { SentenceExtractor, VoiceQueue, extractSentencesForVoice, flushSentencesForVoice, instantSpeechChunks, splitSentences } from "../services/chat/voiceQueue";
import { recordChatTiming } from "../services/chat/chatTiming";
import { createStreamRenderCoalescer } from "../services/chat/streamRenderCoalescer";
import { chatTurnFailure } from "../services/chat/chatTurnFailure";
import { invalidateVoiceFallbackToken, isVoiceFallbackCurrent, nextVoiceFallbackToken } from "../services/chat/voiceFallbackGate";
import { shouldSilenceVoiceOnSessionDelete, shouldSilenceVoiceOnSessionSwitch } from "../services/chat/sessionVoiceScope";
import { createTurnPresenceTracker, shouldStashTurnResult, takeDeliverableStashedTurnResults } from "../services/chat/turnReturn";
import { formatChatSpeedReport, isChatSpeedIntent, readChatTimings, spokenChatSpeedSummary } from "../services/chat/chatSpeedReport";
import { handleSourceChatMessage } from "../services/research/sourceChat";
import { handlePlanChatMessage, loadPlans } from "../services/chat/planChat";
import { SparkActivitySheet } from "./muse/SparkActivitySheet";
import { buildActivitySheet } from "./muse/sparkActivityData";
import { parseSettingsCommand, encodeSettingsCard, decodeSettingsCard, SETTINGS_CARD_CLOSED_RECEIPT, collapseSettingsCardPayload, expandSettingsCardPayload, applySettingsSetVerified, expandedSettingsCardId, savePendingSettingsAction, readPendingSettingsAction, clearPendingSettingsAction, settingDef, mediaGenerationRequestKind, type SettingsAction } from "../services/chat/settingsChat";
import { SparkSettingsInlineCard } from "./muse/SparkSettingsInlineCard";
import { encodeGenerationCard, decodeGenerationCard, imagePromptFromRequest, videoPromptFromRequest, voiceScriptFromRequest } from "../services/chat/generationChat";
import { SparkGenerationInlineCard } from "./muse/SparkGenerationInlineCard";
import { encodePublishingCard, decodePublishingCard, publishingRequest } from "../services/chat/publishingChat";
import { SparkPublishingInlineCard } from "./muse/SparkPublishingInlineCard";
import { encodeConnectCard, decodeConnectCard, connectRequest } from "../services/chat/connectChat";
import { supersededFocusedCards, showV16CardUpdates, isV16CardCollapsed, expandV16CardText, v16CardTitle, V16_CARD_CLOSED_RECEIPT } from "../services/chat/focusedCards";
import { SparkConnectInlineCard } from "./muse/SparkConnectInlineCard";
import { extractInlinePreviews, harvestResultPreviews, previewsToText } from "../services/chat/inlinePreview";
import { SparkInlinePreviews } from "./muse/SparkInlinePreviews";
import { runtimeFetch } from "../backend/runtimeFetch";
import { parseMemoryCommand, matchMemory, formatMemoryList, savePendingForget, readPendingForget, clearPendingForget, parseExportCommand, buildChatExport, buildMemoryExport } from "../services/chat/memoryExportChat";

const V16_SETUP_QUESTION = "So… what are we making first? A film, a series, a channel of shorts — or just tell me the idea in your own words. And if you’d rather look around first, say skip; I’ll be right here.";
const V16_SETUP_OPTIONS = [
  ["A short film","I want to make a short film"],
  ["A drama series","I want to make a drama series"],
  ["A talking avatar","I want a talking avatar"],
  ["Just exploring — skip setup","Skip setup"],
] as const;

interface AIChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (path: string) => void;
  /** Prefill only; never sends or triggers generation without the user. */
  initialPrompt?: string;
  onboardingEntry?: boolean;
  v16Root?: boolean;
}

export interface MessageMedia {
  type:
    | "video"
    | "storyboard"
    | "opportunity"
    | "production_status"
    | "character_image"
    | "voice_audio"
    | "research_source"
    | "settings"
    | "memory_saved"
    | "account_status"
    | "workspace";
  id: string;
  title: string;
  videoUrl?: string;
  coverFrame?: string;
  imageUrl?: string;
  audioUrl?: string;
  previewUrl?: string;
  url?: string;
  platform?: string;
  handle?: string;
  rule?: string;
  category?: string;
  source?: string;
  sceneCount?: number;
  duration?: string;
  status: string;
  concept?: string;
  meta?: string;
  percent?: number;
  stage?: string;
  isPinned?: boolean;
  voiceName?: string;
  voiceId?: string;
  traitBadges?: string[];
  productionId?: string;
  settingsPayload?: {
    brandName?: string;
    niche?: string;
    archetype?: string;
    targetDurationSec?: number;
    preferredVideoProvider?: string;
    creditSettings?: any;
    summaryText?: string;
  };
  accountsPayload?: Array<{
    platform: string;
    displayName: string;
    handle: string;
    status: "connected" | "needs_reconnect" | "disconnected";
    details?: string;
  }>;
  workspacesPayload?: Array<{
    id: string;
    name: string;
    niche?: string;
    isActive: boolean;
  }>;
}

function formatExecutiveThinkingStep(stepText?: string): string {
  if (!stepText) return "Working on it...";
  const lower = stepText.toLowerCase();

  if (lower.includes("research") || lower.includes("url") || lower.includes("channel") || lower.includes("pattern") || lower.includes("source")) {
    return "Analyzing the source...";
  }
  if (lower.includes("production") || lower.includes("storyboard") || lower.includes("scene") || lower.includes("render")) {
    return "Preparing your production...";
  }
  if (lower.includes("connect") || lower.includes("sync") || lower.includes("network")) {
    return "Connecting your research...";
  }
  if (lower.includes("final") || lower.includes("ready") || lower.includes("complete")) {
    return "Almost ready...";
  }
  if (lower.includes("plan") || lower.includes("strategy") || lower.includes("reasoning")) {
    return "Reviewing your request...";
  }
  return "Working on it...";
}

interface Message {
  id?: string;
  sender: "user" | "spark";
  text: string;
  timestamp: Date;
  media?: MessageMedia;
  isStreaming?: boolean;
  persistenceStatus?: "pending" | "saved" | "local_only" | "legacy";
  swarmSteps?: DepartmentStep[];
  activeDepartment?: string;
}

// Markdown formatter for AI responses
const FormattedText: React.FC<{ content: string }> = ({ content }) => {
  if (!content) return null;

  const lines = content.split("\n");
  return (
    <div className="space-y-2">
      {lines.map((line, idx) => {
        if (!line.trim()) return <div key={idx} className="h-1" />;
        if (line.startsWith("### ")) {
          return (
            <h3 key={idx} className="text-sm font-bold text-foreground mt-3 mb-1">
              {line.replace("### ", "")}
            </h3>
          );
        }
        if (line.startsWith("## ")) {
          return (
            <h2 key={idx} className="text-base font-bold text-foreground mt-3 mb-1">
              {line.replace("## ", "")}
            </h2>
          );
        }
        if (line.startsWith("# ")) {
          return (
            <h1 key={idx} className="text-xl font-black text-foreground mt-4 mb-2">
              {line.replace("# ", "")}
            </h1>
          );
        }

        const parts = line.split(/(\*\*[^*]+\*\*)/g);
        return (
          <p key={idx} className="leading-relaxed">
            {parts.map((part, pIdx) => {
              if (part.startsWith("**") && part.endsWith("**")) {
                return (
                  <strong key={pIdx} className="font-semibold text-foreground">
                    {part.slice(2, -2)}
                  </strong>
                );
              }
              return part;
            })}
          </p>
        );
      })}
    </div>
  );
};

export function AIChatModal({ isOpen, onClose, onNavigate: externalNavigate, initialPrompt, onboardingEntry = false, v16Root = false }: AIChatModalProps) {
  const isSparkMediaTheme = getStoredTheme() === "spark_media";
  const reduceMotion = useReducedMotion() === true;
  const auth = useAuth();
  const sparkState = useSpark() as any;
  const {
    brand,
    character,
    productions = [],
    reviewItems = [],
    accounts = [],
    researchSources = [],
    memoryItems = [],
    creditSettings,
    formatSettings,
    updateBrand,
    updateCharacter,
    updateCreditSettings,
    updateFormatSettings,
    cancelProduction,
    approveReviewItem,
    rejectOrRequestEditReviewItem,
    createProductionFromSpark,
    generateAssetsForProduction,
    generateProductionAssets,
    updateAutomationMode,
    addMemoryItem,
    removeMemoryItem,
    pinMemoryItem,
    addResearchSource,
    removeResearchSource,
    syncResearchSource,
    sendMessage,
    chatMessages,
    addChatMessage,
    updateChatMessage,
    setState,
    activeSessionId,
    sessions = [],
    startNewSession,
    switchSession,
    deleteSession,
    renameSession,
  } = sparkState;

  const messages: Message[] = chatMessages || [];
  const resumeScope=`${auth.currentUser?.id||"local"}:${auth.brand?.id||brand?.id||"local"}`;
  const [initialResume]=useState(()=>v16Root?loadResume(resumeScope):null);
  const [museCompact,setMuseCompact]=useState(()=>typeof matchMedia!=="undefined"&&matchMedia("(max-width:860px)").matches);
  useEffect(()=>{if(typeof matchMedia==="undefined")return;const q=matchMedia("(max-width:860px)");const change=()=>setMuseCompact(q.matches);q.addEventListener?.("change",change);return()=>q.removeEventListener?.("change",change);},[]);
  const museShellRef=useRef<HTMLDivElement>(null);
  useSparkMuseViewport(museShellRef,isOpen);
  const [initialPath]=useState(()=>typeof window!=="undefined"?window.location.pathname:"/");
  const explicitScreen=v16Root&&hasExplicitScreenPath(initialPath);
  const [museSettings,setMuseSettings]=useState<"home"|ApprovedSettingsPage|null>(!explicitScreen&&initialResume?.surface==="settings"?(initialResume.settingsPage as any)||"home":null);
  const [museActions,setMuseActions]=useState(false);
  const [museActivityOpen,setMuseActivityOpen]=useState(false);
  const [museGallery,setMuseGallery]=useState(!explicitScreen&&initialResume?.surface==="studio");
  const [vision,setVision]=useState<VisionSurface|null>(()=>v16Root?initialVisionForPath(initialPath,initialResume?.vision):null);
  const [navNotice,setNavNotice]=useState("");
  const [museAdvancedNotice,setMuseAdvancedNotice]=useState("");
  // Maps navigation to the approved chat/sheets and gallery; never mounts a
  // legacy dashboard just because a newer presentation is selected.
  const onNavigate=(path:string)=>{
    if(!v16Root){externalNavigate?.(path);return;}
    setMuseGallery(false);setMuseAdvancedNotice("");
    const base=path.split("?")[0];
    if(base==="/chat"){setMuseSettings(null);setVision(null);return;}
    if(base==="/"||base==="/home"){setMuseSettings(null);setVision("home");return;}
    if(base==="/studio"||base==="/my-spark"){setMuseSettings(null);setVision("studio");return;}
    if(base==="/needs-you"||base.startsWith("/review")){setMuseSettings(null);setVision("needs");return;}
    if(base==="/library"){setMuseSettings(null);setVision("library");return;}
        if(base==="/analytics"||base==="/viral-sparks"){setMuseSettings(null);setInputText(base==="/analytics"?"Show my actual analytics":"What is trending for my project?");return;}
    if(base==="/more/accounts"||base==="/calendar"){setMuseSettings("channels");return;}
    if(base==="/more/assets"||base==="/more/memory"){setMuseSettings("library");return;}
    if(base==="/more"||base==="/more/theme"){setMuseSettings("home");return;}
    setMuseSettings("home");setMuseAdvancedNotice("This detailed control is available in the original Spark. You can switch in Appearance & theme, then switch back whenever you want.");
  };
  const [attachmentBusy,setAttachmentBusy]=useState(false);
  const [attachmentNotice,setAttachmentNotice]=useState("");
  const attachmentFlight=useRef(false);
  const attachmentInput=useRef<HTMLInputElement>(null);
  const attachmentAlive=useRef(true);
  useEffect(()=>{attachmentAlive.current=true;return()=>{attachmentAlive.current=false;}},[]);

  const museTurnScope=useRef<string|null>(null);
  useEffect(()=>{if(v16Root)saveResume(resumeScope,{surface:museGallery?"studio":museSettings?"settings":"chat",settingsPage:museSettings,vision,sessionId:activeSessionId||initialResume?.sessionId||null});},[v16Root,resumeScope,museGallery,museSettings,vision,activeSessionId]);
  // Keep the URL on the visible screen so refresh, share and the back
  // button land where the user actually is; never rewrite auth/OAuth/admin.
  const urlSyncRef=useRef<{init:boolean;pop:boolean}>({init:false,pop:false});
  useEffect(()=>{if(!v16Root||typeof window==="undefined")return;const cur=window.location.pathname;if(!isVisionPath(cur))return;const next=pathForVision(vision);const first=!urlSyncRef.current.init;urlSyncRef.current.init=true;const fromPop=urlSyncRef.current.pop;urlSyncRef.current.pop=false;if(cur.replace(/\/$/,"")!==next&&!(vision===null&&cur==="/")){if(first||fromPop)window.history.replaceState({},"",next);else window.history.pushState({},"",next);}},[v16Root,vision]);
  useEffect(()=>{if(!v16Root)return;const onPop=()=>{const p=window.location.pathname;if(isVisionPath(p)){urlSyncRef.current.pop=true;setTimeout(()=>{urlSyncRef.current.pop=false;},0);setMuseSettings(null);setMuseGallery(false);setVision(visionFromPath(p));}};window.addEventListener("popstate",onPop);return()=>window.removeEventListener("popstate",onPop);},[v16Root]);
  const [setupVisible,setSetupVisible] = useState(onboardingEntry);
  const [setupFlowOpen,setSetupFlowOpen] = useState(false);
  const [setupReminderAt,setSetupReminderAt] = useState<number|null>(null);
  const [setupReminderVisible,setSetupReminderVisible] = useState(false);
  const [legalOpen,setLegalOpen] = useState(false);
  const [legalAccepted,setLegalAccepted] = useState(false);
  const [setupStudio,setSetupStudio] = useState<"character"|"voice"|null>(null);
  const [setupSaving,setSetupSaving] = useState(false);
  const [setupError,setSetupError] = useState("");
  const setupOwner=auth.currentUser?.id;
  const setupBrandId=auth.brand?.id;
  const setupScopeRef=useRef("");
  setupScopeRef.current=JSON.stringify([setupOwner,setupBrandId]);
  const setupReady=Boolean(setupOwner && setupBrandId && auth.brand?.owner_id===setupOwner && sparkState.workspaceLoad?.brandId===setupBrandId && sparkState.workspaceLoad?.status==="ready");
  const setupBrandSettings=(auth.brand?.audience as any)?.settings;
  const acceptedExistingAgreement=setupBrandSettings?.chat_legal_agreement_version==="existing-genesis-v1" && Number.isFinite(Date.parse(setupBrandSettings?.chat_legal_accepted_at||""));
  const needsConsent=Boolean(auth.isAuthenticated && auth.brand?.owner_id===setupOwner && !auth.isOnboardingComplete && !legalAccepted && !acceptedExistingAgreement);
  const setupIsOutstanding=setupOutstanding({isAuthenticated:auth.isAuthenticated,isOnboardingComplete:auth.isOnboardingComplete,ownsBrand:Boolean(setupOwner && auth.brand?.owner_id===setupOwner),flowOpen:setupFlowOpen});
  const setupUserMessages=(chatMessages||[]).filter(m=>m.sender==="user").length;
  // Gentle cadence: inline reminder every few user messages; if the user
  // just keeps chatting it disappears and the count restarts. No popup.
  useEffect(()=>{
    if(!setupIsOutstanding){setSetupReminderVisible(false);return;}
    if(setupReminderVisible && setupReminderShouldHide(setupUserMessages,setupReminderAt)){setSetupReminderVisible(false);setSetupReminderAt(setupUserMessages);return;}
    if(!setupReminderVisible && setupReminderDue(setupUserMessages,setupReminderAt)){setSetupReminderVisible(true);setSetupReminderAt(setupUserMessages);}
  },[setupIsOutstanding,setupUserMessages,setupReminderVisible,setupReminderAt]);
  const setupConsent=async()=>{
    if (!setupReady || !setupBrandId || setupSaving) {setLegalOpen(false);setSetupError("Workspace not verified. Please retry.");return;}
    const scope=setupScopeRef.current;setSetupSaving(true);setSetupError("");
    try {
      const acceptedAt=new Date().toISOString();
      const ok=await persistBrandUpdate(setupBrandId,{settings:{chat_legal_accepted_at:acceptedAt,chat_legal_agreement_version:"existing-genesis-v1"}});
      if(!ok || scope!==setupScopeRef.current) throw new Error("Could not verify agreement acceptance.");
      const saved=(await auth.refreshBrands()).find(row=>row.id===setupBrandId&&row.owner_id===setupOwner);
      if(scope!==setupScopeRef.current || (saved?.audience as any)?.settings?.chat_legal_accepted_at!==acceptedAt || (saved?.audience as any)?.settings?.chat_legal_agreement_version!=="existing-genesis-v1")throw new Error("Agreement receipt unavailable.");
      auth.setBrand(saved!);
      setLegalAccepted(true);setLegalOpen(false);
      addChatMessage({sender:"spark",text:"Thanks. We can set up your workspace now, or you can skip any optional item. What would you like to make?",timestamp:new Date()});
    } catch(e){setLegalOpen(false);setSetupError("Agreement acceptance could not be saved. Please retry.");}
    finally{setSetupSaving(false);}
  };
  const finishOptionalSetup=async()=>{
    if(needsConsent || !setupReady || !setupBrandId || setupSaving)return;
    const scope=setupScopeRef.current;setSetupSaving(true);setSetupError("");
    try{
      // Always persist (idempotent): local and in-memory profile flags
      // can read true while profiles.onboarding_complete is still false,
      // which previously skipped the save and still showed success.
      await auth.markOnboardingComplete(setupBrandId,true);
      if(scope!==setupScopeRef.current)return;
      setSetupVisible(false);
      addChatMessage({sender:"spark",text:"You can continue working here. Optional workspace, character and voice setup can be resumed by asking me to set up your workspace.",timestamp:new Date()});
    }catch{setSetupError("Setup completion could not be verified. Please retry.");}
    finally{setSetupSaving(false);}
  };
  const handleSetupMessage=async(text:string)=>{
    const clean=text.trim();
    if(/^(?:help me )?(?:set up|setup|start setup|resume setup)(?: my (?:workspace|brand|spark))?[.!]?$/i.test(clean)){
      setSetupReminderVisible(false);setSetupFlowOpen(true);addChatMessage({sender:"spark",text:"Let's set up your Spark together, one step at a time. You can pause anytime and pick up where you left off.",timestamp:new Date()});return true;
    }
    if(needsConsent){addChatMessage({sender:"spark",text:"Before we use production tools, please review the agreements. Workspace, character and voice setup can wait.",timestamp:new Date()});return true;}
    if(!setupVisible)return false;
    if(/^(?:skip|skip setup|skip for now|finish setup|done)[.!]?$/i.test(clean)){await finishOptionalSetup();return true;}
    if(/^(?:set up |choose |add )?(?:a |my )?(?:character|cast)[.!]?$/i.test(clean)){if(setupReady)setSetupStudio("character");else setSetupError("Workspace not verified. Please retry.");return true;}
    if(/^(?:set up |choose |add )?(?:a |my )?(?:voice|narrator)[.!]?$/i.test(clean)){if(setupReady)setSetupStudio("voice");else setSetupError("Workspace not verified. Please retry.");return true;}
    const request=parseChatSetupRequest(clean);
    // Optional setup does not hijack ordinary user requests after verified consent.
    if(request.kind==="unknown")return false;
    if(request.kind==="invalid_name"){addChatMessage({sender:"spark",text:"Please use a workspace name of 100 characters or fewer.",timestamp:new Date()});return true;}
    if(!setupReady||!setupBrandId){addChatMessage({sender:"spark",text:"I need the verified workspace before saving. Nothing has been changed.",timestamp:new Date()});return true;}
    const scope=setupScopeRef.current;
    const patch=request.kind==="name"?{name:request.name}:{purpose:request.purpose,settings:{sparkUseCase:request.useCase}};
    const ok=await persistBrandUpdate(setupBrandId,patch);
    if(scope!==setupScopeRef.current)return true;
    if(!ok){addChatMessage({sender:"spark",text:"I couldn't verify the workspace setting was saved. Please retry.",timestamp:new Date()});return true;}
    const saved=(await auth.refreshBrands()).find(row=>row.id===setupBrandId&&row.owner_id===setupOwner);
    if(scope!==setupScopeRef.current)return true;
    if(!saved || (request.kind==="name"?saved.name!==request.name:saved.purpose!==request.purpose||(saved.audience as any)?.settings?.sparkUseCase!==request.useCase)){
      addChatMessage({sender:"spark",text:"The workspace update was requested, but I could not verify the saved record. Refresh before retrying.",timestamp:new Date()});return true;
    }
    auth.setBrand(saved);
    void sparkState.refreshWorkspace();
    addChatMessage({sender:"spark",text:request.kind==="name"?"Workspace name saved: "+request.name+". What would you like to make?":"Purpose saved: "+useCaseDefinition(request.useCase).label+". You can name this workspace, choose character or voice, or finish setup.",timestamp:new Date()});
    return true;
  };
  const [inputText, setInputText] = useState(initialResume?.draft||"");
useEffect(()=>{if(v16Root)saveResume(resumeScope,{draft:inputText});},[v16Root,resumeScope,inputText]);
  useEffect(() => { if (isOpen && initialPrompt) setInputText(initialPrompt); }, [isOpen, initialPrompt]);
  const [loadingCardId, setLoadingCardId] = useState<string | null>(null);
  const pendingProductionActionRef = useRef(new Set<string>());
  const [confirmAction, setConfirmAction] = useState<{
    cardId: string;
    type: "cancel" | "regenerate" | "approve" | "replace_character" | "set_voice" | "remove_source" | "delete_memory" | "switch_workspace" | "delete_workspace";
    payload?: any;
  } | null>(null);

  // Phase 19F: Dedicated Voice Mode & Read Replies Aloud Settings (Defaults to OFF after initial open greeting)
  const [readRepliesAloud, setReadRepliesAloud] = useState<boolean>(() => {
    if (typeof localStorage === "undefined") return false;
    try {
      return localStorage.getItem("spark_read_replies_aloud") === "true";
    } catch {
      return false;
    }
  });
  const isMuted = !readRepliesAloud;
  // Mute is read at play time through this ref, never captured at send time,
  // so muting during synthesis/playback always wins.
  const mutedRef = useRef(isMuted);
  mutedRef.current = isMuted;
  const voiceQueueRef = useRef<VoiceQueue | null>(null);
  const chatTimingRef = useRef<{ id: string; send: number; firstChunk?: number; firstSentence?: number; ttsRequest?: number; firstAudio?: number } | null>(null);
  const lastWarmRef = useRef(0);
  const audioContextRef = useRef<AudioContext | null>(null);

  const getVoiceQueue = () => {
    if (!voiceQueueRef.current) {
      voiceQueueRef.current = new VoiceQueue({
        isMuted: () => mutedRef.current,
        synthesize: async (sentence, signal) => {
          const { generateSuperSparkVoice } = await import("../services/geminiService");
          return generateSuperSparkVoice(sentence, undefined, { superSparkChat: true, signal });
        },
        onFirstAudio: () => {
          const timing = chatTimingRef.current;
          if (timing && timing.firstAudio === undefined) {
            timing.firstAudio = performance.now();
            const firstAudio = {
              ttftMs: timing.firstChunk !== undefined ? Math.round(timing.firstChunk - timing.send) : undefined,
              firstAudioMs: Math.round(timing.firstAudio - timing.send),
              textVoiceGapMs: timing.firstChunk !== undefined ? Math.round(timing.firstAudio - timing.firstChunk) : undefined,
            };
            console.debug("[SparkTiming]", firstAudio);
            recordChatTiming({ id: timing.id, at: Date.now(), ...firstAudio });
          }
        },
      });
    }
    return voiceQueueRef.current;
  };

  // Warm on the send gesture: unlock audio and wake the runtime function
  // while the model thinks. Nothing paid is prefetched.
  const warmChatTurn = () => {
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (Ctx) {
        if (!audioContextRef.current || audioContextRef.current.state === "closed") audioContextRef.current = new Ctx();
        void audioContextRef.current.resume().catch(() => {});
      }
    } catch {}
    // Connection warm-up only, throttled: a fetch on every send competed
    // with the real model request it was meant to speed up.
    const now = Date.now();
    if (now - lastWarmRef.current > 60_000) {
      lastWarmRef.current = now;
      void runtimeFetch("/api/runtime/chat").catch(() => {});
      // Load the voice module in parallel with the model turn so first
      // audio is not gated on a cold dynamic import. Module load only:
      // no provider call, nothing paid is prefetched.
      if (!mutedRef.current) void import("../services/geminiService").catch(() => {});
    }
  };

  // Instant local replies (inline cards, saved settings) used to be
  // text-only even when unmuted, so voice silently dropped out of sync
  // with the conversation. Speak the opening sentences through the same
  // queue; mute still stops voice only, text is untouched.
  const speakInstantReply = (text: string) => {
    const timing = chatTimingRef.current;
    if (timing && timing.firstChunk === undefined) {
      timing.firstChunk = performance.now();
      timing.firstSentence = timing.firstChunk;
      recordChatTiming({
        id: timing.id, at: Date.now(), route: "instant",
        ttftMs: Math.round(timing.firstChunk - timing.send),
        totalMs: Math.round(timing.firstChunk - timing.send),
      });
    }
    if (mutedRef.current) return;
    // Clause-split a long opening sentence so first audio is not gated on
    // synthesising the whole sentence.
    for (const sentence of instantSpeechChunks(text)) {
      getVoiceQueue().enqueue(sentence);
    }
  };

  const [isVoiceModeOpen, setIsVoiceModeOpen] = useState(false);

  // Single mute path for header, voice footer and settings overlay.
  // Unmuting speaks the next reply only — no re-synthesis of the last one.
  const setReadAloud = (next: boolean) => {
    setReadRepliesAloud(next);
    mutedRef.current = !next;
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.setItem("spark_read_replies_aloud", String(next));
      } catch {}
    }
    if (!next) {
      voiceQueueRef.current?.cancel();
      // Invalidate pending whole-reply fallback synthesis too: pausing
      // only stopped audio that had already started, so muting then
      // unmuting before synthesis landed replayed the silenced reply.
      // Unmuting speaks the next reply only.
      voiceFallbackTokenRef.current = invalidateVoiceFallbackToken(voiceFallbackTokenRef.current);
      stopSpeaking();
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
    } else {
      warmChatTurn();
    }
  };

  const handleToggleReadRepliesAloud = () => setReadAloud(!readRepliesAloud);

  // Phase 19C: Session History UI States (Default Closed)
  const [isSidebarOpen, setIsSidebarOpen] = useState(v16Root);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeMenuSessionId, setActiveMenuSessionId] = useState<string | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<string | null>(null);

  const { isRecording, status, connect, disconnect, transcript: voiceTranscript, currentText, speakText, stopSpeaking } = useXaiRealtime();

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContentRef = useRef<HTMLDivElement>(null);
  const followLatestRef = useRef(true);
  const historyRenderRef = useRef<{session:string;count:number}|null>(null);
  const chatHistoryKey = `${auth.currentUser?.id || auth.session?.user?.id || "local"}:${auth.brand?.id || brand?.id || "local"}:${activeSessionId || "new"}`;
  const sendingRef = useRef(false);
  const [isSending, setIsSending] = useState(false);
  const [replyAnnouncement, setReplyAnnouncement] = useState("");
  const turnScopeRef = useRef(chatHistoryKey);
  turnScopeRef.current = chatHistoryKey;
  useEffect(()=>{setAttachmentNotice("");},[chatHistoryKey]);
  const uploadChatReference=async(file:File)=>{
    if(!v16Root||!setupReady||needsConsent||!setupBrandId||!activeSessionId||sparkState.conversationHistoryStatus!=="ready"||attachmentFlight.current)return;
    if(!file.size||file.size>50*1024*1024){setAttachmentNotice("Choose a file up to 50 MB.");return;}
    const scope=chatHistoryKey;attachmentFlight.current=true;setAttachmentBusy(true);setAttachmentNotice("Saving to your private Library…");
    try {
      const saved=await uploadBrandAssetFile(setupBrandId,file);
      if(!attachmentAlive.current||turnScopeRef.current!==scope)return;
      if(!saved||!saved.id.startsWith("brands/"+setupBrandId+"/uploads/"))throw new Error("Upload receipt unavailable");
      setAttachmentNotice("Saved to Library: "+saved.name+". Its contents have not been sent to the AI.");
      addChatMessage({sender:"user",text:"Added a reference to my private Library: "+saved.name+" ("+saved.size+").",timestamp:new Date()});
      setMuseActions(false);
    }catch{if(attachmentAlive.current&&turnScopeRef.current===scope)setAttachmentNotice("Upload not confirmed. Check your Library before retrying.");}
    finally{attachmentFlight.current=false;if(attachmentAlive.current)setAttachmentBusy(false);}
  };

  useEffect(() => { setReplyAnnouncement(""); }, [chatHistoryKey]);
  const messagesRef = useRef<Message[]>(messages);
  messagesRef.current = messages;
  // A reply that completes while the user is in another conversation is
  // stashed here and delivered when they come back, instead of being
  // dropped. Text only on return: speaking a stale reply behind its own
  // text would be worse than silence.
  const stashedTurnResultsRef = useRef<{scope:string;id:string;text:string;media?:MessageMedia;announcement:string}[]>([]);
  useEffect(() => {
    if (!stashedTurnResultsRef.current.length) return;
    const presentIds = new Set(messagesRef.current.map((m) => m.id).filter(Boolean) as string[]);
    const { deliver, keep } = takeDeliverableStashedTurnResults(stashedTurnResultsRef.current, chatHistoryKey, presentIds);
    stashedTurnResultsRef.current = keep;
    for (const stashed of deliver) {
      addChatMessage({id:stashed.id,sender:"spark",text:stashed.text,timestamp:new Date(),media:stashed.media});
      setReplyAnnouncement(stashed.announcement);
    }
  }, [chatHistoryKey]);
  // Instant commands (settings, memory, research, credits) await real
  // work, so their reply can land after the user has moved to another
  // conversation. Deliver it here only if they are still in the
  // conversation that asked; otherwise stash it for their return,
  // text only, instead of posting (and speaking) it in the wrong one.
  const deliverScopedReply = (scope:string, text:string, spoken?:string) => {
    if (turnScopeRef.current === scope) {
      addChatMessage({sender:"spark",text,timestamp:new Date()});
      setReplyAnnouncement(text);
      speakInstantReply(spoken || text);
      return;
    }
    stashedTurnResultsRef.current = [...stashedTurnResultsRef.current,
      {scope,id:globalThis.crypto.randomUUID(),text,announcement:text}];
  };
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const voiceFallbackTokenRef = useRef(0);
  const activeSparkMsgIdRef = useRef<string | null>(null);

  // Real Event-Driven Swarm Progression listener via eventBus
  useEffect(() => {
    const updateStep = (departmentName: string, status: "idle" | "running" | "completed" | "error", actionText: string) => {
      const msgId = activeSparkMsgIdRef.current;
      if (!msgId) return;

      setState((prev: any) => ({
        ...prev,
        chatMessages: (prev.chatMessages || []).map((m: any) => {
          if (m.id !== msgId || !m.swarmSteps) return m;
          const updatedSteps = m.swarmSteps.map((step: any) => {
            if (step.department === departmentName) {
              return { ...step, status, action: actionText };
            }
            return step;
          });
          return {
            ...m,
            activeDepartment: departmentName,
            swarmSteps: updatedSteps,
          };
        }),
      }));
    };

    const unsubTrend = eventBus.on("TREND_FOUND", (evt) => {
      const title = evt.data?.title || "Inspiration signal analyzed";
      updateStep("Research Department", "completed", `Extracted signal: "${title}"`);
      updateStep("Creative Director", "running", "Synthesizing production brief & hook...");
    });

    const unsubOpp = eventBus.on("OPPORTUNITY_CREATED", (evt) => {
      const title = evt.data?.title || "Production Draft";
      updateStep("Creative Director", "completed", `Brief created: "${title}"`);
      updateStep("Visual Producer", "running", "Structuring visual shot list & pacing...");
    });

    const unsubScript = eventBus.on("SCRIPT_READY", (evt) => {
      const title = evt.data?.title || "Curiosity Hook";
      updateStep("Creative Director", "completed", `Script & hook finalized ("${title}")`);
    });

    const unsubRender = eventBus.on("RENDER_STARTED", () => {
      updateStep("Visual Producer", "running", "Rendering multi-scene storyboard frames...");
    });

    const unsubBoard = eventBus.on("STORYBOARD_READY", () => {
      updateStep("Visual Producer", "completed", "Multi-scene storyboard rendered");
      updateStep("Publishing Department", "running", "Preparing review queue entry...");
    });

    const unsubReview = eventBus.on("REVIEW_REQUIRED", (evt) => {
      const reviewId = evt.data?.reviewId || "";
      updateStep("Publishing Department", "completed", `Queued in Creative Review (${reviewId})`);
    });

    return () => {
      unsubTrend();
      unsubOpp();
      unsubScript();
      unsubRender();
      unsubBoard();
      unsubReview();
    };
  }, [setState]);

  // Lock body scroll when modal is open to prevent page layout shift
  useEffect(() => {
    if (isOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isOpen]);

  const hasDeliveredOpenGreetingRef = useRef(false);

  // Deliver Executive Return Briefing when user opens chat on fresh session
  useEffect(() => {
    if (isOpen && sparkState.conversationHistoryStatus === "ready" && activeSessionId && messages.length === 0 && !hasDeliveredOpenGreetingRef.current) {
      hasDeliveredOpenGreetingRef.current = true;
      const returnBriefing = onboardingEntry && v16Root ? V16_SETUP_QUESTION : onboardingEntry ? "Welcome"+(auth.profile?.display_name ? ", "+auth.profile.display_name : "")+". I’m Spark. What would you like to create? Let’s begin in this conversation. You decide which optional tools to set up." : generateExecutiveReturnBriefing(sparkState, auth.brand?.id || brand?.id);
      addChatMessage({
        sender: "spark",
        text: returnBriefing,
        timestamp: new Date(),
      });

      // Opening chat is silent by default. Voice is an explicit user action.
    }
  }, [isOpen, messages.length, activeSessionId, sparkState.conversationHistoryStatus]);

  // Remember the reader's position. A response/card update should never
  // pull someone away from history, and streamed chunks must not queue smooth scrolls.
  useLayoutEffect(() => {
    const list = messagesContainerRef.current;
    if (!isOpen || !list) {
      historyRenderRef.current = null;
      return;
    }
    const opening = historyRenderRef.current?.session !== chatHistoryKey;
    if (opening) {const saved=initialResume&&initialResume.sessionId===activeSessionId&&!initialResume.atBottom?initialResume:null;followLatestRef.current=!saved;if(saved)list.scrollTop=saved.scrollTop;}
    if (followLatestRef.current) list.scrollTop = list.scrollHeight;
    historyRenderRef.current = {session:chatHistoryKey,count:messages.length};
  }, [isOpen, chatHistoryKey, messages, sparkState.thinkingState]);

  useEffect(() => {
    if (!isOpen || typeof ResizeObserver === "undefined") return;
    const list = messagesContainerRef.current;
    const content = messagesContentRef.current;
    if (!list || !content) return;
    const observer = new ResizeObserver(() => {
      if (followLatestRef.current) list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    observer.observe(content);
    return () => observer.disconnect();
  }, [isOpen, chatHistoryKey]);

  const trackReaderScroll = () => {
    const list = messagesContainerRef.current;
    if (list) {followLatestRef.current = list.scrollHeight - list.clientHeight - list.scrollTop <= 72;if(v16Root)saveResume(resumeScope,{scrollTop:list.scrollTop,atBottom:followLatestRef.current,sessionId:activeSessionId});}
  };

  // Sync realtime transcript to input text box as user speaks
  useEffect(() => {
    if (currentText) {
      setInputText(currentText);
    }
  }, [currentText]);

  // Handle voice note completion
  useEffect(() => {
    if (voiceTranscript.length > 0) {
      const lastMsg = voiceTranscript[voiceTranscript.length - 1];
      if (lastMsg.role === "user" && lastMsg.text.trim()) {
        const textToSend = lastMsg.text.trim();
        setInputText("");
        executeNaturalLanguageCommand(textToSend);
      }
    }
  }, [voiceTranscript]);

  // Cancel recording on close. Closing is a silence intent: pause
  // fallback audio already playing and invalidate synthesis still in
  // flight, so no reply starts speaking after the chat is gone.
  useEffect(() => {
    if (!isOpen) {
      if (isRecording) {
        disconnect();
      }
      voiceQueueRef.current?.cancel();
      voiceFallbackTokenRef.current = invalidateVoiceFallbackToken(voiceFallbackTokenRef.current);
      stopSpeaking();
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
    }
  }, [isOpen]);

  // Unmounting is leaving too: sign-out, a user/workspace key remount or
  // navigating away never flips isOpen, so without this the sentence
  // queue, pending fallback synthesis and playing audio kept speaking
  // from a chat that no longer exists, and each remount leaked the warm
  // AudioContext (browsers cap live contexts, so voice unlock would
  // eventually fail silently). Text and history are untouched.
  useEffect(() => {
    return () => {
      voiceQueueRef.current?.cancel();
      voiceFallbackTokenRef.current = invalidateVoiceFallbackToken(voiceFallbackTokenRef.current);
      stopSpeaking();
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
      if (audioContextRef.current) {
        void audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
    };
  }, [stopSpeaking]);

  const toggleVoiceMode = () => {
    if (!isVoiceModeOpen) {
      setIsVoiceModeOpen(true);
      connect();
    } else {
      if (isRecording) {
        disconnect();
      } else {
        connect();
      }
    }
  };

  const closeVoiceMode = () => {
    setIsVoiceModeOpen(false);
    disconnect();
    // Stop means stop: pending fallback synthesis must not start
    // speaking once the user is back in chat.
    voiceFallbackTokenRef.current = invalidateVoiceFallbackToken(voiceFallbackTokenRef.current);
    stopSpeaking();
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
  };

  // Voice belongs to the conversation it was spoken in: leaving that
  // conversation (switch, new chat, deleting it, switching workspace)
  // silences queued sentences, pending fallback synthesis and playing
  // audio, so a previous reply never speaks over the next conversation.
  const silenceVoiceForScopeChange = () => {
    voiceQueueRef.current?.cancel();
    voiceFallbackTokenRef.current = invalidateVoiceFallbackToken(voiceFallbackTokenRef.current);
    stopSpeaking();
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
  };

  const toggleRecording = () => {
    if (isRecording) {
      disconnect();
    } else {
      connect();
    }
  };

  const handleCloseModal = () => {
    voiceFallbackTokenRef.current = invalidateVoiceFallbackToken(voiceFallbackTokenRef.current);
    stopSpeaking();
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (needsConsent) { setSetupVisible(true);return; }
    onClose();
  };

  // Filter and group sessions by time
  const filteredSessions = sessions.filter((s: ConversationSession) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      s.title?.toLowerCase().includes(q) ||
      s.subtitle?.toLowerCase().includes(q) ||
      s.category?.toLowerCase().includes(q)
    );
  });

  const groupSessions = (sessionList: ConversationSession[]) => {
    const today: ConversationSession[] = [];
    const yesterday: ConversationSession[] = [];
    const thisWeek: ConversationSession[] = [];
    const older: ConversationSession[] = [];

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterdayStart = todayStart - 86400000;
    const weekStart = todayStart - 86400000 * 6;

    sessionList.forEach((s) => {
      const t = new Date(s.updatedAt || s.createdAt).getTime();
      if (t >= todayStart) {
        today.push(s);
      } else if (t >= yesterdayStart) {
        yesterday.push(s);
      } else if (t >= weekStart) {
        thisWeek.push(s);
      } else {
        older.push(s);
      }
    });

    return { today, yesterday, thisWeek, older };
  };

  const grouped = groupSessions(filteredSessions);

function parseCreditSettingsCommand(text: string, current: GenerationCreditSettings): { updated: GenerationCreditSettings; message: string } | null {
  const lower = text.toLowerCase();

  if (lower.includes("thumb") || lower.includes("thumbnail")) {
    let count: number | null = null;
    if (/\b(1|one)\b/.test(lower)) count = 1;
    else if (/\b(2|two)\b/.test(lower)) count = 2;
    else if (/\b(3|three)\b/.test(lower)) count = 3;

    if (count !== null) {
      return {
        updated: { ...current, thumbnailCount: count },
        message: `Set thumbnail variant count to ${count} per production.`,
      };
    }
  }

  if (lower.includes("keyframe") || lower.includes("panel") || lower.includes("storyboard count")) {
    const match = lower.match(/\b(1|2|3|4|5|6|one|two|three|four|five|six)\b/);
    if (match) {
      const numMap: Record<string, number> = { "1": 1, "one": 1, "2": 2, "two": 2, "3": 3, "three": 3, "4": 4, "four": 4, "5": 5, "five": 5, "6": 6, "six": 6 };
      const count = numMap[match[1]];
      if (count) {
        return {
          updated: { ...current, keyframeCount: count, maxVideoClips: count },
          message: `Set keyframe panel count to ${count} per production.`,
        };
      }
    }
  }

  if (lower.includes("short")) {
    let sec: number | null = null;
    if (lower.includes("5")) sec = 5;
    else if (lower.includes("8")) sec = 8;
    else if (lower.includes("10")) sec = 10;
    else if (lower.includes("15")) sec = 15;

    if (sec) {
      return {
        updated: { ...current, shortsDurationSec: sec },
        message: `Set Shorts video duration to ${sec}s.`,
      };
    }
  }

  if (lower.includes("cinematic")) {
    let sec: number | null = null;
    if (lower.includes("8")) sec = 8;
    else if (lower.includes("12")) sec = 12;
    else if (lower.includes("15")) sec = 15;
    else if (lower.includes("20")) sec = 20;

    if (sec) {
      return {
        updated: { ...current, cinematicDurationSec: sec },
        message: `Set Cinematic video duration to ${sec}s.`,
      };
    }
  }

  return null;
}

  // Deep Live AI Department Swarm Pipeline Execution Streamer

  // Inline settings control: Super Spark sets/edits every app setting from
  // chat through the same context actions the settings screens use. The
  // setting tab shows inline; once done it collapses to a one-line receipt.
  const settingsSnapshotValues = (): Record<string,string> => {
    const fmt:any = formatSettings || {}; const cred:any = creditSettings || DEFAULT_CREDIT_SETTINGS;
    const routing:any = sparkState.aiSettings?.routing || {};
    const label=(key:string,value:any)=>settingDef(key)?.options?.find(o=>o.value===String(value))?.label || (value==null||value===""?"Not set":String(value));
    const values:Record<string,string> = {
      "brand.name": brand?.name||"Not set", "brand.niche": brand?.niche||"Not set",
      "brand.archetype": brand?.archetype||"Not set", "brand.purpose": brand?.purpose||"Not set",
      "brand.audience": brand?.audience?.primary||"Not set",
      "character.name": character?.name||"Not set", "character.role": character?.role||"Not set",
      "character.style": character?.style||"Not set", "character.voiceName": character?.voice?.name||"Not set",
      "character.voiceLanguage": character?.voice?.language||"Not set", "character.voiceTone": character?.voice?.tone||"Not set",
      "automationMode": label("automationMode", sparkState.automationMode||"manual"),
      "productionMode": label("productionMode", sparkState.productionMode||"Hybrid"),
      "productionGeneration": sparkState.productionGenerationEnabled?"On":"Off",
      "format.contentFormat": label("format.contentFormat", fmt.contentFormat||"host"),
      "format.visualGenre": label("format.visualGenre", fmt.visualGenre||"auto"),
      "format.aspectMode": label("format.aspectMode", fmt.aspectMode||"portrait"),
      "format.targetDurationSec": label("format.targetDurationSec", fmt.targetDurationSec||60),
      "format.cinematicCraft": fmt.cinematicCraft===false?"Off":"On",
      "format.singleLocation": fmt.singleLocation?"On":"Off",
      "format.preferredVideoProvider": label("format.preferredVideoProvider", fmt.preferredVideoProvider||"auto"),
      "credit.thumbnailCount": String(cred.thumbnailCount??3), "credit.keyframeCount": String(cred.keyframeCount??3),
      "credit.maxVideoClips": String(cred.maxVideoClips??cred.keyframeCount??3),
      "credit.shortsDurationSec": label("credit.shortsDurationSec", cred.shortsDurationSec??8),
      "credit.cinematicDurationSec": label("credit.cinematicDurationSec", cred.cinematicDurationSec??12),
      "theme": label("theme", getStoredTheme()),
    };
    for (const cat of Object.keys(routing)) values["ai.routing."+cat]=label("ai.routing."+cat, routing[cat]);
    return values;
  };
  // Done/result receipt keeps the card encoded (collapsed + receipt) so
  // Show reopens the same focused card, like credits/plans; values are
  // refreshed so a reopened card never shows a stale pre-change value.
  const collapseSettingsCardMessage = (id:string, payload:any, receipt:string) => {
    updateChatMessage(id, encodeSettingsCard(collapseSettingsCardPayload(
      {...payload, values:settingsSnapshotValues(), creditBalance:auth.profile?.credit_balance ?? null}, receipt)), false);
    setReplyAnnouncement(receipt);
  };
  const expandSettingsCardMessage = (id:string, payload:any) => {
    updateChatMessage(id, encodeSettingsCard(expandSettingsCardPayload(
      {...payload, values:settingsSnapshotValues(), creditBalance:auth.profile?.credit_balance ?? null})), false);
    setReplyAnnouncement("Settings are open in chat. Tap a value to change it, or say set anything to a new value.");
  };
  // One request, one focused card: opening a new card collapses every
  // prior expanded connect/publishing/settings card and any unconfirmed
  // generation gate to its receipt where it sits, and prior expanded
  // V16 snapshot cards to their persisted collapsed marker. Running/
  // done/failed generation cards stay (paid result/retry inside).
  const supersedeFocusedCards = () => {
    for (const card of supersededFocusedCards(messagesRef.current, t=>Boolean(v16SnapshotKind(t))))
      updateChatMessage(card.id, card.receipt, false);
  };
  const settingsReply = (scope:string, text:string, spoken?:string) => {
    // Away: the settings card lives in the asking conversation; stash text.
    if (turnScopeRef.current !== scope) { deliverScopedReply(scope, text); return; }
    // Close any expanded card where it sits, then append the reply at the
    // bottom where the user just asked. Writing the Done receipt into an
    // old card up the history made typed sets look unanswered and let the
    // next receipt overwrite the last (signed-in QC 2026-12-27).
    const openId=expandedSettingsCardId(messages);
    if (openId) {
      const card=messages.find(m=>m.id===openId);
      if (card) collapseSettingsCardMessage(openId, decodeSettingsCard(card.text), SETTINGS_CARD_CLOSED_RECEIPT);
    }
    addChatMessage({id:globalThis.crypto.randomUUID(),sender:"spark",text,timestamp:new Date()});
    setReplyAnnouncement(text); speakInstantReply(spoken||text);
  };
  const showSettingsCard = (section?:string, focusKey?:string, pendingLabel?:string) => {
    const text=encodeSettingsCard({section,focusKey,pendingLabel,values:settingsSnapshotValues(),
      accounts:(accounts||[]).map((a:any)=>({platform:String(a.platform||""),username:a.username,connected:!!a.connected})),
      creditBalance: auth.profile?.credit_balance ?? null});
    // Never update a card in place up the history: in a long session the
    // command then looks unanswered from the composer. Collapse every
    // superseded settings card to a receipt and append the new focused
    // card at the bottom, where the user just asked.
    supersedeFocusedCards();
    addChatMessage({id:globalThis.crypto.randomUUID(),sender:"spark",text,timestamp:new Date()});
    setReplyAnnouncement(pendingLabel||"Settings are open in chat. Tap a value to change it, or say set anything to a new value.");
  };
  const applySettingsSet = async (action:Extract<SettingsAction,{type:"set"}>): Promise<boolean> =>
    // Await the verified persist result for every group (hourly 1260f8e made
    // brand/character/automation/production/routing setters return it);
    // theme returns its own verified boolean (hourly ad3eab7); the production
    // gate verifies by read-back of the local write.
    applySettingsSetVerified(action, {
      updateBrand, updateCharacter, updateAutomationMode,
      updateProductionMode: sparkState.updateProductionMode,
      toggleProductionGeneration: sparkState.toggleProductionGeneration
        ? (on:boolean) => { sparkState.toggleProductionGeneration?.(on); return ProductionGenerationGuard.isEnabled(brand?.id) === on; }
        : undefined,
      updateFormatSettings, updateCreditSettings,
      updateAISettings: sparkState.updateAISettings,
      applyTheme: (value:string) => applyTheme(value as any) === true,
    }, { brandAudience: brand?.audience, characterVoice: character?.voice, aiSettings: sparkState.aiSettings });
  const handleSettingsCommand = async (commandText:string, scope:string, fullScope:string): Promise<boolean> => {
    const action=parseSettingsCommand(commandText);
    if (!action) return false;
    if (action.type==="confirm"||action.type==="cancel") {
      const pending=readPendingSettingsAction(scope);
      if (!pending) return false; // ordinary yes/no falls through to chat
      clearPendingSettingsAction(scope);
      if (action.type==="cancel") { settingsReply(fullScope,"Cancelled — nothing was changed."); return true; }
      if (pending.type==="destructive") {
        const ok=await sparkState.wipeWorkspaceLearning?.().catch(()=>false);
        settingsReply(fullScope,ok?"Workspace learning wiped. Your brand, productions and credits are untouched.":"Learning could not be wiped. Nothing was changed — please retry.");
        return true;
      }
      if (pending.type==="set") {
        const ok=await applySettingsSet(pending).catch(()=>false);
        settingsReply(fullScope,ok?`Done — ${pending.label} is now ${pending.display}.`:`${pending.label} could not be saved. Nothing was changed — please retry.`);
        return true;
      }
      return true;
    }
    if (action.type==="show") { showSettingsCard(action.section, action.focusKey); return true; }
    if (action.type==="query") {
      // Answer from the same routing/settings authority the card shows.
      // "Which provider is now doing the chats?" used to reach the model,
      // which claimed it had no visibility into provider routing.
      const current=settingsSnapshotValues()[action.key]||"Not set";
      let text=`${action.label} is set to ${current}.`;
      if (action.key.startsWith("ai.routing.")) {
        const lastId=AIProviderOrchestrator.getLastUsedProviderId();
        const lastLabel=settingDef(action.key)?.options?.find(o=>o.value===lastId)?.label||lastId;
        text+=current==="Auto"
          ? ` Auto lets Spark pick the provider per reply; the most recent provider recorded is ${lastLabel}.`
          : ` New requests in this category go to ${current} first.`;
        text+=` Say "change the provider to GPT for chat" to switch, or "open the provider settings" to see every provider.`;
      }
      settingsReply(fullScope,text);
      return true;
    }
    if (action.type==="set") {
      if (action.needsConfirm) {
        savePendingSettingsAction(scope, action);
        showSettingsCard(settingDef(action.key)?.section, action.key,
          `Set ${action.label} to ${action.display}? ${action.reason||""} Confirm and I will apply it.`);
        return true;
      }
      const ok=await applySettingsSet(action).catch(()=>false);
      settingsReply(fullScope,ok?`Done — ${action.label} is now ${action.display}.`:`${action.label} could not be saved. Nothing was changed — please retry.`);
      return true;
    }
    if (action.type==="destructive") {
      savePendingSettingsAction(scope, action);
      showSettingsCard("Brand", undefined, "Wipe workspace learning? This erases what Spark has learned for this brand. Confirm to proceed.");
      return true;
    }
    if (action.type==="remember") {
      const saved=await addMemoryItem?.(action.text,"learned").catch(()=>null);
      settingsReply(fullScope,saved?`Remembered: ${action.text}`:"That could not be saved to memory. Please retry.");
      return true;
    }
    if (action.type==="open") {
      openMuseSettings(action.page as any);
      settingsReply(fullScope,action.note);
      return true;
    }
    if (action.type==="research") {
      try {
        const res=await runtimeFetch("/api/runtime/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({query:action.query})});
        const data=await res.json().catch(()=>null);
        if (!res.ok||!data?.answer) throw new Error(data?.error||"Research is unavailable right now.");
        const sources=(data.sources||[]).map((s:any,i:number)=>`${i+1}. ${s.title} — ${s.url}`).join("\n");
        const text=`Research: ${action.query}\n${data.answer}${sources?`\n\nSources:\n${sources}`:"\n\nNo citable sources were returned, so treat this as unverified."}`;
        deliverScopedReply(fullScope, text, String(data.answer).split(/(?<=[.!?])\s/)[0]||"Research complete.");
      } catch (err:any) {
        const text=err?.message||"Internet research failed. Nothing was invented — please retry.";
        deliverScopedReply(fullScope, text);
      }
      return true;
    }
    return false;
  };

  // Inline memory control + export: explicit commands answered from real
  // workspace state / on-device file build. No provider call, no credits.
  // Forget is destructive, so it confirms first; ambiguous matches list
  // candidates instead of guessing.
  const handleMemoryExportCommand = async (commandText:string, scope:string, currentUserText:string, fullScope:string): Promise<boolean> => {
    const reply=(text:string,spoken?:string)=>deliverScopedReply(fullScope,text,spoken||text.split("\n")[0]);
    const exp=parseExportCommand(commandText);
    if (exp) {
      const built=exp.target==="memory"
        ? buildMemoryExport(memoryItems||[],exp.format)
        : buildChatExport([...messages,{sender:"user",text:currentUserText,timestamp:new Date()}]
            .map(m=>({...m,text:decodeSettingsCard(m.text)?"[Spark settings card]":m.text})),exp.format);
      if (!built.count) { reply(exp.target==="memory"?"Memory is empty, so there is nothing to export yet.":"This conversation is empty, so there is nothing to export yet."); return true; }
      try {
        const url=URL.createObjectURL(new Blob([built.content],{type:built.mime}));
        const a=document.createElement("a"); a.href=url; a.download=built.filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(()=>URL.revokeObjectURL(url),4000);
        reply(`Exported ${built.count} ${exp.target==="memory"?"memory item":"message"}${built.count===1?"":"s"} as ${built.filename} (${Math.max(1,Math.round(built.content.length/102.4)/10)} KB). The download started on this device; nothing was uploaded.`,
          `Exported ${built.filename}.`);
      } catch { reply("Export could not start on this device. Nothing was uploaded — please retry."); }
      return true;
    }
    const cmd=parseMemoryCommand(commandText);
    if (!cmd) return false;
    const workspaceReady=sparkState.workspaceLoad?.status==="ready"&&sparkState.workspaceLoad?.brandId===(auth.brand?.id||brand?.id);
    if (cmd.type==="confirm"||cmd.type==="cancel") {
      const pending=readPendingForget(scope);
      if (!pending) return false; // ordinary yes/cancel falls through
      clearPendingForget(scope);
      if (cmd.type==="cancel") { reply("Kept — nothing was forgotten."); return true; }
      if (!workspaceReady||!(memoryItems||[]).some((m:any)=>m.id===pending.id)) {
        reply("That memory item is not verified in the active workspace, so nothing was forgotten."); return true;
      }
      removeMemoryItem?.(pending.id);
      reply(`Forgotten: ${pending.text}`,"Forgotten.");
      return true;
    }
    if (cmd.type==="list") { reply(formatMemoryList(memoryItems||[]),`${(memoryItems||[]).length} memory items for this brand.`); return true; }
    if (cmd.type==="search") {
      const found=matchMemory(memoryItems||[],cmd.query);
      reply(formatMemoryList(found,cmd.query),found.length?`${found.length} matching memory items.`:"Nothing in memory matches that.");
      return true;
    }
    const matches=matchMemory(memoryItems||[],cmd.query);
    if (!matches.length) { reply(`Nothing in memory matches “${cmd.query}”, so nothing was changed. Say “what do you remember” to see the list.`); return true; }
    if (matches.length>1) {
      reply(`More than one memory item matches “${cmd.query}”:\n${matches.map(m=>`${(memoryItems||[]).indexOf(m)+1}. ${m.text}`).join("\n")}\nSay “forget <number>” so I remove the right one.`);
      return true;
    }
    const item=matches[0];
    if (cmd.type==="forget") {
      savePendingForget(scope,item);
      reply(`Forget this?\n${item.text}\nSay confirm to forget it, or cancel to keep it.`,"Say confirm to forget it, or cancel to keep it.");
      return true;
    }
    // pin / unpin
    if (!workspaceReady) { reply("Memory is not verified in the active workspace yet, so nothing was changed."); return true; }
    const ok=await pinMemoryItem?.(item.id,cmd.pinned,true).catch(()=>false);
    reply(ok?`${cmd.pinned?"Pinned":"Unpinned"}: ${item.text}`:"That pin change could not be verified as saved. Please retry.");
    return true;
  };

  const executeNaturalLanguageCommand = async (commandText: string) => {
    if (sendingRef.current || !commandText.trim() || sparkState.conversationHistoryStatus === "loading" || (!activeSessionId && sparkState.conversationHistoryStatus==="unavailable")) return;
    sendingRef.current = true;
    setIsSending(true);
    voiceQueueRef.current?.cancel();
    // A new send also silences whole-reply fallback audio from the
    // previous reply, queued or already playing, so it never speaks
    // over this turn. Text is untouched.
    voiceFallbackTokenRef.current = nextVoiceFallbackToken(voiceFallbackTokenRef.current);
    stopSpeaking();
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    chatTimingRef.current = { id: globalThis.crypto.randomUUID(), send: performance.now() };
    warmChatTurn();
    followLatestRef.current = true;
    setReplyAnnouncement("");
    const requestScope = chatHistoryKey;
    museTurnScope.current=requestScope;
    const finishTurn = () => { museTurnScope.current=null; sendingRef.current = false; setIsSending(false); };
    const userMessage: Message = {
      sender: "user",
      text: commandText,
      timestamp: new Date(),
    };

    addChatMessage(userMessage);
    setInputText("");

    try { if (await handleSetupMessage(commandText)) { finishTurn(); return; } }
    catch { deliverScopedReply(requestScope,"Setup could not be saved. You can retry or continue later.");finishTurn();return; }
    // Chat-speed ask: answered instantly from this device's recorded timing
    // ring. No provider call, no credit spend; spoken summary rides the same
    // voice queue, so mute still stops voice only. Read before this turn is
    // recorded, so the report never counts itself.
    if (isChatSpeedIntent(commandText)) {
      const timings = readChatTimings();
      const text = formatChatSpeedReport(timings);
      addChatMessage({sender:"spark",text,timestamp:new Date()});
      setReplyAnnouncement(text);
      speakInstantReply(spokenChatSpeedSummary(timings));
      finishTurn();
      return;
    }
    // Paste-a-source: a bare link is queued honestly (never claimed read),
    // a pasted transcript is indexed and searchable immediately, and
    // search/list/forget answer from saved sources. Instant, no provider
    // call, no credit spend; production requests with links fall through.
    const sourceReply = handleSourceChatMessage(commandText, requestScope.split(":").slice(0, 2).join(":"));
    if (sourceReply) {
      addChatMessage({sender:"spark",text:sourceReply.text,timestamp:new Date()});
      setReplyAnnouncement(sourceReply.text);
      speakInstantReply(sourceReply.spoken);
      finishTurn();
      return;
    }
    // Inline task plan: explicit plan commands only, answered instantly
    // from this device's saved plan. No provider call, no credit spend;
    // paid steps pause for approval and starting a step never claims the
    // work ran. Spoken summary rides the same voice queue, so mute still
    // stops voice only. Production requests fall through.
    const planReply = handlePlanChatMessage(commandText, requestScope.split(":").slice(0, 2).join(":"));
    if (planReply) {
      addChatMessage({sender:"spark",text:planReply.text,timestamp:new Date()});
      setReplyAnnouncement(planReply.text);
      speakInstantReply(planReply.spoken);
      finishTurn();
      return;
    }

    // Memory control + export: explicit commands from real state / on-device
    // file. Forget confirms first; no provider call, no credit spend.
    if (await handleMemoryExportCommand(commandText, requestScope.split(":").slice(0,2).join(":"), commandText, requestScope).catch(()=>false)) {
      finishTurn();
      return;
    }

    // Connect runs before settings: the settings router used to claim
    // "Connect my YouTube" and open Settings > Channels instead of the
    // inline card (signed-in QC 2026-12-26).
    // Inline connect gate: "Connect my YouTube" used to fall through to
    // the LLM, which could only talk about connecting. Open the connect
    // card with the real stored accounts; Connect opens the platform's
    // own secure OAuth authorisation in a new tab (same authority as the
    // settings screens) and the card verifies the stored account before
    // claiming connected. Disconnect confirms, runs the real disconnect
    // and verifies removal. Nothing is faked.
    const connectAsk = connectRequest(commandText);
    if (connectAsk) {
      try {
        const { getStoredAccountTokens, normalizePlatformKey } = await import("../services/socialIntegrationService");
        const accounts = Object.values(getStoredAccountTokens(sparkState.brand?.id, auth.currentUser?.id || auth.session?.user?.id))
          .map((t: any) => ({ platform: normalizePlatformKey(String(t.platform || "")), handle: t.handle || "", displayName: t.displayName || "", status: String(t.status || "") }));
        supersedeFocusedCards();
        addChatMessage({ sender: "spark", timestamp: new Date(), text: encodeConnectCard({
          kind: "connect", action: connectAsk.action, platform: connectAsk.platform,
          ask: commandText, accounts,
        }) });
        setReplyAnnouncement(connectAsk.action === "disconnect"
          ? "Disconnect card open in chat."
          : "Connect account card open in chat.");
      } catch (err) {
        const text = `I can't check connected accounts right now: ${err instanceof Error ? err.message : "unknown error."} Nothing was connected or disconnected.`;
        addChatMessage({ sender: "spark", text, timestamp: new Date() });
        setReplyAnnouncement(text);
      }
      finishTurn();
      return;
    }
    // Inline settings control + internet research: explicit commands only.
    // Settings apply through the real context actions; gated changes ask
    // first; the inline card collapses to a receipt when done.
    if (await handleSettingsCommand(commandText, requestScope.split(":").slice(0,2).join(":"), requestScope).catch(()=>false)) {
      finishTurn();
      return;
    }
    // Production-off gate: an explicit media generation request while
    // Production generation is off used to dead-end in a chat reply with
    // no control. Offer the real setting inline instead, through the same
    // confirmation the settings card uses (turning generation on can spend
    // credits, so it always confirms first). Nothing is generated or
    // charged here; after confirming, the user asks again and the normal
    // production pipeline with its own cost controls takes over.
    const mediaKind = mediaGenerationRequestKind(commandText);
    if (mediaKind && sparkState.productionGenerationEnabled === false) {
      savePendingSettingsAction(requestScope.split(":").slice(0,2).join(":"), {
        type: "set", key: "productionGeneration", value: "on",
        label: "Production generation", display: "On", needsConfirm: true,
        reason: "Turning generation on lets productions spend credits when they run.",
      });
      showSettingsCard("Automation", "productionGeneration",
        `Production generation is off, so I can't generate that ${mediaKind} yet. Nothing was generated or charged. Confirm to turn Production generation on, then ask again.`);
      finishTurn();
      return;
    }
    // Inline generation cost gate: an explicit image, video or voice request with
    // generation on used to fall through to the LLM with no exact price,
    // confirmation, progress or receipt. Quote the same metered pipeline
    // that will run (router + CostEngine + CreditService, nothing
    // reserved) and open the gate card; Confirm runs it, Cancel spends
    // nothing. Video is still-first in Spark, so its quote is the
    // first-frame still plus the motion step, shown as one total with the
    // breakdown. Voice is priced per character, so it needs the exact
    // script from the request; without one, ask for the words instead of
    // inventing them.
    if ((mediaKind === "image" || mediaKind === "video" || mediaKind === "voice") && sparkState.productionGenerationEnabled !== false) {
      try {
        const { quoteMeteredStoryboardImage } = await import("../services/production/studioImageSubmit");
        const balance = auth.profile?.id === setupOwner ? (auth.profile?.credit_balance ?? null) : null;
        if (mediaKind === "voice") {
          const script = voiceScriptFromRequest(commandText);
          if (!script) {
            const text = "I can generate that voiceover — voice is priced by the exact words, so tell me the script, for example: Generate a voiceover saying \"Welcome to my brand\". Nothing was generated or charged.";
            addChatMessage({ sender: "spark", text, timestamp: new Date() });
            setReplyAnnouncement(text);
            finishTurn();
            return;
          }
          const { quoteMeteredVoice } = await import("../services/production/studioVoiceSubmit");
          const quote = quoteMeteredVoice({ text: script, tag: "chat_voice" });
          supersedeFocusedCards();
          addChatMessage({ sender: "spark", timestamp: new Date(), text: encodeGenerationCard({
            kind: "voice", prompt: script, credits: quote.credits,
            providerId: quote.providerId, modelId: quote.modelId, balance,
            characterCount: quote.characterCount,
          }) });
          setReplyAnnouncement(`Generate voiceover for ${quote.credits} credits? Confirm or cancel.`);
        } else if (mediaKind === "image") {
          const prompt = imagePromptFromRequest(commandText);
          const quote = quoteMeteredStoryboardImage({ prompt, tag: "chat_image" });
          supersedeFocusedCards();
          addChatMessage({ sender: "spark", timestamp: new Date(), text: encodeGenerationCard({
            kind: "image", prompt, credits: quote.credits,
            providerId: quote.providerId, modelId: quote.modelId, balance,
          }) });
          setReplyAnnouncement(`Generate image for ${quote.credits} credits? Confirm or cancel.`);
        } else {
          const prompt = videoPromptFromRequest(commandText);
          const still = quoteMeteredStoryboardImage({ prompt, tag: "chat_video_still", aspectRatio: "9:16" });
          const { quoteMeteredVideo } = await import("../services/production/studioVideoSubmit");
          const video = quoteMeteredVideo({ prompt, tag: "chat_video" });
          const credits = still.credits + video.credits;
          supersedeFocusedCards();
          addChatMessage({ sender: "spark", timestamp: new Date(), text: encodeGenerationCard({
            kind: "video", prompt, credits,
            providerId: video.providerId, modelId: video.modelId, balance,
            stillCredits: still.credits, stillProviderId: still.providerId,
            stillModelId: still.modelId, videoCredits: video.credits,
            durationSec: video.durationSec,
          }) });
          setReplyAnnouncement(`Generate video for ${credits} credits? Confirm or cancel.`);
        }
      } catch (err) {
        const text = `I can't price that ${mediaKind} right now: ${err instanceof Error ? err.message : `no compatible ${mediaKind} provider.`} Nothing was generated or charged.`;
        addChatMessage({ sender: "spark", text, timestamp: new Date() });
        setReplyAnnouncement(text);
      }
      finishTurn();
      return;
    }
    // Inline publishing gate: an explicit publish/schedule request used to
    // fall through to the LLM, which replied "Want me to proceed?" with no
    // account choice, no confirmation and no real upload behind it. Open
    // the publishing card with the real connected accounts and latest
    // production; Confirm runs the real publisher, Cancel uploads nothing,
    // and no connected account is stated plainly instead of faked.
    const publishAsk = publishingRequest(commandText);
    if (publishAsk) {
      try {
        const { getStoredAccountTokens } = await import("../services/socialIntegrationService");
        const accounts = Object.values(getStoredAccountTokens(sparkState.brand?.id, auth.currentUser?.id || auth.session?.user?.id))
          .map((t: any) => ({ platform: t.platform, handle: t.handle || "", displayName: t.displayName || "" }));
        const latest = productions.length ? productions[productions.length - 1] : null;
        supersedeFocusedCards();
        addChatMessage({ sender: "spark", timestamp: new Date(), text: encodePublishingCard({
          kind: "publish", platform: publishAsk.platform, ask: commandText, accounts,
          latestProduction: latest ? { title: latest.title || "Untitled production", status: latest.status || "" } : null,
        }) });
        setReplyAnnouncement("Publish? Confirm or cancel in the card.");
      } catch (err) {
        const text = `I can't check connected accounts right now: ${err instanceof Error ? err.message : "unknown error."} Nothing was published or uploaded.`;
        addChatMessage({ sender: "spark", text, timestamp: new Date() });
        setReplyAnnouncement(text);
      }
      finishTurn();
      return;
    }
    // Read-only V16 cards use this verified workspace's existing data. No provider call,
    // generation, publication, subscription or payment is implied by an insight request.
    const v16Insight = v16Root ? v16ReadOnlyIntent(commandText) : undefined;
    if(v16Insight){
      const ready=setupReady&&sparkState.brand?.id===setupBrandId;
      // Scheduled cards are wired to the real scheduled_tasks backend
      // (item 5): create parses task+time and saves only what the
      // database confirms, list/pause read the account's own rows.
      // The firing worker is not connected yet; the card says so.
      let scheduledTasks:any[]|undefined; let scheduledCreated:any=null; let scheduledError="";
      if(ready&&(v16Insight==="scheduled_create"||v16Insight==="scheduled_list"||v16Insight==="scheduled_pause")){
        try{
          const sched=await import("../services/scheduledTasks");
          if(v16Insight==="scheduled_create"){
            const parsed=parseScheduledCreate(commandText);
            if("error" in parsed)scheduledError=parsed.error;
            else{
              const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";
              const result=await sched.createScheduledTask({...parsed,timezone,brandId:sparkState.brand?.id||null});
              scheduledCreated=result.task; scheduledError=result.error||"";
            }
          }
          scheduledTasks=await sched.listScheduledTasks();
        }catch{scheduledError="Scheduling could not be reached right now. Nothing was scheduled or changed.";}
      }
      const firstClip=ready?productions.map((p:any)=>resolveCard({type:"production_status",id:p.id,productionId:p.id,title:p.title,status:p.status})).find((v:any)=>v?.videoUrl)?.production?.title:undefined;
      const text=makeV16CardText(v16Insight,{ready,trends:ready?sparkState.viralSparks:[],insights:ready?sparkState.analyticsInsights:[],balance:ready&&auth.profile?.id===setupOwner?auth.profile?.credit_balance:null,firstClip,selection:checkoutSelection(commandText),productions:ready?productions.filter((p:any)=>!p.brandId||p.brandId===sparkState.brand?.id).map((p:any)=>({title:p.title,status:p.status})):[],pendingReviews:ready?reviewItems.filter((r:any)=>r.status==="Pending Review").map((r:any)=>({title:r.title||productions.find((p:any)=>p.id===r.productionId)?.title||"Untitled production"})):[],scheduledTasks,scheduledCreated,scheduledError});
      supersedeFocusedCards();
      addChatMessage({sender:"spark",text,timestamp:new Date()});setReplyAnnouncement(text);speakInstantReply(text);finishTurn();return;
    }
    const sparkMessageId = globalThis.crypto.randomUUID();
    activeSparkMsgIdRef.current = sparkMessageId;
    const lower = commandText.toLowerCase().trim();
    // Only explicit settings commands may update saved credit controls. All
    // other requests (including a raw yes) are interpreted by the scoped chat router.
    const currentCreditSettings = sparkState.creditSettings || DEFAULT_CREDIT_SETTINGS;
    const creditMatch = /^(?:set|change|update)\s+(?:thumbnail(?:\s+variant)?\s+count|keyframe(?:\s+panel)?\s+count|storyboard\s+count|shorts\s+(?:video\s+)?duration|cinematic\s+(?:video\s+)?duration)\b/i.test(lower)
      ? parseCreditSettingsCommand(commandText,currentCreditSettings) : null;
    if (creditMatch && sparkState.updateCreditSettings) {
      try {
        const saved = await sparkState.updateCreditSettings(creditMatch.updated);
        const notice = saved === true ? creditMatch.message+" Saved for this brand." : "Credit setting could not be verified as saved. Please retry.";
        deliverScopedReply(requestScope, notice);
      } catch {
        deliverScopedReply(requestScope, "Credit setting could not be saved.");
      } finally { finishTurn(); }
      return;
    }
    // A generic yes never enables production here. Avoid made-up departments
    // or stages: status comes from real typed action results/live checkpoints.
    addChatMessage({id:sparkMessageId,sender:"spark",text:"Thinking…",timestamp:new Date(),isStreaming:true});

    // Sentence voice: complete sentences are synthesised and played while
    // the rest of the reply is still streaming, instead of waiting for the
    // full text + full-reply TTS. Mute is checked live via mutedRef.
    const sentenceExtractor = new SentenceExtractor();
    // Coalesce streaming renders only: first chunk paints at once, token
    // bursts collapse to one trailing render per 50ms so re-rendering the
    // conversation cannot starve audio decode/playback. Timing capture and
    // sentence extraction below stay immediate on the raw chunk.
    const renderCoalescer = createStreamRenderCoalescer({
      render: (text) => {
        if (turnScopeRef.current === requestScope) updateChatMessage(sparkMessageId, text, true);
      },
    });
    // Last accumulated chunk, so a stream that dies mid-reply can keep
    // the partial text already shown instead of erasing it.
    let lastStreamedText = "";
    const turnPresence = createTurnPresenceTracker();
    // Send to SparkContext & LLM Engine
    sendMessage(commandText, (chunk: string) => {
      const presence = turnPresence.observe(turnScopeRef.current === requestScope);
      if (chunk && chunk !== "Thinking…") lastStreamedText = chunk;
      const awayTiming = chatTimingRef.current;
      if (awayTiming && awayTiming.firstChunk === undefined && chunk && chunk !== "Thinking…") {
        awayTiming.firstChunk = performance.now();
      }
      if (!presence.inScope) {
        // Away: consume sentences like muted so returning never replays
        // the reply from the top, but render and speak nothing here.
        if (chunk) extractSentencesForVoice(sentenceExtractor, chunk, true);
        return;
      }
      if (presence.returned && !messagesRef.current.some((m) => m.id === sparkMessageId)) {
        // Streaming messages are not in cached history, so the bubble
        // this turn was updating is gone; restore it or every later
        // update (including the final reply) maps over nothing.
        addChatMessage({id:sparkMessageId,sender:"spark",text:chunk || "Thinking…",timestamp:new Date(),isStreaming:true});
      }
      renderCoalescer.push(chunk);
      const timing = chatTimingRef.current;
      if (timing && timing.firstChunk === undefined && chunk && chunk !== "Thinking…") {
        timing.firstChunk = performance.now();
      }
      if (chunk) {
        // Extraction advances even while muted (muted sentences are
        // dropped inside), so unmuting mid-reply speaks only what
        // completes next instead of restarting voice from sentence one,
        // far behind the text already shown.
        for (const sentence of extractSentencesForVoice(sentenceExtractor, chunk, mutedRef.current)) {
          if (timing && timing.firstSentence === undefined) {
            timing.firstSentence = performance.now();
            timing.ttsRequest = timing.firstSentence;
          }
          getVoiceQueue().enqueue(sentence);
        }
      }
    }).then(async (res: any) => {
      renderCoalescer.cancel();
      const harvested = harvestResultPreviews(res).filter(p=>!(typeof res?.text==="string"&&res.text.includes(p.url)));
      const finalText = ((typeof res === "string" ? res : res?.text || "").trim() || "No response was received. Please try again.")
        + (harvested.length ? "\n\n" + previewsToText(harvested) : "");
      const media = typeof res === "object" ? res?.media : null;
      const providerId = typeof res === "object" ? res?.providerId : AIProviderOrchestrator.getLastUsedProviderId();
      if (shouldStashTurnResult(turnScopeRef.current === requestScope)) {
        // Completed while the user is elsewhere: keep the reply for
        // their return instead of dropping it, and speak nothing.
        stashedTurnResultsRef.current = [...stashedTurnResultsRef.current,{scope:requestScope,id:sparkMessageId,text:finalText,media:media || undefined,announcement:finalText}];
        const awayTiming = chatTimingRef.current;
        if (awayTiming) {
          recordChatTiming({
            id: awayTiming.id, at: Date.now(),
            ttftMs: awayTiming.firstChunk !== undefined ? Math.round(awayTiming.firstChunk - awayTiming.send) : undefined,
            totalMs: Math.round(performance.now() - awayTiming.send),
            provider: providerId || undefined,
          });
        }
        return;
      }
      if (turnPresence.wasAway && !messagesRef.current.some((m) => m.id === sparkMessageId)) {
        addChatMessage({id:sparkMessageId,sender:"spark",text:finalText,timestamp:new Date(),media:media || undefined});
      }
      let audioUrl = typeof res === "object" ? res?.audioUrl : null;

      // Final text is complete; optional voice must not delay the visible reply.
      updateChatMessage(sparkMessageId, finalText, false, media || undefined);
      setReplyAnnouncement(finalText);
      const timing = chatTimingRef.current;
      if (timing) {
        const measured = {
          ttftMs: timing.firstChunk !== undefined ? Math.round(timing.firstChunk - timing.send) : undefined,
          firstSentenceMs: timing.firstSentence !== undefined ? Math.round(timing.firstSentence - timing.send) : undefined,
          firstAudioMs: timing.firstAudio !== undefined ? Math.round(timing.firstAudio - timing.send) : undefined,
          textVoiceGapMs: timing.firstAudio !== undefined && timing.firstChunk !== undefined ? Math.round(timing.firstAudio - timing.firstChunk) : undefined,
          totalMs: Math.round(performance.now() - timing.send),
          provider: providerId || undefined,
        };
        console.debug("[SparkTiming]", measured);
        recordChatTiming({ id: timing.id, at: Date.now(), route: "stream", ...measured });
      }
      // Reconcile streamed sentence voice with the checked final text. If
      // the final text replaced what was already spoken, stop the queue and
      // do not speak the replacement over it.
      let voiceHandled = sentenceExtractor.emitted.length > 0;
      if (voiceHandled && !sentenceExtractor.matchesFinal(finalText)) {
        voiceQueueRef.current?.cancel();
      } else if (finalText && sentenceExtractor.matchesFinal(finalText)) {
        // A muted flush still consumes the tail: unmuting after the
        // reply lands must not replay it behind its own text.
        for (const sentence of flushSentencesForVoice(sentenceExtractor, finalText, mutedRef.current).flatMap((tail) => splitSentences(tail))) {
          voiceHandled = true;
          getVoiceQueue().enqueue(sentence);
        }
      }
      // Whole-reply fallback voice runs in the background: the final
      // text is already shown, so awaiting synthesis/playback here only
      // kept the composer disabled after the reply had landed. The
      // token makes it stale the moment a newer send starts, and mute
      // is re-checked before anything plays.
      const fallbackToken = nextVoiceFallbackToken(voiceFallbackTokenRef.current);
      voiceFallbackTokenRef.current = fallbackToken;
      const fallbackTimingId = timing?.id;
      const fallbackStillCurrent = () =>
        isVoiceFallbackCurrent(fallbackToken, voiceFallbackTokenRef.current) &&
        turnScopeRef.current === requestScope && !mutedRef.current;
      const recordFallbackFirstAudio = () => {
        const t = chatTimingRef.current;
        if (t && t.id === fallbackTimingId && t.firstAudio === undefined) {
          t.firstAudio = performance.now();
          recordChatTiming({
            id: t.id, at: Date.now(),
            ttftMs: t.firstChunk !== undefined ? Math.round(t.firstChunk - t.send) : undefined,
            firstAudioMs: Math.round(t.firstAudio - t.send),
            textVoiceGapMs: t.firstChunk !== undefined ? Math.round(t.firstAudio - t.firstChunk) : undefined,
          });
        }
      };
      void (async () => {
        if (!voiceHandled && !audioUrl && finalText && !mutedRef.current) {
          try {
            const { generateSuperSparkVoice } = await import("../services/geminiService");
            audioUrl = await generateSuperSparkVoice(finalText, providerId, { superSparkChat: true });
          } catch (err) {
            console.warn("[AIChatModal] Voice fallback notice:", err);
          }
        }
        if (turnScopeRef.current !== requestScope) return;
        setState((prev: any) => ({
          ...prev,
          chatMessages: (prev.chatMessages || []).map((m: any) =>
            m.id === sparkMessageId
              ? {
                  ...m,
                  text: finalText,
                  isStreaming: false,
                  media: media || m.media,
                  audioUrl: audioUrl || m.audioUrl,
                }
              : m
          ),
        }));
        // Play provider-native female executive voice audio immediately
        if (!voiceHandled && audioUrl && fallbackStillCurrent() && typeof window !== "undefined") {
          try {
            stopSpeaking();
            if (activeAudioRef.current) {
              activeAudioRef.current.pause();
              activeAudioRef.current = null;
            }
            const audio = new Audio(audioUrl);
            activeAudioRef.current = audio;
            await audio.play().then(recordFallbackFirstAudio).catch(async (playErr) => {
              console.log("[AIChatModal] Primary audio playback notice:", playErr?.message || playErr);
              if (!v16Root && fallbackStillCurrent() && providerId === "gemini") {
                try {
                  const { generateSuperSparkVoice } = await import("../services/geminiService");
                  const fallbackUrl = await generateSuperSparkVoice(finalText, "openai", { superSparkChat: true });
                  if (fallbackUrl && fallbackStillCurrent()) {
                    const fallbackAudio = new Audio(fallbackUrl);
                    activeAudioRef.current = fallbackAudio;
                    await fallbackAudio.play().then(recordFallbackFirstAudio).catch(() => {});
                  }
                } catch {}
              }
            });
          } catch (audioErr) {
            console.warn("[AIChatModal] Audio playback notice:", audioErr);
          }
        } else if (!voiceHandled && fallbackStillCurrent()) {
          void speakText(finalText, mutedRef.current, providerId);
        }
      })();
    }).catch((err:any)=>{
      renderCoalescer.cancel();
      // Sentences from the failed reply may already be queued or playing;
      // stop them so voice never speaks over the failure notice. No new
      // turn can have started yet (sendingRef clears in finishTurn), so
      // this cannot silence a later reply.
      voiceQueueRef.current?.cancel();
      const failure = chatTurnFailure(lastStreamedText, err?.message);
      if (shouldStashTurnResult(turnScopeRef.current === requestScope)) {
        stashedTurnResultsRef.current = [...stashedTurnResultsRef.current,{scope:requestScope,id:sparkMessageId,text:failure.text,announcement:failure.announcement}];
      } else if (turnPresence.wasAway && !messagesRef.current.some((m) => m.id === sparkMessageId)) {
        addChatMessage({id:sparkMessageId,sender:"spark",text:failure.text,timestamp:new Date()});
        setReplyAnnouncement(failure.announcement);
      } else {
        updateChatMessage(sparkMessageId,failure.text,false);
        setReplyAnnouncement(failure.announcement);
      }
    }).finally(finishTurn);
  };

  const chatScope = {brandId:auth.brand?.id||brand?.id,loadedBrandId:sparkState.workspaceLoad?.brandId,status:sparkState.workspaceLoad?.status};
  const resolveCard = (media:MessageMedia) => resolveChatProductionCard(media,productions,reviewItems,chatScope);
  const latestMedia=messages.slice().reverse().find(m=>m.sender==="spark"&&isProductionChatMedia(m.media))?.media;
  const museFocus=latestMedia?resolveCard(latestMedia):null;
  const activeTasks=museFocus?.active?museFocus.tasks.filter(t=>t.status==="running"): [];
  const currentTask=activeTasks?.length===1&&museFocus?{...activeTasks[0],productionId:museFocus.production.id,kind:activeTasks[0].kind||"",status:activeTasks[0].status||""}:undefined;
  const museActivity=activityFromExistingSpark({workspaceReady:chatScope.status==="ready",activeBrandId:chatScope.brandId,loadedBrandId:chatScope.loadedBrandId,currentSessionId:activeSessionId,turnSessionId:activeSessionId,isSending:isSending&&museTurnScope.current===chatHistoryKey,thinkingState:sparkState.thinkingState,activeProductionId:museFocus?.production.id,currentTask,currentGate:museFocus?.pending||museFocus?.unknown?"reconciliation":museFocus?.canApprove?"approval":museFocus?.status==="Failed"?"failed":undefined});
  const museOwnedProjects=(auth.brands||[]).filter(b=>!!setupOwner&&b.owner_id===setupOwner).map(b=>({id:b.id,name:b.name,subtitle:b.niche||"Spark"}));
  const museActiveProject=museOwnedProjects.find(b=>b.id===auth.brand?.id)||(setupOwner&&auth.brand&&auth.brand.owner_id===setupOwner?{id:auth.brand.id,name:auth.brand.name,subtitle:auth.brand.niche||"Spark"}:undefined);
  const openMuseSettings=(page:"home"|ApprovedSettingsPage)=>{setMuseAdvancedNotice("");setIsMobileDrawerOpen(false);setMuseActions(false);setMuseSettings(page);};
  const navigateExisting=(path:string)=>{if(needsConsent){setSetupVisible(true);setMuseSettings(null);return;}setMuseSettings(null);setIsMobileDrawerOpen(false);handleCloseModal();onNavigate?.(path);};
  useEffect(()=>{setMuseActions(false);setMuseSettings(null);setIsMobileDrawerOpen(false);setMuseActivityOpen(false);},[chatHistoryKey]);
  useEffect(()=>{if(!museCompact){setMuseSettings(null);setIsMobileDrawerOpen(false);setMuseActions(false);}},[museCompact]);

  const addActionNotice = (text:string,media?:MessageMedia) => addChatMessage({sender:"spark",text,timestamp:new Date(),media});
  const handleActionApprove = async (media: MessageMedia) => {
    const target=resolveCard(media);
    if(!target?.canApprove||!target.review){addActionNotice("Approval blocked: the exact review-ready master and its quality evidence are not verified.");return;}
    if (!(await approveReviewItem(target.review.id))) {addActionNotice("Approval could not be verified. No successful approval is confirmed.");setConfirmAction(null);return;}
    addActionNotice(`Review approval saved for "${target.production.title}". Publication and scheduling are separate confirmed outcomes.`);
    setConfirmAction(null);
  };

  const handleActionRequestEdit = (media: MessageMedia) => {
    const target=resolveCard(media);
    if(!target?.canRequestEdit||!target.review){addActionNotice("Edit request blocked: this review item is not available for editing.");return;}
    rejectOrRequestEditReviewItem(target.review.id);
    addActionNotice(`Edit requested for "${target.production.title}". Check the current card status.`);
  };

  const handleActionRegenerate = async (media: MessageMedia) => {
    const target=resolveCard(media);
    if(!target?.canRegenerate||!ProductionGenerationGuard.isEnabled(chatScope.brandId)||!generateAssetsForProduction){addActionNotice("Generation blocked: check the current task or production settings first.");setConfirmAction(null);return;}
    if(pendingProductionActionRef.current.has(target.production.id))return;
    pendingProductionActionRef.current.add(target.production.id);
    setLoadingCardId(media.id);
    setConfirmAction(null);
    try {
      await generateAssetsForProduction(target.production.id);
      addActionNotice(`Generation request handled for "${target.production.title}". The live card reports the actual outcome.`,{type:"production_status",id:target.production.id,productionId:target.production.id,title:target.production.title,status:target.production.status});
    } catch (err:any) {
      addActionNotice(`Generation notice: ${err?.message||"Unable to verify generation."}`);
    } finally {pendingProductionActionRef.current.delete(target.production.id);setLoadingCardId(null)}
  };

  const handleActionCreateFromSpark = (sparkId: string) => {
    const created = createProductionFromSpark(sparkId);
    if (!created) return;
    const feedbackText = `Created production draft from viral spark. Active scenes are ready inside your drafting board!`;
    addChatMessage({ sender: "spark", text: feedbackText, timestamp: new Date() });
    speakText(feedbackText, isMuted);
  };

  const handleActionCancel = (media:MessageMedia) => {
    const target=resolveCard(media);
    if(!target?.canCancel){addActionNotice("Cancellation blocked: the active production could not be verified.");setConfirmAction(null);return;}
    cancelProduction(target.production.id);
    addActionNotice(`Cancellation requested for "${target.production.title}". Check the current status; this is not proof a remote worker has stopped.`);
    setConfirmAction(null);
  };

  const handleActionReplaceCharacter = (newSheetUrl: string, traits?: string[]) => {
    if (updateCharacter) updateCharacter({ characterSheetUrl: newSheetUrl, avatarUrl: newSheetUrl, ...(traits ? { traits } : {}) });
    if (updateBrand) updateBrand({ characterSheetUrl: newSheetUrl, avatarUrl: newSheetUrl });
    const feedbackText = `Character appearance updated and saved across ${brand?.name || "your brand"} workspace.`;
    addChatMessage({ sender: "spark", text: feedbackText, timestamp: new Date() });
    if (readRepliesAloud) speakText(feedbackText, isMuted);
    setConfirmAction(null);
  };

  const handleActionSetBrandVoice = (voiceName: string, voiceId?: string) => {
    if (updateCharacter) updateCharacter({ voice: voiceName });
    if (updateBrand) updateBrand({ voiceProfile: { name: voiceName, provider: "elevenlabs", voiceId: voiceId || voiceName } });
    const feedbackText = `Set "${voiceName}" as default brand narrator voice profile.`;
    addChatMessage({ sender: "spark", text: feedbackText, timestamp: new Date() });
    if (readRepliesAloud) speakText(feedbackText, isMuted);
    setConfirmAction(null);
  };

  const handleActionRemoveResearchSource = (sourceId: string) => {
    if (!researchSources.some((s:any)=>s.id===sourceId) || chatScope.status!=="ready" || chatScope.loadedBrandId!==chatScope.brandId) {addActionNotice("This source is not verified in the active workspace.");setConfirmAction(null);return;}
    if (removeResearchSource) removeResearchSource(sourceId);
    const feedbackText = "Research source removal requested. Refresh sources to verify the saved outcome.";
    addChatMessage({ sender: "spark", text: feedbackText, timestamp: new Date() });
    if (readRepliesAloud) speakText(feedbackText, isMuted);
    setConfirmAction(null);
  };

  const handleActionTogglePinMemory = async (memoryId: string) => {
    const item=memoryItems.find((m:any)=>m.id===memoryId);
    if (!item || chatScope.status!=="ready" || chatScope.loadedBrandId!==chatScope.brandId) {addActionNotice("This memory rule is not verified in the active workspace.");return;}
    const next=!Boolean(item.pinned);
    if (!await pinMemoryItem(memoryId,next,true)) {addActionNotice("I couldn’t verify saving the pin change.");return;}
    addActionNotice(next?"Memory rule pinned.":"Memory rule unpinned.");
  };

  const handleActionRemoveMemory = (memoryId: string) => {
    if (!memoryItems.some((m:any)=>m.id===memoryId) || chatScope.status!=="ready" || chatScope.loadedBrandId!==chatScope.brandId) {addActionNotice("This memory rule is not verified in the active workspace.");setConfirmAction(null);return;}
    if (removeMemoryItem) removeMemoryItem(memoryId);
    addActionNotice("Memory removal requested. Refresh the memory bank to verify the saved outcome.");
    setConfirmAction(null);
  };

  const handleActionSwitchWorkspace = async (brandId: string, brandName: string) => {
    try {
      if (auth.switchBrand) {
        await auth.switchBrand(brandId);
        const feedbackText = `Switched active executive workspace to "${brandName}".`;
        addChatMessage({ sender: "spark", text: feedbackText, timestamp: new Date() });
        if (readRepliesAloud) speakText(feedbackText, isMuted);
      }
    } catch (err: any) {
      console.warn("[AIChatModal] Switch brand error:", err);
    }
  };

  const handleActionDeleteWorkspace = async (brandId: string, brandName: string) => {
    try {
      if (auth.deleteWorkspace) {
        await auth.deleteWorkspace(brandId);
        const feedbackText = `Permanently deleted workspace "${brandName}". Workspace state and child records cleaned up.`;
        addChatMessage({ sender: "spark", text: feedbackText, timestamp: new Date() });
        if (readRepliesAloud) speakText(feedbackText, isMuted);
        setConfirmAction(null);
      }
    } catch (err: any) {
      console.warn("[AIChatModal] Delete brand error:", err);
    }
  };

  const [connectionNotice,setConnectionNotice] = useState("");
  useEffect(()=>{setConnectionNotice("");setConfirmAction(null);},[auth.brand?.id,auth.currentUser?.id]);
  const handleConnectPlatform = (platformKey: string) => {
    const userId=auth.currentUser?.id||auth.session?.user?.id;
    if(platformKey!=="youtube"||!userId||!auth.brand?.id||chatScope.status!=="ready"||chatScope.loadedBrandId!==auth.brand.id){
      setConnectionNotice("Connection unavailable: verify the active workspace first.");return;
    }
    try {
      const oauthUrl = getOAuthAuthorizationUrl(platformKey,auth.brand.id,userId);
      if (!oauthUrl || !safeChatMediaUrl(oauthUrl,"video")) {
        setConnectionNotice("YouTube authorization is not configured for this workspace.");return;
      }
      // Existing OAuth connector handles authorization; leave the chat session open.
      window.open(oauthUrl,"_blank","noopener,noreferrer");
      setConnectionNotice("Complete YouTube authorization in the new tab, then return here and refresh connection status. No connection is confirmed yet.");
    } catch {
      setConnectionNotice("Unable to open YouTube authorization.");
    }
  };

  const handleSendMessage = () => {
    if (!inputText.trim() || sendingRef.current) return;
    executeNaturalLanguageCommand(inputText.trim());
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const renderSessionCard = (s: ConversationSession) => {
    const isActive = s.id === activeSessionId;
    const isEditing = editingSessionId === s.id;

    return (
      <div
        key={s.id}
        onClick={() => {
          if (shouldSilenceVoiceOnSessionSwitch(activeSessionId, s.id)) silenceVoiceForScopeChange();
          switchSession(s.id);
          setIsMobileDrawerOpen(false);
        }}
        data-active={isActive} className={`${v16Root?"v16-history-row ":""}group relative p-3 rounded-xl border transition-all duration-200 cursor-pointer ${
          isActive
            ? "bg-purple-600/20 border-purple-500/40 text-white shadow-lg shadow-purple-900/20"
            : "border-border/40 hover:border-purple-500/30 hover:bg-card/60 text-muted-foreground hover:text-foreground"
        }`}
      >
        <div className={`flex items-center justify-between gap-2 mb-1 ${v16Root?"v16-history-meta":""}`}>
          <span
            className={`text-[9px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-md border ${
              s.category === "research"
                ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/30"
                : s.category === "production"
                ? "bg-amber-500/20 text-amber-300 border-amber-500/30"
                : "bg-purple-500/20 text-purple-300 border-purple-500/30"
            }`}
          >
            {s.category || "Executive"}
          </span>
          <span className="text-[10px] text-muted-foreground/80">
            {new Date(s.updatedAt || s.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        </div>

        {isEditing ? (
          <div className="flex items-center gap-1.5 mt-1" onClick={(e) => e.stopPropagation()}>
            <input
              type="text"
              value={editingTitle}
              onChange={(e) => setEditingTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  renameSession(s.id, editingTitle.trim() || s.title);
                  setEditingSessionId(null);
                }
              }}
              className="w-full bg-input-background border border-purple-500/50 text-xs text-foreground px-2 py-1 rounded-lg outline-none"
              autoFocus
            />
            <button
              onClick={() => {
                renameSession(s.id, editingTitle.trim() || s.title);
                setEditingSessionId(null);
              }}
              className="p-1 text-success hover:text-success/80"
            >
              <CheckCircle2 className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <h4 className="text-xs font-semibold truncate text-foreground leading-tight mt-0.5">{s.title}</h4>
        )}

        {s.subtitle && <p className="text-[11px] text-muted-foreground truncate mt-0.5">{s.subtitle}</p>}

        {/* Option Menu (...) */}
        <div className="absolute right-2 top-2 opacity-0 group-hover:opacity-100 transition-opacity">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setActiveMenuSessionId(activeMenuSessionId === s.id ? null : s.id);
            }}
            className="p-1.5 hover:bg-white/10 rounded-lg text-muted-foreground hover:text-foreground"
          >
            <MoreVertical className="w-3.5 h-3.5" />
          </button>

          {activeMenuSessionId === s.id && (
            <div
              className="absolute right-0 top-7 z-30 w-36 rounded-xl border border-border/80 bg-card/95 backdrop-blur-xl p-1.5 shadow-xl space-y-1"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => {
                  setEditingSessionId(s.id);
                  setEditingTitle(s.title);
                  setActiveMenuSessionId(null);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-foreground hover:bg-accent/10 rounded-lg cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5 text-accent-foreground" /> Rename
              </button>
              {confirmDeleteSessionId === s.id ? (
                <div className="w-full p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs space-y-1.5">
                  <p className="text-[11px] text-rose-300 font-medium">Delete conversation?</p>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        if (shouldSilenceVoiceOnSessionDelete(activeSessionId, s.id)) silenceVoiceForScopeChange();
                        deleteSession(s.id);
                        setConfirmDeleteSessionId(null);
                        setActiveMenuSessionId(null);
                      }}
                      className="px-2 py-0.5 rounded bg-rose-500 text-white font-semibold text-[10px] hover:bg-rose-600 transition-colors"
                    >
                      Delete
                    </button>
                    <button
                      onClick={() => setConfirmDeleteSessionId(null)}
                      className="px-2 py-0.5 rounded bg-muted/40 text-muted-foreground hover:text-foreground text-[10px] transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmDeleteSessionId(s.id)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-400" /> Delete
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const navV16=(path:string)=>{setNavNotice("");if(path==="/chat"){setMuseSettings(null);setMuseGallery(false);setVision(null);setIsMobileDrawerOpen(false);return;}if(needsConsent){setIsMobileDrawerOpen(false);setSetupVisible(true);return;}if(!setupReady){setNavNotice("Your workspace is still loading — this screen opens as soon as it is ready. Nothing has been changed.");return;}setIsMobileDrawerOpen(false);onNavigate(path);};
  const renderSidebarContent = () => (
    <div className="flex flex-col h-full space-y-4 p-4">
      {v16Root&&<div className="flex gap-3 items-center"><span className="v16-desktop-brand">✦</span><div><b>Spark</b><p className="text-xs text-muted-foreground">Media OS</p></div></div>}
      {/* Top Action: + New Chat */}
      <button
        onClick={() => {
          if(v16Root&&(needsConsent||!setupReady))return;
          silenceVoiceForScopeChange();
          startNewSession();
          setIsMobileDrawerOpen(false);
        }}
        className={`${v16Root?"v16-new-chat ":""}w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-medium text-xs shadow-lg shadow-purple-900/30 flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer shrink-0`}
      >
        <Plus className="w-4 h-4" />
        New Chat
      </button>

      {v16Root&&<SparkV16Navigation path={pathForVision(vision)} onNavigate={navV16} blocked={needsConsent||!setupReady}/>}
      {/* Search Input */}
      <div className="relative flex items-center bg-input-background/60 border border-border/60 rounded-xl overflow-hidden shrink-0">
        <Search className="w-3.5 h-3.5 text-muted-foreground ml-3 shrink-0" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search conversations..."
          className="w-full bg-transparent px-3 py-2 text-xs outline-none placeholder:text-muted-foreground/60"
        />
      </div>

      {/* Session History Groups */}
      <div className="flex-1 overflow-y-auto space-y-4 pr-1 scrollbar-none">
        {grouped.today.length > 0 && (
          <div className="space-y-2">
            <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1 flex items-center gap-1.5">
              <Clock className="w-3 h-3 text-purple-400" /> Today
            </h5>
            <div className="space-y-1.5">{grouped.today.map(renderSessionCard)}</div>
          </div>
        )}

        {grouped.yesterday.length > 0 && (
          <div className="space-y-2">
            <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">Yesterday</h5>
            <div className="space-y-1.5">{grouped.yesterday.map(renderSessionCard)}</div>
          </div>
        )}

        {grouped.thisWeek.length > 0 && (
          <div className="space-y-2">
            <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">This Week</h5>
            <div className="space-y-1.5">{grouped.thisWeek.map(renderSessionCard)}</div>
          </div>
        )}

        {grouped.older.length > 0 && (
          <div className="space-y-2">
            <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">Older</h5>
            <div className="space-y-1.5">{grouped.older.map(renderSessionCard)}</div>
          </div>
        )}

        {filteredSessions.length === 0 && (
          <div className="text-center py-8 text-xs text-muted-foreground">
            No matching sessions found.
          </div>
        )}
      </div>
      {v16Root&&<button className="v16-desktop-profile" onClick={()=>openMuseSettings("home")}><span className="v16-desktop-brand">{(auth.profile?.display_name||"S").slice(0,1)}</span><span><b>{auth.profile?.display_name||"Account"}</b><small>{auth.brand?.name||"Workspace"}</small></span><span aria-hidden>⚙</span></button>}
    </div>
  );

  return (
    <AnimatePresence>
      {isOpen && <motion.div key="spark-chat-modal"
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{duration:reduceMotion ? 0 : 0.18}}
        data-spark-chat-motion="true"
        className={`spark-muse-chat-host ${v16Root?"spark-v16-chat":""} fixed inset-0 z-[100] flex font-sans overflow-hidden ${isSparkMediaTheme ? "bg-[#0B0F17] text-white" : "bg-background text-foreground"}`}
      >
        <style>{`@media (prefers-reduced-motion: reduce) { [data-spark-chat-motion] *, [data-spark-chat-motion] *::before, [data-spark-chat-motion] *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; } }`}</style>
        <div className={`spark-muse-mobile-glow absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full blur-[150px] pointer-events-none ${isSparkMediaTheme ? "bg-purple-600/15" : "bg-accent/10"}`} />
        <div className={`spark-muse-mobile-glow absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full blur-[150px] pointer-events-none ${isSparkMediaTheme ? "bg-fuchsia-600/10" : "bg-success/5"}`} />

        {/* Phase 19C Desktop Left Sidebar (280–320px) */}
        <AnimatePresence>
        {isSidebarOpen && (
          <motion.aside key="spark-history-sidebar"
            initial={reduceMotion ? false : { width: 0, opacity: 0 }}
            animate={{ width: 300, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.28, ease: "easeOut" }}
            className="spark-muse-desktop-only hidden md:flex flex-col border-r border-border/50 bg-card/40 backdrop-blur-2xl shrink-0 z-20"
          >
            {renderSidebarContent()}
          </motion.aside>
        )}
        </AnimatePresence>


        <ApprovedMobileHistory open={isMobileDrawerOpen} projects={museOwnedProjects} currentProject={museActiveProject}
          groups={[{label:"Today",sessions:grouped.today},{label:"Yesterday",sessions:grouped.yesterday},{label:"This Week",sessions:grouped.thisWeek},{label:"Older",sessions:grouped.older}].map(g=>({...g,sessions:g.sessions.filter(s=>s.userId===setupOwner&&s.brandId===setupBrandId)}))}
          activeSessionId={activeSessionId} query={searchQuery} onQuery={setSearchQuery} onClose={()=>setIsMobileDrawerOpen(false)}
          blocked={needsConsent||!setupReady} historyUnavailable={sparkState.conversationHistoryStatus==="unavailable"}
          onNewSession={()=>{if(!needsConsent&&setupReady){silenceVoiceForScopeChange();startNewSession();setIsMobileDrawerOpen(false);}}}
          onSwitchSession={id=>{if(!needsConsent&&setupReady&&sessions.some((session:ConversationSession)=>session.id===id&&session.brandId===setupBrandId&&session.userId===setupOwner)){if(shouldSilenceVoiceOnSessionSwitch(activeSessionId,id))silenceVoiceForScopeChange();switchSession(id);setIsMobileDrawerOpen(false);}}}
          onRename={(id,title)=>{if(!needsConsent&&setupReady&&sessions.some((session:ConversationSession)=>session.id===id&&session.brandId===setupBrandId&&session.userId===setupOwner))renameSession(id,title);}}
          onDelete={id=>{if(!needsConsent&&setupReady&&sessions.some((session:ConversationSession)=>session.id===id&&session.brandId===setupBrandId&&session.userId===setupOwner)){if(shouldSilenceVoiceOnSessionDelete(activeSessionId,id))silenceVoiceForScopeChange();deleteSession(id);}}}
          onSwitchProject={id=>{if(!needsConsent&&setupReady&&museOwnedProjects.some(b=>b.id===id)&&id!==setupBrandId){silenceVoiceForScopeChange();setIsMobileDrawerOpen(false);void auth.switchBrand(id);}}}
          onNewProject={()=>{if(!needsConsent&&setupReady){handleCloseModal();auth.openCreateWorkspaceModal();}}}
          onOpenSettings={()=>openMuseSettings("home")} onOpenLibrary={()=>v16Root?navV16("/studio"):openMuseSettings("library")} onOpenMemory={()=>openMuseSettings("library")}
          onOpenAccount={()=>openMuseSettings("account")} creditBalance={auth.profile?.id===setupOwner?auth.profile?.credit_balance:null} onOpenCredits={()=>{setIsMobileDrawerOpen(false);void executeNaturalLanguageCommand("Show my credits");}} profileName={auth.profile?.display_name||auth.currentUser?.email?.split("@")[0]||"Creator"}/>
        {/* Main Super Spark Chat Container */}
        <div ref={museShellRef} className="spark-muse-shell flex-1 flex flex-col h-full min-w-0 relative overflow-hidden">
          {/* Phase 19F: Dedicated Executive Voice Mode Overlay Surface */}
          <AnimatePresence>
            {isVoiceModeOpen && v16Root ? <motion.div initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} className="v16-voice-screen" role="dialog" aria-label="Voice conversation">
              <header className="v16-voice-header"><button type="button" aria-label="Back to chat" onClick={closeVoiceMode}><ChevronLeft size={22}/></button><div><b>Super Spark</b><small>Voice conversation</small></div><span className="v16-voice-thread">{auth.brand?.name||"Spark"} · same thread</span></header>
              <section className="v16-voice-focus"><div className="v16-voice-orb" data-listening={isRecording}><svg width="45" height="45" viewBox="0 0 24 24" fill="white" aria-hidden="true"><path d="M12 1c.9 6.8 4.2 10.1 11 11-6.8.9-10.1 4.2-11 11C11.1 16.2 7.8 12.9 1 12 7.8 11.1 11.1 7.8 12 1Z"/></svg></div><b>{sparkState.thinkingState?"Thinking…":isRecording?"Listening…":"Voice conversation"}</b><p>{currentText||(!isRecording?"Tap to speak":"")}</p></section>
              <footer className="v16-voice-footer"><div className="v16-voice-profile"><AudioLines size={19}/><span><b>{SPARK_EXECUTIVE_VOICE_PROFILE.name}</b><small>{SPARK_EXECUTIVE_VOICE_PROFILE.accent} · Chat voice</small></span></div><div className="v16-voice-actions"><button type="button" className={readRepliesAloud?"":"muted"} aria-pressed={!readRepliesAloud} aria-label={readRepliesAloud?"Mute Spark":"Unmute Spark"} onClick={handleToggleReadRepliesAloud}><span>{readRepliesAloud?<Volume2 size={20}/>:<VolumeX size={20}/>}</span>{readRepliesAloud?"Mute":"Unmute"}</button><button type="button" aria-label="Stop voice conversation, back to chat" onClick={closeVoiceMode}><span><X size={23}/></span>Stop</button><button type="button" aria-pressed={!isRecording} onClick={toggleRecording} aria-label={isRecording?"Pause listening":"Resume listening"}><span>{isRecording?<Pause size={20}/>:<Mic size={20}/>}</span>{isRecording?"Pause":"Resume"}</button></div><p>Stopping returns to this same conversation.</p></footer>
            </motion.div> : isVoiceModeOpen && (
              <motion.div
                initial={reduceMotion ? false : { opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduceMotion ? {opacity:0} : { opacity: 0, scale: 0.98 }}
                transition={{ duration: reduceMotion ? 0 : 0.25, ease: "easeOut" }}
                className="absolute inset-0 z-40 bg-background/95 backdrop-blur-3xl flex flex-col items-center justify-between p-6 sm:p-8 text-center"
                style={{
                  paddingTop: "max(1.5rem, env(safe-area-inset-top, 16px))",
                  paddingBottom: "max(1.5rem, env(safe-area-inset-bottom, 16px))",
                }}
              >
                {/* Voice Mode Header */}
                <div className="w-full max-w-2xl flex items-center justify-between pt-2">
                  <div className="flex items-center gap-3 text-left">
                    <SparkLogo className="w-8 h-8" variant="superspark" />
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">Super Spark Voice Mode</h3>
                      <p className="text-[11px] text-muted-foreground">
                        Provider: <span className="font-semibold text-accent-foreground">{SPARK_EXECUTIVE_VOICE_PROFILE.name} ({SPARK_EXECUTIVE_VOICE_PROFILE.accent})</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleToggleReadRepliesAloud}
                disabled={needsConsent}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                        readRepliesAloud
                          ? "bg-accent/20 text-accent-foreground border-accent/40"
                          : "bg-muted/20 text-muted-foreground border-border/50"
                      }`}
                    >
                      {readRepliesAloud ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                      {readRepliesAloud ? "Voice ON" : "Voice OFF"}
                    </button>

                    <button
                      onClick={closeVoiceMode}
                      className="p-2 rounded-xl border border-border/60 hover:bg-white/5 text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                      title="Return to Text Chat"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* Center Executive Voice Orb */}
                <div className="relative flex flex-col items-center justify-center my-auto space-y-8">
                  <div className="relative flex items-center justify-center">
                    {/* Outer Pulsing Aura Rings */}
                    <motion.div
                      animate={
                        reduceMotion ? {scale:1,rotate:0,opacity:0.4} : sparkState.thinkingState
                          ? { scale: [1, 1.25, 1], rotate: [0, 180, 360], opacity: [0.3, 0.7, 0.3] }
                          : isRecording
                          ? { scale: [1, 1.35, 1], opacity: [0.4, 0.8, 0.4] }
                          : { scale: [1, 1.1, 1], opacity: [0.2, 0.5, 0.2] }
                      }
                      transition={{ repeat: reduceMotion ? 0 : Infinity, duration: reduceMotion ? 0 : sparkState.thinkingState ? 3 : 2, ease: "easeInOut" }}
                      className={`w-64 h-64 rounded-full border-2 absolute ${
                        sparkState.thinkingState
                          ? "border-purple-500/40 bg-purple-500/10 shadow-[0_0_80px_rgba(168,85,247,0.3)]"
                          : isRecording
                          ? "border-cyan-500/40 bg-cyan-500/10 shadow-[0_0_80px_rgba(6,182,212,0.3)]"
                          : "border-emerald-500/40 bg-emerald-500/10 shadow-[0_0_80px_rgba(16,185,129,0.3)]"
                      }`}
                    />

                    {/* Core Animated SPARK Logo Orb (Login + Onboard Exact Component) */}
                    <div className="w-40 h-40 rounded-full border border-white/20 bg-card/80 backdrop-blur-2xl flex items-center justify-center shadow-2xl relative z-10 overflow-visible">
                      <div className={`relative flex items-center justify-center transition-all duration-500 ${
                        /haha|lol|😂|😄|great|viral|amazing|wow/i.test(messages.filter(m => m.sender === "spark").slice(-1)[0]?.text || "")
                          ? "scale-125 drop-shadow-[0_0_55px_rgba(240,24,255,1)]"
                          : isRecording
                          ? "scale-115 animate-bounce drop-shadow-[0_0_40px_rgba(34,211,238,0.9)]"
                          : sparkState.thinkingState
                          ? "scale-120 saturate-150 animate-pulse drop-shadow-[0_0_50px_rgba(168,85,247,0.9)]"
                          : "scale-100 opacity-90 drop-shadow-[0_0_25px_rgba(168,85,247,0.4)]"
                      }`}>
                        <SparkLogo variant="superspark" className="w-24 h-24" />
                      </div>
                    </div>
                  </div>

                  {/* Live Transcript / Status Indicator */}
                  <div className="max-w-md space-y-2">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/80 px-3 py-1 rounded-full border border-border/50 bg-background/50">
                      {sparkState.thinkingState
                        ? "Formulating Executive Response..."
                        : isRecording
                        ? "Listening to Creator..."
                        : "Voice Session Active"}
                    </span>

                    <p className="text-base font-medium text-foreground min-h-[3rem] px-4 py-2 flex items-center justify-center">
                      {currentText ||
                        (sparkState.thinkingState
                          ? sparkState.thinkingState.step
                          : "Speak freely to Super Spark...")}
                    </p>
                  </div>
                </div>

                {/* Bottom Voice Controls */}
                <div className="w-full max-w-md flex items-center justify-center gap-6 pb-4">
                  <button
                    onClick={toggleRecording}
                    className={`p-5 rounded-full border transition-all duration-300 active:scale-95 shadow-xl cursor-pointer ${
                      isRecording
                        ? "bg-destructive/20 border-destructive/50 text-destructive"
                        : "bg-cyan-500/20 border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/30"
                    }`}
                    title={isRecording ? "Pause Listening" : "Resume Listening"}
                  >
                    <Mic className="w-6 h-6" />
                  </button>

                  <button
                    onClick={closeVoiceMode}
                    className="px-6 py-3 rounded-full border border-border/80 bg-card/80 hover:bg-card text-xs font-semibold text-foreground transition-all cursor-pointer shadow-lg"
                  >
                    Exit Voice Mode
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <SparkMuseMobileHeader setupHint={setupIsOutstanding} onSetupHint={()=>{setSetupReminderVisible(false);setSetupFlowOpen(true);}} userTyping={inputText.trim().length>0} activity={museActivity} historyOpen={isMobileDrawerOpen} historyDialogId="spark-muse-history"
            onOpenHistory={()=>setIsMobileDrawerOpen(true)} onOpenActivity={()=>setMuseActivityOpen(true)} onCall={toggleVoiceMode} callDisabled={needsConsent||!setupReady} readAloud={readRepliesAloud} onToggleReadAloud={v16Root?handleToggleReadRepliesAloud:undefined}/>
          {/* Existing desktop header remains unchanged. */}
          <header
            className={`spark-muse-desktop-only relative flex items-center justify-between px-4 sm:px-6 h-16 shrink-0 z-30 ${isSparkMediaTheme ? "bg-[#0B0F17]/90 border-b border-white/10 backdrop-blur-md" : "border-b border-border/50 bg-card/40 backdrop-blur-md"}`}
            style={{ paddingTop: "max(0px, env(safe-area-inset-top))" }}
          >
            <div className="flex items-center gap-3">
              {/* Desktop Toggle Sidebar */}
              <button
                onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                className="hidden md:flex p-2 rounded-xl border border-border/60 hover:bg-white/5 text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                title={isSidebarOpen ? "Collapse History Sidebar" : "Expand History Sidebar"}
              >
                {isSidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
              </button>

              {/* Mobile History Drawer Button */}
              <button
                onClick={() => setIsMobileDrawerOpen(true)}
                className="md:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-purple-500/30 bg-purple-500/10 text-purple-300 text-xs font-semibold cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                History
              </button>

              {v16Root?<button type="button" className="v16-desktop-brand" aria-label="Super Spark activity" onClick={()=>setMuseActivityOpen(true)}>✦</button>:<SparkLogo className="w-9 h-9" variant="superspark" />}
              <div>
                <h2 className="text-base font-semibold leading-tight flex items-center gap-1.5">
                  Super Spark
                  <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse mt-0.5" />
                </h2>
                <p className="text-xs text-muted-foreground">{v16Root?`${auth.brand?.name||"Your workspace"}${sessions.find((s:ConversationSession)=>s.id===activeSessionId)?.title?" · "+sessions.find((s:ConversationSession)=>s.id===activeSessionId)?.title:""}`:"Executive Creative Director & Media OS Partner"}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleToggleReadRepliesAloud}
                disabled={needsConsent}
                className={`p-2.5 rounded-xl border border-border/80 transition-all duration-200 active:scale-95 cursor-pointer ${
                  readRepliesAloud ? "text-accent-foreground bg-accent/15 border-accent/40 shadow-sm" : "text-muted-foreground bg-accent/5 opacity-70"
                }`}
                title={readRepliesAloud ? "Read Replies Aloud: ON" : "Read Replies Aloud: OFF"}
              >
                {readRepliesAloud ? <Volume2 className="w-4 h-4 text-accent-foreground" /> : <VolumeX className="w-4 h-4 text-muted-foreground" />}
              </button>

              <button
                onClick={v16Root?()=>openMuseSettings("home"):handleCloseModal}
                className="p-2.5 rounded-xl border border-border/80 bg-accent/5 transition-all duration-200 hover:bg-accent/10 active:scale-95 cursor-pointer text-muted-foreground hover:text-foreground"
                title={v16Root?"Settings":"Close Chat"}
              >
                {v16Root?<Settings className="w-4 h-4"/>:<X className="w-4 h-4"/>}
              </button>
            </div>
          </header>

          <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{replyAnnouncement}</div>
          {/* Messages Chat Area — Locked min-h-0 flex-1 scroll container */}
          <main ref={messagesContainerRef} onScroll={trackReaderScroll} aria-label="Conversation history" className={`spark-muse-thread flex-1 overflow-y-auto px-4 sm:px-6 py-6 scrollbar-none min-h-0 ${isSparkMediaTheme ? "bg-[#0B0F17]" : ""}`}>
            <div ref={messagesContentRef} className="spark-muse-thread-content max-w-3xl mx-auto space-y-6 min-h-full flex flex-col justify-start">
              {sparkState.conversationHistoryStatus === "unavailable" && <p role="status" className="text-xs text-amber-400">Remote chat history could not be verified. Local messages are not confirmed saved.</p>}
              {sparkState.conversationHistoryStatus === "loading" && <p role="status" className="text-xs text-muted-foreground">Loading conversation history…</p>}
              {messages.length === 0 ? v16Root?<div className="v16-first-chat">
                  <p>{onboardingEntry?V16_SETUP_QUESTION:"What would you like to work on today?"}</p>
                  {onboardingEntry&&<div className="v16-setup-chips">{V16_SETUP_OPTIONS.map(([label,prompt])=><button key={label} type="button" disabled={!setupReady||setupSaving||isSending} onClick={()=>{if(needsConsent){setInputText(prompt);setLegalOpen(true);}else void executeNaturalLanguageCommand(prompt);}}>{label}</button>)}</div>}
                </div> : (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-8 max-w-md mx-auto my-auto space-y-4">
                  <div className="spark-muse-thread-avatar w-14 h-14 rounded-2xl bg-gradient-to-br from-purple-500/20 to-indigo-500/20 border border-purple-500/30 flex items-center justify-center shadow-lg shadow-purple-900/20">
                    <SparkLogo className="w-8 h-8" variant="superspark" />
                  </div>
                  <h3 className="text-lg font-bold text-foreground">Start a new executive session.</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Super Spark remembers your workspace, not every conversation.
                  </p>
                </div>
              ) : (
                <div className="spark-muse-message-list space-y-6">
                  <div hidden={v16Root&&onboardingEntry&&messages.length===1&&messages[0]?.text===V16_SETUP_QUESTION} className={`${v16Root?"":"spark-muse-mobile-only "}spark-muse-day-label`}>{(()=>{const first=new Date(messages[0]?.timestamp||"");return Number.isFinite(first.getTime())?(first.toDateString()===new Date().toDateString()?"Today":first.toLocaleDateString()):"Conversation";})()}</div>
                  {messages.map((msg, idx) => {
                const isSpark = msg.sender === "spark";
                const productionMedia = isProductionChatMedia(msg.media);
                const liveCard = productionMedia && msg.media ? resolveCard(msg.media) : null;
                const displayStatus = productionMedia ? (liveCard?.status || "Unavailable") : msg.media?.type==="account_status" ? (chatScope.status==="ready"?"Workspace status":"Unavailable") : msg.media?.status;
                const cardKey = productionMedia ? `${msg.id||idx}:${msg.media?.id||""}` : msg.media?.id;
                return (
                  <motion.div
                    key={msg.id || idx}
                    initial={!reduceMotion && historyRenderRef.current?.session === chatHistoryKey && idx >= historyRenderRef.current.count ? { opacity: 0, y: 8 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.18 }}
                    className={`spark-muse-message-row flex gap-3.5 ${isSpark ? "justify-start" : "justify-end"}`}
                  >
                    {isSpark && (v16Root?<span className="spark-muse-thread-avatar v16-desktop-brand v16-round-avatar">✦</span>:<SparkLogo className="spark-muse-thread-avatar w-9 h-9 shrink-0" variant="superspark" />)}

                    <div
                      className={`
                        ${isSpark?"spark-muse-assistant-message":"spark-muse-user-bubble"} max-w-[85%] rounded-2xl px-5 py-4 text-sm leading-relaxed shadow-lg flex flex-col gap-2.5
                        ${
                          isSpark
                            ? (isSparkMediaTheme ? "bg-white/[0.04] border border-white/10 text-white/90" : "bg-card border border-border/60 text-foreground")
                            : (isSparkMediaTheme ? "bg-purple-600/25 border border-purple-500/35 text-white" : "bg-accent/15 border border-accent/30 text-foreground")
                        }
                      `}
                    >
                      {v16Root&&isSpark&&<b className="v16-agent-name">Super Spark</b>}
                      {msg.isStreaming && msg.text === "Thinking…" ? (
                        <div role="status" className="flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-accent-foreground animate-spin" aria-hidden="true" />
                          <span>{sparkState.thinkingState ? formatExecutiveThinkingStep(sparkState.thinkingState.step) : "Thinking…"}</span>
                        </div>
                      ) : (isSpark&&decodeConnectCard(msg.text)?<SparkConnectInlineCard payload={decodeConnectCard(msg.text)!} brandId={sparkState.brand?.id} userId={auth.currentUser?.id||auth.session?.user?.id} onCollapse={receipt=>{if(msg.id)updateChatMessage(msg.id,receipt,false);}}/>:isSpark&&decodePublishingCard(msg.text)?<SparkPublishingInlineCard payload={decodePublishingCard(msg.text)!} onCollapse={receipt=>{if(msg.id)updateChatMessage(msg.id,receipt,false);}}/>:isSpark&&decodeGenerationCard(msg.text)?<SparkGenerationInlineCard payload={decodeGenerationCard(msg.text)!} userId={auth.currentUser?.id||auth.session?.user?.id} onCollapse={receipt=>{if(msg.id)updateChatMessage(msg.id,receipt,false);}} onUpdate={next=>{if(msg.id)updateChatMessage(msg.id,encodeGenerationCard(next),false);}}/>:isSpark&&decodeSettingsCard(msg.text)?<SparkSettingsInlineCard payload={decodeSettingsCard(msg.text)!} onPrompt={prompt=>void executeNaturalLanguageCommand(prompt)} onCollapse={receipt=>{if(msg.id)collapseSettingsCardMessage(msg.id,decodeSettingsCard(msg.text),receipt);}} onExpand={()=>{if(msg.id)expandSettingsCardMessage(msg.id,decodeSettingsCard(msg.text));}}/>:v16Root&&isSpark&&v16SnapshotKind(msg.text)&&isV16CardCollapsed(msg.text)?<section className="v16-inline-insight" aria-label={v16CardTitle(msg.text)}><header><div><b>{v16CardTitle(msg.text)}</b><small>{V16_CARD_CLOSED_RECEIPT}</small></div></header><div className="v16-inline-actions"><button style={{minHeight:44}} onClick={()=>{if(msg.id)for(const u of showV16CardUpdates(messagesRef.current,msg.id,t=>Boolean(v16SnapshotKind(t))))updateChatMessage(u.id,u.receipt,false);}}>Show</button></div></section>:v16Root&&isSpark&&v16SnapshotKind(msg.text)?<SparkV16InlineCard kind={v16SnapshotKind(msg.text)!} text={expandV16CardText(msg.text)} onPrompt={prompt=>v16ReadOnlyIntent(prompt)?void executeNaturalLanguageCommand(prompt):setInputText(prompt)} onGallery={()=>{setMuseSettings(null);setMuseGallery(true);}}/>:<div aria-busy={msg.isStreaming || undefined}><FormattedText content={msg.text} /></div>)}

                      {isSpark&&!msg.isStreaming&&!decodeSettingsCard(msg.text)&&!decodeGenerationCard(msg.text)&&!decodePublishingCard(msg.text)&&!decodeConnectCard(msg.text)&&<SparkInlinePreviews previews={extractInlinePreviews(msg.text,[msg.media?.imageUrl,msg.media?.videoUrl,msg.media?.audioUrl,msg.media?.url].filter(Boolean) as string[])}/>}
                      {v16Root&&onboardingEntry&&isSpark&&idx===messages.length-1&&msg.text===V16_SETUP_QUESTION&&<div className="v16-setup-chips">{V16_SETUP_OPTIONS.map(([label,prompt])=><button key={label} type="button" disabled={!setupReady||setupSaving||isSending} onClick={()=>{if(needsConsent){setInputText(prompt);setLegalOpen(true);}else void executeNaturalLanguageCommand(prompt);}}>{label}</button>)}</div>}
                      {!msg.isStreaming && msg.persistenceStatus && msg.persistenceStatus !== "saved" && <div className="text-[10px] text-muted-foreground">
                        {msg.persistenceStatus === "pending" ? "Saving…" : msg.persistenceStatus === "legacy" ? "Legacy local history" : "Only on this device · not confirmed saved"}
                        {msg.persistenceStatus === "local_only" && msg.id && /^[0-9a-f-]{36}$/i.test(msg.id) && sparkState.retryChatMessage && <button className="ml-2 underline" onClick={()=>sparkState.retryChatMessage?.(msg.id!)}>Retry save</button>}
                      </div>}
                      {/* Live Department Swarm Execution Pipeline Widget */}
                      {msg.swarmSteps && msg.swarmSteps.length > 0 && (
                        <DepartmentActivity
                          steps={msg.swarmSteps}
                          activeDepartment={msg.activeDepartment || "Executive Director"}
                          currentStageIndex={msg.swarmSteps.filter((s) => s.status === "completed").length}
                        />
                      )}

                      {/* Interactive Media Card Attachment */}
                      {msg.media && !needsConsent && (
                        (museCompact||v16Root)&&liveCard?.screenplayOnly?<ApprovedScreenplayDraftCard key={liveCard.production.id} view={liveCard}
                          receiptSaved={chatScope.status==="ready"&&msg.persistenceStatus==="saved"}
                          onRevise={prompt=>{setInputText(prompt);setMuseActions(false);}}/>:
                        <div className="spark-muse-inline-card relative mt-2.5 rounded-xl border border-border/80 bg-background/60 backdrop-blur-md p-4 space-y-3.5 overflow-hidden shadow-md">
                          {loadingCardId === msg.media.id && (
                            <div className="absolute inset-0 bg-background/90 z-30 flex flex-col items-center justify-center gap-2">
                              <Loader2 className="w-6 h-6 text-accent-foreground animate-spin" />
                              <span className="text-[10px] font-bold text-accent-foreground uppercase tracking-widest animate-pulse">
                                Executing executive action...
                              </span>
                            </div>
                          )}

                          {/* Top Header Row */}
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2 min-w-0">
                              {msg.media.type === "production_status" && <Film className="w-4 h-4 text-purple-400 shrink-0" />}
                              {msg.media.type === "character_image" && <User className="w-4 h-4 text-cyan-400 shrink-0" />}
                              {msg.media.type === "voice_audio" && <Volume2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                              {msg.media.type === "research_source" && <Search className="w-4 h-4 text-amber-400 shrink-0" />}
                              {msg.media.type === "settings" && <Sliders className="w-4 h-4 text-purple-400 shrink-0" />}
                              {msg.media.type === "workspace" && <Layers className="w-4 h-4 text-indigo-400 shrink-0" />}
                              {msg.media.type === "account_status" && <Radio className="w-4 h-4 text-sky-400 shrink-0" />}
                              {msg.media.type === "memory_saved" && <Bookmark className="w-4 h-4 text-purple-400 shrink-0" />}
                              <h4 className="text-xs font-semibold truncate text-foreground leading-snug">{msg.media.title}</h4>
                            </div>

                            <span
                              className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-sm border shrink-0 ${
                                displayStatus === "Approved" || displayStatus === "Connected" || displayStatus === "Active" || displayStatus === "Synced" || displayStatus === "Enabled"
                                  ? "bg-success/10 text-success border-success/20"
                                  : displayStatus === "Needs Edit" || displayStatus === "Cancelled" || displayStatus === "Disconnected" || displayStatus === "Disabled" || displayStatus === "Failed"
                                  ? "bg-destructive/10 text-destructive border-destructive/20"
                                  : "bg-warning/10 text-warning border-warning/20"
                              }`}
                            >
                              {displayStatus}
                            </span>
                          </div>

                          {/* Live production / storyboard / video cards use exact workspace records. */}
                          {productionMedia && <ChatProductionMedia view={liveCard}/>}

                          {/* 3. Character Image Card */}
                          {msg.media.type === "character_image" && (
                            <div className="space-y-2.5">
                              {safeChatMediaUrl(msg.media.imageUrl,"image") && (
                                <div className="spark-muse-native-image relative rounded-lg overflow-hidden border border-purple-500/30 aspect-square max-h-56 mx-auto bg-black/40 flex items-center justify-center">
                                  <img src={safeChatMediaUrl(msg.media.imageUrl,"image")} alt={msg.media.title} className="w-full h-full object-contain" loading="lazy" />
                                </div>
                              )}
                              {msg.media.traitBadges && msg.media.traitBadges.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {msg.media.traitBadges.map((t, idx) => (
                                    <span key={idx} className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-300 border border-purple-500/30">
                                      {t}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {/* 4. Voice Audio Card */}
                          {msg.media.type === "voice_audio" && (
                            <div className="space-y-2 bg-background/50 rounded-lg p-3 border border-border/40">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-foreground">{msg.media.voiceName || "Executive Voice Profile"}</span>
                                <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded">ElevenLabs Neural</span>
                              </div>
                              {safeChatMediaUrl(msg.media.audioUrl,"audio") && (
                                <audio controls src={safeChatMediaUrl(msg.media.audioUrl,"audio")} className="w-full h-8" />
                              )}
                            </div>
                          )}

                          {/* 5. Research Source Card */}
                          {msg.media.type === "research_source" && (
                            <div className="space-y-1.5 bg-background/50 rounded-lg p-3 border border-border/40 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-foreground">{msg.media.platform || "Web Source"}</span>
                                <span className="font-mono text-cyan-300 text-[11px]">{normalizeHandle(msg.media.handle || msg.media.title)}</span>
                              </div>
                              {msg.media.url && (
                                <a href={msg.media.url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-muted-foreground hover:text-foreground truncate flex items-center gap-1">
                                  <ExternalLink className="w-3 h-3 shrink-0" /> {msg.media.url}
                                </a>
                              )}
                            </div>
                          )}

                          {/* 6. Settings Card */}
                          {msg.media.type === "settings" && (
                            <div className="space-y-2 bg-background/50 rounded-lg p-3 border border-border/40 text-xs">
                              {msg.media.settingsPayload?.summaryText && <p className="text-xs text-foreground">{msg.media.settingsPayload.summaryText}</p>}
                              <div className="grid grid-cols-2 gap-2 text-[11px]">
                                <div>
                                  <span className="text-muted-foreground uppercase text-[9px] block">Brand Name</span>
                                  <span className="font-semibold text-foreground">{brand?.name || "SPARK Brand"}</span>
                                </div>
                                <div>
                                  <span className="text-muted-foreground uppercase text-[9px] block">Target Length</span>
                                  <span className="font-semibold text-foreground">
                                    {typeof formatSettings?.targetDurationSec==="number"?`${formatSettings.targetDurationSec}s`:"Unavailable"}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-muted-foreground uppercase text-[9px] block">Clip Engine</span>
                                  <span className="font-semibold text-foreground capitalize">{formatSettings?.preferredVideoProvider || "Unavailable"}</span>
                                </div>
                                <div>
                                  <span className="text-muted-foreground uppercase text-[9px] block">Aspect Strategy</span>
                                  <span className="font-semibold text-foreground uppercase">{formatSettings?.aspectMode || "Unavailable"}</span>
                                </div>
                              </div>
                              {typeof formatSettings?.targetDurationSec==="number" && formatSettings?.preferredVideoProvider && (() => {
                                const plan = deriveVideoProductionPlanMetrics({
                                  targetDurationSec: formatSettings.targetDurationSec,
                                  preferredVideoProvider: formatSettings.preferredVideoProvider,
                                });
                                return (
                                  <p className="text-[10px] font-mono text-purple-300 pt-1 border-t border-border/40">
                                    🎯 {plan.summaryText}
                                  </p>
                                );
                              })()}
                            </div>
                          )}

                          {/* 7. Workspaces Card */}
                          {msg.media.type === "workspace" && (
                            <div className="space-y-2">
                              <div className="space-y-1.5">
                                {(auth.brands || []).map((b) => {
                                  const isActive = b.id === (brand?.id || auth.brand?.id);
                                  return (
                                    <div
                                      key={b.id}
                                      className={`flex items-center justify-between p-2 rounded-lg border text-xs ${
                                        isActive ? "bg-purple-600/20 border-purple-500/50 text-white" : "bg-background/40 border-border/40"
                                      }`}
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        {isActive ? <Check className="w-3.5 h-3.5 text-purple-300 shrink-0" /> : <Layers className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
                                        <span className="font-semibold truncate">{b.name}</span>
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        {!isActive && (
                                          <button
                                            onClick={() => handleActionSwitchWorkspace(b.id, b.name)}
                                            className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
                                          >
                                            Switch
                                          </button>
                                        )}
                                        {b.id !== "default" && (
                                          <button
                                            onClick={() => setConfirmAction({ cardId: msg.media!.id, type: "delete_workspace", payload: { brandId: b.id, brandName: b.name } })}
                                            title="Delete workspace"
                                            className="p-1 rounded text-muted-foreground/50 hover:text-destructive hover:bg-destructive/10 transition-all cursor-pointer"
                                          >
                                            <Trash2 className="w-3 h-3" />
                                          </button>
                                        )}
                                        {isActive && <span className="text-[9px] font-mono text-purple-300 font-bold uppercase">Active</span>}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Account status is current, not an assistant claim. */}
                          {msg.media.type === "account_status" && (
                            <div className="space-y-1.5 bg-background/50 rounded-lg p-3 border border-border/40 text-xs">
                              {chatScope.status!=="ready"||chatScope.loadedBrandId!==chatScope.brandId ? <p className="text-muted-foreground">Connection status is unavailable until the workspace has loaded.</p> :
                              ["youtube","x","tiktok","instagram"].map(platKey=>{
                                const acc=accounts.find((a:any)=>normalizePlatformKey(String(a.platform||""))===platKey);
                                const status=String(acc?.status||"").toLowerCase().replace(/[^a-z]/g,"");
                                const connected=status==="connected";
                                const needsReconnect=status==="needsreconnect";
                                return <div key={platKey} className="flex flex-wrap gap-2 items-center justify-between text-[11px] py-1.5 border-b border-border/20 last:border-0">
                                  <span className="capitalize font-semibold text-foreground">{platKey==="x"?"Twitter/X":platKey}</span>
                                  <span className={connected?"text-success font-medium":"text-muted-foreground"}>{connected?`Connected${acc?.handle?` (${normalizeHandle(acc.handle)})`:""}`:needsReconnect?"Reconnect required":status==="disconnected"||!acc?"Not connected":"Unverified"}</span>
                                  {platKey==="youtube"&&!connected&&<button onClick={()=>handleConnectPlatform("youtube")} className="py-1.5 px-2 rounded-md bg-secondary text-foreground text-[11px] font-semibold">{needsReconnect?"Reconnect":"Connect"}</button>}
                                </div>;
                              })}
                              <button onClick={()=>{sparkState.refreshWorkspace?.();setConnectionNotice("Refresh requested. Status above reflects the loaded workspace record.");}} className="py-1.5 px-2 rounded-md bg-secondary text-foreground font-semibold text-[11px]">Refresh connections</button>
                              {connectionNotice&&<p role="status" className="text-[11px] text-muted-foreground">{connectionNotice}</p>}
                            </div>
                          )}

                          {/* 9. Memory Saved Card */}
                          {msg.media.type === "memory_saved" && (
                            <div className="space-y-1 bg-background/50 rounded-lg p-3 border border-border/40 text-xs">
                              <span className="text-[9px] font-bold uppercase tracking-wider text-purple-400 block">{msg.media.category || "Strategy"} Rule</span>
                              <p className="italic text-foreground/90 leading-snug">"{msg.media.rule || msg.media.concept || msg.media.title}"</p>
                            </div>
                          )}

                          {/* Concept & Meta Fallback Text */}
                          {msg.media.concept && msg.media.type !== "memory_saved" && (
                            <div className="text-[11px] leading-relaxed text-muted-foreground bg-input-background/40 border border-border/40 rounded-lg p-2.5">
                              <p className="font-bold text-[9px] text-foreground/80 uppercase tracking-wider mb-1">Concept Hook & Story</p>
                              <p className="italic">"{msg.media.concept}"</p>
                            </div>
                          )}

                          {msg.media.meta && !productionMedia && (
                            <p className="text-[10px] text-muted-foreground/85 font-medium">{msg.media.meta}</p>
                          )}

                          {/* Inline Confirmation Prompt Panel */}
                          {confirmAction && confirmAction.cardId === cardKey && (
                            <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 space-y-2 text-xs">
                              <div className="flex items-center gap-1.5 text-destructive font-semibold">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                {confirmAction.type === "cancel" && "Confirm cancelling generation?"}
                                {confirmAction.type === "regenerate" && "Confirm rendering again? This uses the configured provider and may consume credits."}
                                {confirmAction.type === "approve" && "Approve this exact review-ready master? Publishing still follows your existing approval and scheduling rules."}
                                {confirmAction.type === "replace_character" && `Replace "${character?.name || "current character"}" design across workspace?`}
                                {confirmAction.type === "set_voice" && `Set "${confirmAction.payload?.voiceName}" as default brand narrator?`}
                                {confirmAction.type === "remove_source" && "Remove research source?"}
                                {confirmAction.type === "delete_memory" && "Delete memory rule from bank?"}
                                {confirmAction.type === "delete_workspace" && `Permanently delete workspace "${confirmAction.payload?.brandName}" and all associated assets? Cannot undo.`}
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => {
                                    if (confirmAction.type === "cancel") handleActionCancel(msg.media!);
                                    else if (confirmAction.type === "regenerate") void handleActionRegenerate(msg.media!);
                                    else if (confirmAction.type === "approve") handleActionApprove(msg.media!);
                                    else if (confirmAction.type === "replace_character") handleActionReplaceCharacter(msg.media!.imageUrl || "", msg.media!.traitBadges);
                                    else if (confirmAction.type === "set_voice") handleActionSetBrandVoice(confirmAction.payload?.voiceName, confirmAction.payload?.voiceId);
                                    else if (confirmAction.type === "remove_source") handleActionRemoveResearchSource(msg.media!.id);
                                    else if (confirmAction.type === "delete_memory") handleActionRemoveMemory(msg.media!.id);
                                    else if (confirmAction.type === "delete_workspace") handleActionDeleteWorkspace(confirmAction.payload?.brandId, confirmAction.payload?.brandName);
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-destructive hover:bg-destructive/90 text-white font-semibold text-xs active:scale-95 transition-all cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  onClick={() => setConfirmAction(null)}
                                  className="px-3 py-1.5 rounded-lg bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground text-xs active:scale-95 transition-all cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Interactive Action Buttons */}
                          {(!confirmAction || confirmAction.cardId !== cardKey) && (
                            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border/30 z-20">
                              {/* Exact production actions: no inferred target, no automatic publish. */}
                              {productionMedia && liveCard && <>
                                {liveCard.canCancel && <button onClick={()=>setConfirmAction({cardId:cardKey!,type:"cancel"})} className="py-2 px-3 rounded-lg bg-destructive/15 hover:bg-destructive/25 text-destructive border border-destructive/30 text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer">Cancel</button>}
                                {liveCard.canApprove && <button onClick={()=>setConfirmAction({cardId:cardKey!,type:"approve"})} className="flex-1 py-2 rounded-lg bg-success hover:bg-success/90 text-white text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer">Approve</button>}
                                {liveCard.canRequestEdit && <button onClick={()=>handleActionRequestEdit(msg.media!)} className="flex-1 py-2 rounded-lg bg-destructive hover:bg-destructive/90 text-white text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer">Request Edit</button>}
                                {liveCard.canRegenerate && ProductionGenerationGuard.isEnabled(chatScope.brandId) && <button onClick={()=>setConfirmAction({cardId:cardKey!,type:"regenerate"})} className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/90 text-foreground text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer">{liveCard.production.status==="Drafting"?"Generate":"Regenerate"}</button>}
                                {!v16Root&&externalNavigate&&!liveCard.screenplayOnly&&<button onClick={()=>{openProductionReviewDetail(onNavigate,liveCard.production.id);onClose()}} className="flex-1 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer">Open Review</button>}
                              </>}

                              {/* Character Image Actions */}
                              {msg.media.type === "character_image" && safeChatMediaUrl(msg.media.imageUrl,"image") && msg.media.status === "Generated" && (
                                <>
                                  <button
                                    onClick={() => setConfirmAction({ cardId: msg.media!.id, type: "replace_character" })}
                                    className="flex-1 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    Replace Character
                                  </button>
                                  <button
                                    onClick={() => {
                                      onNavigate?.("/my-spark");
                                      onClose();
                                    }}
                                    className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    Open My Spark
                                  </button>
                                </>
                              )}

                              {/* Voice Audio Actions */}
                              {msg.media.type === "voice_audio" && (
                                <>
                                  <button
                                    onClick={() => setConfirmAction({ cardId: msg.media!.id, type: "set_voice", payload: { voiceName: msg.media!.voiceName, voiceId: msg.media!.voiceId } })}
                                    className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    Set Default Voice
                                  </button>
                                  <button
                                    onClick={() => {
                                      onNavigate?.("/my-spark");
                                      onClose();
                                    }}
                                    className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    Open My Spark
                                  </button>
                                </>
                              )}

                              {/* Research Source Actions */}
                              {msg.media.type === "research_source" && (
                                <>
                                  <button
                                    onClick={() => {
                                      if (msg.media?.id && chatScope.status==="ready" && chatScope.loadedBrandId===chatScope.brandId && researchSources.some((s:any)=>s.id===msg.media!.id)) syncResearchSource?.(msg.media.id);
                                      else addActionNotice("This source is not verified in the active workspace.");
                                    }}
                                    className="flex-1 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    Sync Now
                                  </button>
                                  <button
                                    onClick={() => setConfirmAction({ cardId: msg.media!.id, type: "remove_source" })}
                                    className="px-3 py-2 rounded-lg bg-destructive/15 hover:bg-destructive/25 text-destructive border border-destructive/30 text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                  <button
                                    onClick={() => {
                                      onNavigate?.("/my-spark");
                                      onClose();
                                    }}
                                    className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    My Spark
                                  </button>
                                </>
                              )}

                              {/* Settings Actions */}
                              {msg.media.type === "settings" && (
                                <>
                                  <button
                                    onClick={() => {
                                      onNavigate?.("/my-spark");
                                      onClose();
                                    }}
                                    className="flex-1 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    Open My Spark
                                  </button>
                                  <button
                                    onClick={() => {
                                      onNavigate?.("/more/ai-preferences");
                                      onClose();
                                    }}
                                    className="flex-1 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    AI Preferences
                                  </button>
                                </>
                              )}

                              {/* Workspace Actions */}
                              {msg.media.type === "workspace" && (
                                <>
                                  <button
                                    onClick={() => {
                                      auth.openCreateWorkspaceModal?.();
                                      onClose();
                                    }}
                                    className="flex-1 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer flex items-center justify-center gap-1.5"
                                  >
                                    <Plus className="w-3.5 h-3.5" /> New Workspace
                                  </button>
                                  <button
                                    onClick={() => {
                                      onNavigate?.("/my-spark");
                                      onClose();
                                    }}
                                    className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    My Spark
                                  </button>
                                </>
                              )}

                              {/* Account Diagnostics Actions */}
                              {msg.media.type === "account_status" && (
                                <>
                                  <button
                                    onClick={() => {
                                      onNavigate?.("/more/accounts");
                                      onClose();
                                    }}
                                    className="flex-1 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    Manage Outlets
                                  </button>
                                  <button
                                    onClick={() => {
                                      onNavigate?.("/analytics");
                                      onClose();
                                    }}
                                    className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    Analytics
                                  </button>
                                </>
                              )}

                              {/* Memory Saved Actions */}
                              {msg.media.type === "memory_saved" && (
                                <>
                                  <button
                                    onClick={() => handleActionTogglePinMemory(msg.media!.id)}
                                    className="flex-1 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer flex items-center justify-center gap-1.5"
                                  >
                                    <Pin className="w-3 h-3" /> {memoryItems.find((m:any)=>m.id===msg.media!.id)?.pinned ? "Unpin" : "Pin Rule"}
                                  </button>
                                  <button
                                    onClick={() => setConfirmAction({ cardId: msg.media!.id, type: "delete_memory" })}
                                    className="px-3 py-2 rounded-lg bg-destructive/15 hover:bg-destructive/25 text-destructive border border-destructive/30 text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    Delete
                                  </button>
                                  <button
                                    onClick={() => {
                                      onNavigate?.("/more/memory");
                                      onClose();
                                    }}
                                    className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                  >
                                    Memory Bank
                                  </button>
                                </>
                              )}

                              {/* Opportunity Actions */}
                              {msg.media.type === "opportunity" && (
                                <button
                                  onClick={() => handleActionCreateFromSpark(msg.media!.id)}
                                  className="w-full py-2.5 rounded-lg bg-accent text-accent-foreground text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
                                >
                                  Initialize Production Storyboard
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <span className={`${v16Root?"v16-message-time ":""}spark-muse-desktop-only block text-[10px] text-muted-foreground mt-1 text-right leading-none`}>
                        {msg.timestamp instanceof Date
                          ? msg.timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                          : new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>

                    {!isSpark && !v16Root && (
                      <div className="spark-muse-thread-avatar w-9 h-9 shrink-0 rounded-xl bg-foreground/10 border border-foreground/20 text-foreground flex items-center justify-center shadow-md">
                        <User className="w-4 h-4" />
                      </div>
                    )}
                  </motion.div>
                );
              })}



                  </div>
              )}

              {((!v16Root&&setupVisible)||needsConsent||Boolean(setupError)||(setupVisible&&sparkState.workspaceLoad?.status==="error")) && <section aria-label="Workspace setup" className="rounded-2xl border border-border/60 bg-card/40 p-4 space-y-3 text-sm">
                <p className="font-semibold">Workspace setup</p>
                {setupError && <p role="alert" className="text-xs text-amber-400">{setupError}</p>}
                {sparkState.workspaceLoad?.status==="error" && <div role="alert" className="text-xs text-amber-400">Workspace setup could not load. No changes are confirmed. <button type="button" className="underline" onClick={()=>sparkState.refreshWorkspace()}>Retry</button></div>}
                {needsConsent ? <><p className="text-xs text-muted-foreground">Review the existing agreements before setting up your workspace or using production tools.</p><button type="button" disabled={!setupReady||setupSaving} onClick={()=>setLegalOpen(true)} className="px-3 py-2 rounded-lg bg-purple-600 text-white disabled:opacity-50">Review agreements</button></> : !v16Root ? <>
                  <p className="text-xs text-muted-foreground">Tell Spark your workspace name and what you want to create, or defer optional setup.</p>
                  <div className="flex flex-wrap gap-2">{SPARK_USE_CASES.map(item=><button key={item.id} type="button" onClick={()=>executeNaturalLanguageCommand("I want to create "+item.label)} disabled={setupSaving} className="px-3 py-2 rounded-lg bg-secondary text-xs">{item.label}</button>)}</div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={()=>setSetupStudio("character")} disabled={!setupReady} className="px-3 py-2 rounded-lg bg-secondary text-xs">Character</button>
                    <button type="button" onClick={()=>setSetupStudio("voice")} disabled={!setupReady} className="px-3 py-2 rounded-lg bg-secondary text-xs">Voice</button>
                    <button type="button" onClick={()=>executeNaturalLanguageCommand("Skip setup")} disabled={setupSaving||!setupReady} className="px-3 py-2 rounded-lg bg-secondary text-xs">Skip for now</button>
                    <button type="button" onClick={()=>executeNaturalLanguageCommand("Finish setup")} disabled={setupSaving||!setupReady} className="px-3 py-2 rounded-lg bg-purple-600 text-white text-xs">Finish setup</button>
                  </div>
                </> : null}
              </section>}
              {setupIsOutstanding && setupReminderVisible && <div role="note" className="flex items-center gap-3 rounded-2xl border border-purple-400/15 bg-purple-500/[0.05] px-4 py-3 text-[13px]">
                <span aria-hidden="true" className="text-purple-300">✦</span>
                <p className="flex-1 text-muted-foreground leading-snug">{SETUP_REMINDER_TEXT}</p>
                <button type="button" disabled={setupSaving||isSending} onClick={()=>{setSetupReminderVisible(false);setSetupFlowOpen(true);speakInstantReply(SETUP_REMINDER_SPOKEN);}} className="shrink-0 px-3.5 py-2 rounded-full bg-purple-600 text-white text-xs font-semibold disabled:opacity-50">Start setup</button>
                <button type="button" aria-label="Dismiss setup reminder" onClick={()=>setSetupReminderVisible(false)} className="shrink-0 text-muted-foreground px-1">×</button>
              </div>}
              {setupFlowOpen && !auth.isOnboardingComplete && <section aria-label="Spark setup" className="w-full">
                <BrandGenesisFlow inline mode="first_user"
                  onCancel={()=>{setSetupFlowOpen(false);addChatMessage({sender:"spark",text:"Paused — your setup is saved where you left off. Tap Start setup whenever you're ready and we'll continue from there.",timestamp:new Date()});}}
                  onComplete={async()=>{setSetupFlowOpen(false);setLegalAccepted(true);setSetupVisible(false);try{if(setupBrandId)await auth.markOnboardingComplete(setupBrandId,true);}catch{setSetupError("Setup saved, but completion could not be verified. Tap Start setup to resume and finish.");}await auth.refreshBrands();void sparkState.refreshWorkspace();const done="Your Spark is set up. Now tell me what we're making first, and I'll run it for you.";addChatMessage({sender:"spark",text:done,timestamp:new Date()});speakInstantReply(done);}} />
              </section>}
              <div ref={messagesEndRef} />
            </div>
          </main>

          {/* Input Bar Area with Quick Actions */}
          <footer data-actions-open={museActions}
            className={`spark-muse-composer px-4 sm:px-6 pt-3 space-y-3 shrink-0 z-30 ${isSparkMediaTheme ? "bg-[#0B0F17]/95 border-t border-white/10 backdrop-blur-md" : "border-t border-border/50 bg-card/95 backdrop-blur-md"}`}
            style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom, 16px))", display: v16Root&&vision&&!museGallery ? "none" : undefined }} aria-hidden={v16Root&&vision&&!museGallery||undefined}
          >
                        {/* Quick Actions Pills */}
            <div className="spark-muse-quick-actions max-w-3xl mx-auto flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
              <button
                onClick={() => executeNaturalLanguageCommand("Create Vertical Short")}
                disabled={isSending}
                className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-all whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${isSparkMediaTheme ? "bg-purple-600/25 border-purple-500/40 text-purple-200 hover:bg-purple-600/40" : "bg-accent/15 border-accent/30 text-foreground hover:bg-accent/25"}`}
              >
                <Sparkles className="w-3.5 h-3.5 text-purple-300" />
                Create Vertical Short
              </button>
              <button
                onClick={() => executeNaturalLanguageCommand("Scan Market Trends")}
                disabled={isSending}
                className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-all whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${isSparkMediaTheme ? "bg-white/[0.04] border-white/10 text-white/70 hover:text-white" : "bg-card border border-border text-muted-foreground hover:text-foreground"}`}
              >
                <Sparkles className="w-3.5 h-3.5 text-destructive" />
                Scan Market Trends
              </button>
              <button
                onClick={() => executeNaturalLanguageCommand("Review Pending Cuts")}
                disabled={isSending}
                className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-all whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${isSparkMediaTheme ? "bg-white/[0.04] border-white/10 text-white/70 hover:text-white" : "bg-card border border-border text-muted-foreground hover:text-foreground"}`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-warning" />
                Review Pending Cuts
              </button>
            </div>

            {attachmentNotice&&v16Root&&<p role="status" className="text-xs text-muted-foreground">{attachmentNotice}</p>}
            {navNotice&&v16Root&&<p role="status" className="text-xs text-muted-foreground">{navNotice}</p>}
            {v16Root&&<input ref={attachmentInput} type="file" hidden aria-label="Choose a private reference" onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value="";if(file)void uploadChatReference(file);}}/>}
            {museActions&&<div className={`${v16Root?"flex":"spark-muse-mobile-only"} flex-col gap-2 text-xs text-muted-foreground`}>
              {v16Root?<button type="button" className="text-left text-accent-foreground underline" disabled={attachmentBusy||needsConsent||!setupReady||!activeSessionId||sparkState.conversationHistoryStatus!=="ready"} onClick={()=>attachmentInput.current?.click()}>Upload reference to private Library</button>:<button type="button" className="text-left text-accent-foreground underline" disabled={needsConsent||!setupReady} onClick={()=>openMuseSettings("library")}>Open Library to upload a reference</button>}
              <p>Files are saved to your Library. Direct AI reading of file contents is not connected yet.</p>
            </div>}
            <div className="spark-muse-compose-pill max-w-3xl mx-auto flex items-center gap-3">
              <button type="button" aria-label="Add attachments or actions" aria-expanded={museActions} disabled={needsConsent} className={`${v16Root?"flex":"spark-muse-mobile-only"} spark-muse-compose-action`} onClick={()=>setMuseActions(!museActions)}><Plus size={20}/></button>
              <div className={`spark-muse-compose-input relative flex-1 flex items-center rounded-2xl overflow-hidden transition-all duration-300 ${isSparkMediaTheme ? "bg-white/[0.05] border border-white/15 focus-within:border-purple-500/60" : "bg-input-background border border-border focus-within:border-accent/50"}`}>
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={handleKeyDown}
                  aria-label="Message Super Spark"
                  placeholder={
                    status === "error"
                      ? "Voice unavailable."
                      : isRecording
                      ? "Listening to your voice..."
                      : (museCompact||v16Root) ? "Message Super Spark…" : "Ask Super Spark to play a video, approve drafts, or initialize options..."
                  }
                  disabled={isRecording}
                  className="w-full bg-transparent px-4 sm:px-5 py-3.5 sm:py-4 text-sm outline-none border-none placeholder:text-muted-foreground/60 disabled:opacity-50"
                />

                {isRecording && (
                  <div className="absolute inset-0 bg-accent/5 flex items-center justify-center gap-1.5 pointer-events-none animate-pulse">
                    <AudioLines className="w-5 h-5 text-accent-foreground" />
                    <span className="text-xs text-accent-foreground font-medium uppercase tracking-widest animate-pulse">
                      Recording Voice Note...
                    </span>
                  </div>
                )}
              </div>

              <button
                onClick={toggleVoiceMode}
                disabled={needsConsent}
                className={`
                  spark-muse-compose-action relative p-3.5 sm:p-4 rounded-2xl border transition-all duration-300 active:scale-95 overflow-hidden shrink-0 cursor-pointer
                  ${
                    isVoiceModeOpen || isRecording
                      ? "bg-purple-500/20 border-purple-500/50 text-purple-300 shadow-md shadow-purple-900/20"
                      : (isSparkMediaTheme ? "bg-white/[0.05] border-white/15 text-white/70 hover:text-white" : "bg-input-background border-border text-muted-foreground hover:text-foreground")
                  }
                `}
                title={isVoiceModeOpen ? "Exit Voice Mode" : "Open Super Spark Voice Mode"}
              >
                {isRecording && <span className="absolute inset-0 bg-purple-500/20 animate-ping rounded-2xl" />}
                <Mic className="w-5 h-5 relative" />
              </button>

              <button
                onClick={handleSendMessage}
                data-has-text={Boolean(inputText.trim())}
                aria-label="Send message"
                disabled={isRecording || isSending}
                className={`spark-muse-compose-action spark-muse-send p-3.5 sm:p-4 rounded-2xl transition-all duration-300 active:scale-95 disabled:opacity-50 shrink-0 cursor-pointer shadow-md ${isSparkMediaTheme ? "bg-purple-600 hover:bg-purple-500 text-white" : "bg-foreground text-background hover:bg-foreground/90 shadow-black/25"}`}
              >
                {v16Root?<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>:<Send className="w-5 h-5" />}
              </button>
            </div>
          </footer>
          <div className="spark-muse-nav spark-muse-mobile-only">{v16Root?<SparkV16Navigation path={pathForVision(vision)} onNavigate={navV16} blocked={needsConsent||!setupReady}/>:<ApprovedMobileChatNav disabled={needsConsent} onOpenPage={openMuseSettings} onChat={()=>setMuseSettings(null)}/>}</div>
          {v16Root&&vision&&!museGallery&&<div className="vision-overlay" role="region" aria-label={vision}><SparkVisionScreens surface={vision} onSurface={setVision} onClose={()=>setVision(null)} onOpenStudio={()=>setMuseGallery(true)} onDiscuss={title=>{setVision(null);setInputText(`Let’s revise ${title}: `);}} onReview={()=>{setVision(null);setMuseSettings("production");}} onLibrary={()=>{setVision(null);setMuseSettings("library");}} onOpenMenu={()=>setIsMobileDrawerOpen(true)}/></div>}
          {v16Root&&museGallery&&<div className="v16-gallery-overlay" role="dialog" aria-modal="true" aria-label="Gallery"><SparkV16Studio onNavigate={onNavigate} onClose={()=>setMuseGallery(false)} onDiscuss={(_id,title)=>{setMuseGallery(false);setInputText(`Let’s continue production ${title}.`);}}/></div>}
          {museActivityOpen&&<SparkActivitySheet onClose={()=>setMuseActivityOpen(false)}
            onOpenChat={id=>{if(!needsConsent&&setupReady&&sessions.some((session:ConversationSession)=>session.id===id&&session.brandId===setupBrandId&&session.userId===setupOwner)){if(shouldSilenceVoiceOnSessionSwitch(activeSessionId,id))silenceVoiceForScopeChange();switchSession(id);setMuseActivityOpen(false);}}}
            data={buildActivitySheet({nowLabel:museActivity.label,isSending,thinkingStep:sparkState.thinkingState?.step,
              productions:productions.flatMap((prod:any)=>{const view=resolveCard({type:"production_status",id:prod.id,productionId:prod.id,title:prod.title,status:prod.status} as MessageMedia);return view?[view]:[];}),
              plan:loadPlans()[chatHistoryKey.split(":").slice(0,2).join(":")]||null,
              sessions:sessions.filter((session:ConversationSession)=>session.userId===setupOwner&&session.brandId===setupBrandId),
              activeSessionId,creditBalance:auth.profile?.id===setupOwner?(auth.profile?.credit_balance??null):null})}/>}
          {museSettings&&<ApprovedChatSettingsOverlay notice={museAdvancedNotice} page={museSettings} onClose={()=>setMuseSettings(null)} onOpenPage={setMuseSettings} onNavigate={navigateExisting}
            onResumeSetup={()=>{setMuseSettings(null);setSetupVisible(true);if(v16Root&&!needsConsent)setInputText("Help me set up my workspace");}}
            onDraftPrompt={prompt=>{setMuseSettings(null);setInputText(prompt);}} onExitChat={handleCloseModal}
            consentBlocked={needsConsent} brandApproval={auth.brand?.automation_mode?auth.brand.automation_mode!=="autonomous":auth.brand?.publish_requires_approval}
            onBrandApprovalChange={async next=>{
              // "Ask before posting" is the existing automation authority:
              // autonomous mode is the only mode that may publish without
              // asking (sparkService.updateAutomationMode mapping). Persist
              // all three brand fields, verify the returned row, then sync
              // local state/engine; receipt only on a verified save.
              if(needsConsent||!setupReady||!setupBrandId||auth.brand?.id!==setupBrandId||auth.brand?.owner_id!==setupOwner)return false;
              const mode=next?(auth.brand?.automation_mode==="manual"?"manual":"balanced"):"autonomous";
              try{
                const {updateBrand}=await import("../backend/repositories/brandRepository");
                const res=await updateBrand(setupBrandId,{automation_mode:mode,publish_requires_approval:next,autonomous_publishing_enabled:!next} as any);
                if(res.error||!res.data||res.data.id!==setupBrandId||res.data.automation_mode!==mode||res.data.publish_requires_approval!==next||res.data.autonomous_publishing_enabled===next)return false;
                auth.setBrand(res.data);
                updateAutomationMode(mode as any);
                return true;
              }catch{return false;}
            }}
            historyVerified={sparkState.conversationHistoryStatus==="ready"} readRepliesAloud={readRepliesAloud}
            onReadRepliesAloudChange={enabled=>{if(needsConsent)return;setReadAloud(enabled);}}/>}
        </div>
        {legalOpen && <div className="fixed inset-0 z-[120]"><LegalFlow onComplete={()=>void setupConsent()} onDecline={()=>void auth.signOut()}/></div>}
        {setupStudio==="character" && !needsConsent && <CharacterStudioModal isOpen onClose={()=>setSetupStudio(null)}/>}
        {setupStudio==="voice" && !needsConsent && <VoiceStudioModal isOpen onClose={()=>setSetupStudio(null)}/>}
      </motion.div>}
    </AnimatePresence>
  );
}
