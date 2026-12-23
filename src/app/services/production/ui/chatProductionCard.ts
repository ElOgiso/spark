import type { Production, ReviewItem } from "../../../domain/types";
import { resolveCanonicalProductionMedia } from "../canonicalProductionMedia";
import { readProductionSettingsSnapshot } from "../productionSettingsSnapshot";
import { allowsUnsafeRetry, presentLifecycleProgress, reviewStatusAfterMaster, submissionEvidence } from "./userProductionExperience";

type MediaRef={type?:string;id?:string;productionId?:string};
export type ChatWorkspaceScope={brandId?:string|null;loadedBrandId?:string|null;status?:string};
export function isProductionChatMedia(media?:MediaRef|null) {
 return !!media&&["video","production_status","storyboard"].includes(media.type||"");
}
export function safeChatMediaUrl(value:unknown,kind:"video"|"image"|"audio"):string|undefined {
 if(typeof value!=="string"||!value.trim())return undefined;
 if(kind==="image"&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value))return value;
 try{const url=new URL(value);return url.protocol==="https:"?url.href:undefined}catch{return undefined}
}
export function resolveChatProductionCard(media:MediaRef,productions:Production[],reviews:ReviewItem[],scope:ChatWorkspaceScope) {
 if(!isProductionChatMedia(media)||!scope.brandId||scope.loadedBrandId!==scope.brandId||!["ready","local"].includes(scope.status||""))return null;
 const scoped=productions.filter(p=>!p.brandId||p.brandId===scope.brandId);
 const byId=scoped.find(p=>p.id===media.id);
 const reviewById=reviews.find(r=>r.id===media.id);
 const explicit=media.productionId?scoped.find(p=>p.id===media.productionId):undefined;
 if(media.productionId&&!explicit)return null;
 if(explicit&&((byId&&byId.id!==explicit.id)||(reviewById&&reviewById.productionId!==explicit.id)))return null;
 const production=explicit||byId||(reviewById?scoped.find(p=>p.id===reviewById.productionId):undefined);
 if(!production)return null;
 const matches=reviews.filter(r=>r.productionId===production.id);
 const review=reviewById?.productionId===production.id?reviewById:matches.length===1?matches[0]:undefined;
 const screenplay=production.brief?.originalFilmScreenplay;
 const screenplayOnly=production.brief?.originalFilmMediaReady===false||screenplay?.readyForMedia===false;
 const screenplayOutline=screenplayOnly&&typeof production.brief?.scriptOutline==="string"?production.brief.scriptOutline:undefined;
 const view=resolveCanonicalProductionMedia({production,review});
 const progress=production.generationProgress?presentLifecycleProgress(production.generationProgress):null;
 const tasks=(production.reasoning?.generationSpine?.taskStatuses||[]) as Array<{id:string;kind?:string;status?:string;lastError?:string}>;
 const spec=production.reasoning?.productionSpec;
 const specTasks=[...(Array.isArray(spec?.productionTasks)?spec.productionTasks:[]),...(Array.isArray(spec?.scenes)?spec.scenes.flatMap((s:any)=>Array.isArray(s.shots)?s.shots.flatMap((sh:any)=>Array.isArray(sh.generationTasks)?sh.generationTasks:[]):[]):[])];
 const pending=specTasks.some((t:any)=>t.reconciliationRequired===true)||tasks.some(t=>t.status==="running"&&/unknown|reconcil/i.test(t.lastError||""));
 const unknown=!allowsUnsafeRetry(submissionEvidence([production.lastError,production.generationProgress?.stage,production.generationProgress?.message,review?.lastError]));
 const active=!screenplayOnly&&(production.status==="Generating"||!!production.isGeneratingAssets||pending);
 const canonicalMaster=screenplayOnly?undefined:safeChatMediaUrl(view.canonicalMasterUrl,"video");
 const snapshot=readProductionSettingsSnapshot(production,production.brief);
 const settings=production.formatSettings||production.brief?.formatSettings;
 const status=screenplayOnly?"Screenplay Draft":production.status==="Ready for Review"&&reviewStatusAfterMaster(production)!=="Ready for Review"?reviewStatusAfterMaster(production):production.status;
 const canApprove=!screenplayOnly&&scope.status==="ready"&&!!review&&review.status==="Pending Review"&&status==="Ready for Review"&&!!canonicalMaster&&view.canonicalMasterRole==="canonical_master"&&!active&&!unknown;
 return {
  production,review,status,progress:screenplayOnly?null:progress,active,pending:!screenplayOnly&&pending,unknown:!screenplayOnly&&unknown,screenplayOnly,screenplayOutline,
  videoUrl:canonicalMaster,
  videoLabel:view.canonicalMasterRole==="emergency_fallback"?"Narrator fallback preview":production.reasoning?.lifecycle?.deliverableReady===true||production.assemblyStatus==="assembly_complete"?"Production master preview":"Single-scene preview · not an approved master",
  scenes:screenplayOnly?[]:view.scenes.map(s=>({...s,imageUrl:safeChatMediaUrl(s.imageUrl,"image"),videoUrl:safeChatMediaUrl(s.videoUrl,"video")})),
  tasks:screenplayOnly?[]:tasks.filter(t=>typeof t.id==="string"&&typeof t.status==="string"),
  settings:{duration:snapshot?.content?.targetDurationSec??production.targetDurationSec??settings?.targetDurationSec,
   aspect:snapshot?.content?.aspectMode??settings?.aspectMode??production.aspectRatio,
   mode:snapshot?.productionMode??production.productionMode??production.mode,
   engine:snapshot?.video?.preferredVideoProvider??settings?.preferredVideoProvider},
  canApprove,
  canRequestEdit:!screenplayOnly&&scope.status==="ready"&&!!review&&!active&&!unknown&&review.status==="Pending Review"&&production.status!=="Published",
  canCancel:!screenplayOnly&&scope.status==="ready"&&active&&(production.status==="Generating"||production.status==="Drafting"||pending)&&!["Cancelled","Published","Approved"].includes(production.status),
  canRegenerate:!screenplayOnly&&scope.status==="ready"&&!active&&!unknown&&["Cancelled","Failed","Needs Edit","Drafting"].includes(production.status),
  reason:pending||unknown?"Generation is awaiting reconciliation; do not retry while the current job is unresolved.":view.masterUnavailableReason,
 };
}
export type ChatProductionCardView=NonNullable<ReturnType<typeof resolveChatProductionCard>>;
