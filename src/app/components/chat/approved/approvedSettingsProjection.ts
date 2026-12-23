import type {Production, ReviewItem, PublishJob} from "../../../domain/types";
import {isUuid} from "../../../backend/mappers/workspaceMappers";
import {publishedSparkPosts,normalizeSocialPlatform} from "../../../domain/sparkExperience";
import {resolveChatProductionCard} from "../../../services/production/ui/chatProductionCard";

export function hubWorkspaceReady(input:{ownerId?:string;brandId?:string;brandOwnerId?:string;loadedBrandId?:string|null;status?:string;access?:string;authenticated?:boolean}) {
  return Boolean(input.authenticated && input.ownerId && isUuid(input.brandId||"") && input.brandOwnerId===input.ownerId && input.loadedBrandId===input.brandId && input.status==="ready" && input.access==="active");
}
export function projectHubProduction(brandId:string,ready:boolean,productions:Production[],reviews:ReviewItem[],jobs:PublishJob[]) {
  // The existing hydrated workspace is authoritative; reject explicit foreign rows and malformed IDs.
  const owned=ready?productions.filter(p=>isUuid(p.id)&&(!p.brandId||p.brandId===brandId)):[];
  const ids=new Set(owned.map(p=>p.id));
  const scopedReviews=reviews.filter(r=>ids.has(r.productionId));
  const scopedJobs=jobs.filter(j=>ids.has(j.productionId));
  const cards=owned.map(p=>resolveChatProductionCard({type:"production_status",productionId:p.id},owned,scopedReviews,{brandId,loadedBrandId:brandId,status:"ready"})).filter((c):c is NonNullable<typeof c>=>!!c);
  const destinations=new Map<string,{channelId:string;platform:string}>();
  for(const j of scopedJobs)if(j.accountId)destinations.set(normalizeSocialPlatform(j.platform)+":"+j.accountId,{channelId:j.accountId,platform:j.platform});
  const receipts=[...destinations.values()].flatMap(a=>publishedSparkPosts(owned,scopedJobs,brandId,a));
  return {owned,cards,jobs:scopedJobs,receipts};
}
