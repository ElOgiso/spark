import type { Account, MemoryItem, Production, ReviewItem, ViralSpark } from "../domain/types";
import type { SparkHomeViewProps } from "./SparkHomeView";
import { resolveCardPlayableVideoUrl } from "../services/production/homeReviewCardMedia";
import { resolveProductionMediaView } from "../services/production/productionMediaLineage";
export interface OriginalHomeProps extends SparkHomeViewProps {
  brandId?: string;
  userDisplayName: string;
  accounts: Account[];
  viralSparks: ViralSpark[];
  memoryItems: MemoryItem[];
  researchSourceCount: number;
  reviews: ReviewItem[];
  onPlay: (videoUrl: string, title: string, productionId: string) => void;
}
export const homeStatus = (p: Production, model: SparkHomeViewProps["model"]): string => {
  if (model.verifiedProductionIds.includes(p.id)) return "Published";
  if (model.scheduled.some(j => j.productionId === p.id)) return "Scheduled";
  if (model.needsAttention.some(x => x.id === p.id)) return "Needs attention";
  if (p.isGeneratingAssets || String(p.status).toLowerCase()==="generating") return "In Production";
  if (model.needsReview.some(x => x.id === p.id)) return "Ready for Review";
  if (model.inProgress.some(x => x.id === p.id)) return "In Production";
  if (String(p.status).toLowerCase() === "published") return "Publication unverified";
  return p.status || "Draft";
};
export function homeSignals(p: OriginalHomeProps) {
  const { model } = p;
  const productions = model.productions;
  const reviewItems = p.reviews.filter(r => productions.some(x => x.id === r.productionId));
  const viralSparks = p.viralSparks.filter(s => s.id && !s.id.startsWith("vs-init-"));
  const connectedAccounts = p.accounts.filter(a => a.status === "connected");
  const liveMemory = p.memoryItems.filter(m => !m.archived);
  const pendingReviews = model.needsReview.filter(p => !p.isGeneratingAssets && String(p.status).toLowerCase()!=="generating");
  const approvedProductions = productions.filter(x => String(x.status).toLowerCase() === "approved");
  const inProd = model.inProgress.length;
  const blockedProductionsCount = model.needsAttention.length;
  const readyCount = pendingReviews.length;
  const approvedCount = approvedProductions.length;
  const scheduledCount = model.scheduled.length;
  const publishedCount = model.verifiedPosts;
  const connectedAccountsCount = new Set(connectedAccounts.map(a=>a.platform.toLowerCase())).size;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" });
  return {productions,reviewItems,viralSparks,connectedAccounts,liveMemory,pendingReviews,approvedProductions,inProd,blockedProductionsCount,readyCount,approvedCount,scheduledCount,publishedCount,connectedAccountsCount,greeting,today,isEmpty: productions.length===0};
}
export interface HomeMediaCard {
  id: string; title: string; sub: string; subtitle: string; kind: "production"|"viral_spark";
  type: "generating_production"|"review_production"|"viral_spark"; badge: string; badgeColor: string;
  productionId?: string; imageUrl?: string; videoUrl?: string; isGenerating?: boolean; stageLabel?: string; percent?: number; score?: number; date?: string;
}
export function homeMediaCards(p: OriginalHomeProps): HomeMediaCard[] {
  const {productions,viralSparks,reviewItems} = homeSignals(p);
  const cards: HomeMediaCard[] = productions.map(prod => {
    const review = reviewItems.find(r=>r.productionId===prod.id);
    const brief = prod.brief || review?.brief;
    const view = resolveProductionMediaView({production:prod,review,brief});
    const imageUrl = view.stillByScene[1] || view.scenes.find(s=>s.imageUrl)?.imageUrl || prod.thumbnailUrl;
    const videoUrl = resolveCardPlayableVideoUrl(prod,{review,brief});
    const state = homeStatus(prod,p.model);
    const isGenerating = Boolean(prod.isGeneratingAssets || String(prod.status).toLowerCase()==="generating");
    const progress=prod.generationProgress;
    const percent=typeof progress?.percent==="number" && Number.isFinite(progress.percent) ? Math.min(100,Math.max(0,progress.percent)) : undefined;
    const stageLabel=progress?.stage || (isGenerating?"Generating":undefined);
    return {id:prod.id,title:prod.title||"Untitled production",sub:state,subtitle:isGenerating?stageLabel+(percent===undefined?"":` · ${percent}%`):videoUrl?"Playable video":state,
      kind:"production",type:isGenerating?"generating_production":"review_production",badge:state.toUpperCase(),badgeColor:isGenerating?"#F018FF":videoUrl?"#22c55e":"#f59e0b",
      productionId:prod.id,imageUrl,videoUrl,isGenerating,stageLabel,percent,date:prod.dateCreated};
  });
  cards.sort((a,b)=>Number(!!b.isGenerating)-Number(!!a.isGenerating)||(Date.parse(b.date||"")||0)-(Date.parse(a.date||"")||0));
  return [...cards,...viralSparks.map(s=>({id:s.id,title:s.title,sub:s.timeWindow||"Opportunity",subtitle:s.platformFit||"Opportunity",kind:"viral_spark" as const,type:"viral_spark" as const,badge:s.timeWindow||"Opportunity",badgeColor:"#f59e0b",score:typeof s.brandFitScore==="number"&&Number.isFinite(s.brandFitScore)?s.brandFitScore:undefined}))].slice(0,8);
}
