/**
 * A bounded read-only projection for conversation. Local records are not provider
 * receipts. Never send complete app state (keys/tokens/storage URLs) to a model.
 */
import { projectSparkHome } from '../production/ui/sparkHomeProjection';
import { normalizeSocialPlatform } from '../../domain/sparkExperience';

const list=(v:unknown):any[]=>Array.isArray(v)?v:[];
const safe=(v:unknown,max=180):string|undefined=>{
  if(typeof v!=='string'||!v.trim())return undefined;
  // Logs/titles/history can contain pasted secrets or signed resource URLs.
  return v.replace(/https?:\/\/[^\s"'<>]+/gi,'[link]').replace(/\bBearer\s+[^\s,;]+/gi,'[redacted authorization]')
    .replace(/\b(?:access_token|refresh_token|api[_ -]?key|authorization|client_secret|password)\s*[:=]\s*[^\s,;]+/gi,'[redacted credential]')
    .trim().slice(0,max);
};
export const assistantHistoryText=(v:unknown)=>safe(v,1400)||'';
const num=(v:unknown):number|undefined=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:undefined;
const scoped=(row:any,brandId:string)=>row && (!row.brandId || row.brandId===brandId) && (!row.brand_id || row.brand_id===brandId);
const concise=(titles:string[],limit=3)=>titles.slice(0,limit).join(', ')+(titles.length>limit?' and '+(titles.length-limit)+' more':'');
const prodState=(p:any)=>{
  if(p.brief?.originalFilmScreenplay && p.brief.originalFilmMediaReady!==true)return 'Screenplay draft (media not authorized)';
  return safe(p.status,60)||'Status not recorded';
};
const stage=(p:any)=>{
  const g=p.generationProgress;
  const percent=num(g?.percent);
  return g&&safe(g.stage,70)?{stage:safe(g.stage,70),...(percent!==undefined&&percent<=100?{percent}:{}),...(g.updatedAt?{updatedAt:safe(g.updatedAt,40)}:{})}:undefined;
};
export function projectAssistantWorkspace(state:any,enabled?:boolean) {
  const brand=state?.brand;
  const id=brand?.id;
  const load=state?.workspaceLoad;
  const selected=state?.activeBrandId;
  const scopeMatches=Boolean(id&&(!selected||selected===id)&&(!load||load.brandId===id));
  const available=scopeMatches&&(!load||load.status==='ready'||load.status==='local');
  const source=available?(load?.status==='ready'?'workspace records':'local workspace snapshot'):'unavailable';
  if(!available) return {source,available:false as const};
  const productions=list(state.productions).filter(p=>scoped(p,id)&&typeof p.id==='string');
  const ids=new Set(productions.map(p=>p.id));
  const jobs=list(state.publishJobs).filter(j=>scoped(j,id)&&ids.has(j.productionId));
  const reviews=list(state.reviewItems).filter(r=>scoped(r,id)&&ids.has(r.productionId));
  const projection=projectSparkHome({brandId:id,productions,reviews,jobs});
  // Draft/optimistic review rows must not imply a playable film is ready.
  const reviewable=projection.needsReview.filter(p=>p.status==='Ready for Review'&&Boolean(p.videoStoragePath&&p.canonicalMasterUrl)&&p.brief?.originalFilmMediaReady!==false);
  const settings=state.formatSettings||brand.formatSettings||{};
  const cadence=brand.settings?.cadence||{};
  const retention=brand.settings?.retentionPolicy;
  const accountRows=list(state.accounts).filter(a=>scoped(a,id)&&typeof a.platform==='string');
  const accountEvidence=accountRows.map(a=>({
    platform:safe(a.platform,40),handle:safe(a.handle||a.username,80),
    status:safe(a.status,50)||'unknown',
  })).slice(0,40);
  const productionEvidence=productions.map(p=>({
    title:safe(p.title,120)||'Untitled production',
    status:prodState(p),generationMarkedActive:p.isGeneratingAssets===true||p.status==='Generating',
    progress:stage(p),hasMasterRecord:Boolean(p.videoStoragePath&&p.canonicalMasterUrl),
    needsAttention:Boolean(p.lastError||p.status==='Failed'||p.status==='Needs Edit'),
  }));
  const jobsEvidence=jobs.map(j=>({
    title:safe(j.title,120)||'Untitled job',platform:safe(j.platform,40),status:safe(j.status,50)||'unknown',
    plannedTime:j.status==='Scheduled'&&Number.isFinite(Date.parse(j.scheduledTime))?safe(j.scheduledTime,40):undefined,
    verifiedPlatformReceipt:Boolean(j.status==='Published'&&j.accountId&&j.platformPostId&&typeof j.postUrl==='string'&&/^https:\/\//i.test(j.postUrl)),
  })).slice(0,30);
  return {
    source,available:true as const,brand:{name:safe(brand.name,120),niche:safe(brand.niche,140),purpose:safe(brand.purpose,350),language:safe(brand.language,50)},
    // Keep unknown separate from zero; the array must actually be present.
    productionGeneration:typeof enabled==='boolean'?enabled:undefined,
    automationMode:safe(state.automationMode||brand.automation_mode,40),
    counts:{
      total:Array.isArray(state.productions)?productions.length:undefined,
      markedGenerating:Array.isArray(state.productions)?productionEvidence.filter(p=>p.generationMarkedActive).length:undefined,
      needsReview:Array.isArray(state.reviewItems)&&Array.isArray(state.productions)?reviewable.length:undefined,
      needsAttention:Array.isArray(state.productions)?projection.needsAttention.length:undefined,
      scheduledPlans:Array.isArray(state.publishJobs)&&Array.isArray(state.productions)?projection.scheduled.length:undefined,
      verifiedPosts:Array.isArray(state.publishJobs)&&Array.isArray(state.productions)?projection.verifiedPosts:undefined,
    },
    settings:{aspectMode:safe(settings.aspectMode,40),targetDurationSec:num(settings.targetDurationSec),contentFormat:safe(settings.contentFormat||brand.contentFormat,40),visualGenre:safe(settings.visualGenre,50),cadence:{
      longFormPerWeek:num(cadence.longFormPerWeek),shortsPerDay:num(cadence.shortsPerDay),timezone:safe(cadence.timezone,70),
    }},
    accounts:accountEvidence,accountsLoaded:Array.isArray(state.accounts),
    productions:productionEvidence.slice(0,25),activeProductions:productionEvidence.filter(p=>p.generationMarkedActive).slice(0,12),
    publishJobs:jobsEvidence,
    series:scoped(state.activeSeries,id)?{title:safe(state.activeSeries.title,100),genre:safe(state.activeSeries.genre,80),currentEpisode:num(state.activeSeries.currentEpisode),medium:safe(state.activeSeries.medium,50),worldState:safe(state.activeSeries.storyCanon?.worldState,400),threads:list(state.activeSeries.storyCanon?.unresolvedPlotThreads).slice(0,6).map(t=>safe(t,140)).filter(Boolean)}:undefined,
    retention:retention&&num(retention.sampleSize)!==undefined?{sampleSize:num(retention.sampleSize),targetOpenLoopIntervalSec:num(retention.targetOpenLoopIntervalSec)}:undefined,
  };
}
type Evidence=ReturnType<typeof projectAssistantWorkspace>;
function statusSummary(e:Extract<Evidence,{available:true}>):string {
  const count=e.counts.markedGenerating;
  if(count===undefined)return 'I don’t have a current production list, so I can’t verify what is running.';
  if(count>0) {
    const active=concise(e.activeProductions.map(p=>p.title+(p.progress?.stage?' ('+p.progress.stage+')':'')));
    return `The ${e.source} show ${count} production${count===1?'':'s'} marked as generating: ${active}. That’s their recorded status, not a live renderer check.`;
  }
  const next=e.counts.needsReview;
  const issue=e.counts.needsAttention;
  return 'Nothing is marked as generating in the '+e.source+'.'+(next!==undefined&&next>0?' '+next+' production'+(next===1?' is':'s are')+' awaiting review.':'')+(issue!==undefined&&issue>0?' '+issue+' need attention.':'');
}
/** Only unambiguous, harmless reads: broad creative/advisory questions use normal chat. */
export function answerAssistantWorkspaceRead(prompt:string,e:Evidence):string|undefined {
  const q=prompt.trim().toLowerCase().replace(/[’‘]/g,"'").replace(/[?!.,]+$/,'').replace(/\s+/g,' ');
  const polite=q.replace(/^(?:please |can you (?:tell|show) me |could you (?:tell|show) me |tell me |show me )/,'');
  let type:'status'|'toggle'|'settings'|'schedule'|'accounts'|'retention'|'published'|undefined;
  if(/^(?:what(?:'s| is) (?:happening|running|rendering|generating)(?: right now| now)?|what are (?:you|we) (?:doing|working on)(?: right now| now)?|are you (?:working|still working)(?: right now| now)?|status(?: update| report)?|production status|where (?:are we|do we stand)(?: now)?|how(?:'s| is) (?:production|the render) going)$/.test(polite))type='status';
  else if(/^(?:is (?:my )?production(?: generation)? (?:on|off|enabled|active|disabled)|(?:what(?:'s| is) (?:the |my )?)?production generation status)$/.test(polite))type='toggle';
  else if(/^(?:(?:what(?:'s| is| are) )?(?:the |my |our |current )?(?:current )?(?:production |video )?(?:settings|format|duration|aspect ratio))$/.test(polite))type='settings';
  else if(/^(?:what(?:'s| is) (?:the |my |our )?(?:production |posting |publishing )?(?:schedule|cadence)|(?:what|which) (?:is|posts are|videos are) scheduled|schedule|cadence)$/.test(polite))type='schedule';
  else if(/^(?:is (?:my )?(?:youtube|tiktok|instagram|facebook|twitter|x) (?:connected|linked)|(?:what|which) accounts (?:are )?(?:connected|linked)|(?:my )?connected accounts|account status)$/.test(polite))type='accounts';
  else if(/^(?:what (?:did|have) we learn(?:ed)?|what have we learned|retention policy|audience learning)$/.test(polite))type='retention';
  else if(/^(?:how many (?:videos|posts) (?:have we published|are published)|what(?:'s| is) published|(?:my )?published (?:videos|posts))$/.test(polite))type='published';
  if(!type)return undefined;
  if(!e.available)return 'I can’t see the current workspace yet, so I can’t verify that. Open your active workspace and try again.';
  switch(type){
    case 'status':return statusSummary(e);
    case 'toggle':return e.productionGeneration===undefined?'I don’t have a verified production-setting snapshot yet.':('Production is '+(e.productionGeneration?'on':'off')+' in the '+e.source+'. '+(e.productionGeneration?'That permits authorized work; it doesn’t mean a render is running.':'We can still talk and plan here; media work stays stopped.'));
    case 'settings':{
      const s=e.settings, values=[s.contentFormat,s.visualGenre&&s.visualGenre!=='auto'?s.visualGenre:undefined,s.aspectMode,s.targetDurationSec!==undefined?s.targetDurationSec+' seconds':undefined].filter(Boolean);
      return values.length?'Your current production settings: '+values.join(', ')+'.':'I don’t have any recorded production settings to report yet.';
    }
    case 'accounts':{
      if(!e.accountsLoaded)return 'I can’t read your connection records right now.';
      const wanted=/(?:youtube|tiktok|instagram|facebook|twitter|\bx\b)/.exec(polite)?.[0];
      const accounts=wanted?e.accounts.filter(a=>normalizeSocialPlatform(a.platform||'')===normalizeSocialPlatform(wanted)):e.accounts;
      if(!accounts.length)return wanted?'There’s no recorded '+(wanted==='youtube'?'YouTube':wanted)+' connection in this workspace.':'There are no recorded connected accounts in this workspace.';
      return 'Connection records: '+concise(accounts.map(a=>[a.handle,a.platform,a.status].filter(Boolean).join(' · ')))+'. This isn’t a live credential or publishing check.';
    }
    case 'schedule':{
      const c=e.settings.cadence;
      const cadence=[c.longFormPerWeek!==undefined?c.longFormPerWeek+' long-form/week':undefined,c.shortsPerDay!==undefined?c.shortsPerDay+' shorts/day':undefined,c.timezone].filter(Boolean);
      const n=e.counts.scheduledPlans;
      return (cadence.length?'Planning cadence: '+cadence.join(', ')+'.':'No production cadence is recorded.')+(n===undefined?' I can’t verify the calendar records.':n===0?' No release slots are recorded.':' '+n+' release slot'+(n===1?' is':'s are')+' recorded in the calendar; this doesn’t verify a remote post or schedule.');
    }
    case 'published':return e.counts.verifiedPosts===undefined?'I can’t verify published content in the current workspace.':e.counts.verifiedPosts+' post'+(e.counts.verifiedPosts===1?' has':'s have')+' a recorded platform publication receipt. An export or scheduled slot does not count as published.';
    case 'retention':{
      const r=e.retention;
      return r&&r.sampleSize!==undefined&&r.sampleSize>0&&r.targetOpenLoopIntervalSec!==undefined?`The recorded retention policy suggests an open loop around every ${r.targetOpenLoopIntervalSec}s, based on ${r.sampleSize} observations. It’s guidance, not a fixed rule.`:'There’s no measured retention policy with a sample to report yet. We shouldn’t invent one.';
    }
  }
}

/** Model prose has no authority to complete an operation. Block obvious false first-person successes. */
export function looksLikeUnverifiedAssistantCompletion(text:string):boolean {
  // A conversational draft is legitimate; first-person claims of remote
  // operations or durable app/media changes need an actual typed result.
  const speaker = "(?:i|we|spark)\\s*(?:(?:['’]ve|have|just|already|successfully|now)\\s*)*";
  const direct = new RegExp("\\b"+speaker+"(?:uploaded|published|posted|scheduled|connected|approved|deleted|cancelled|canceled|sent|enabled|disabled)\\b","i");
  const asset = new RegExp("\\b"+speaker+"(?:created|generated|rendered|saved|changed|updated)\\s+(?:(?:your|the|our|a|an|this|that|all|new)\\s+)*(?:video|image|film|production|workspace|account|settings|cadence|schedule|media|asset|render|changes)\\b","i");
  const passive = /\b(?:your|the)\s+(?:video|film|production|account|post|upload|schedule|setting|workspace|render)\s+(?:has been|was)\s+(?:published|uploaded|scheduled|connected|deleted|created|generated|saved)\b/i;
  return direct.test(text)||asset.test(text)||passive.test(text);
}
