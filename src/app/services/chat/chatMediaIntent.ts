/** Exact, read-only conversation media resolution. Never choose an unrelated first row. */
export type ChatMediaRead = "status" | "video" | "screenplay";
export type ChatProductionRecord = {id:string;brandId?:string;title:string;status?:string;isGeneratingAssets?:boolean;generationProgress?:{stage?:string;percent?:number};brief?:{canonicalMasterUrl?:string;videoUrl?:string;originalFilmScreenplay?:unknown};canonicalMasterUrl?:string;videoUrl?:string;productionScenes?:Array<{videoUrl?:string;mediaUrl?:string}>};
export function classifyChatMediaRead(prompt:string):ChatMediaRead|null {
 const q=prompt.trim().toLowerCase();
 if (/^(?:please\s+)?(?:create|generate|render|rewrite|edit|fix|make|schedule|publish|approve|retry|cancel|stop|change|set)\b/.test(q)) return null;
 if (/^(?:(?:please|can you|could you|would you)\s+)*(?:show|open|play|let me see|bring up)\b.*\b(?:screenplay|script draft)\b/.test(q))return 'screenplay';
 if (/^(?:(?:please|can you|could you|would you)\s+)*(?:show|open|play|let me see|bring up|where is)\b.*\b(?:video|film|movie|cut|clip)\b/.test(q))return 'video';
 if (/\b(?:what(?:'s| is| are) (?:generating|rendering|in progress|you doing|you working on)|what(?:'s| is) (?:the )?(?:current )?status (?:of|on|for) (?:the |my |our )?(?:film|movie|video|production|render|project)|how(?:'s| is) (?:the |my |our )?(?:film|movie|video|production|render|project)(?: doing| coming along| progressing)?|active jobs|active productions|in[- ]?flight|generation progress|pipeline status|rendering status|render progress|production status|any updates on (?:the |my |our )?(?:film|movie|video|production))\b/.test(q))return 'status';
 return null;
}
const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function resolveChatMediaTarget(input:{prompt:string;kind:ChatMediaRead;productions:ChatProductionRecord[];brandId:string;workspaceReady:boolean;recentProductionIds:string[]}):{kind:'match';production:ChatProductionRecord}|{kind:'choices';productions:ChatProductionRecord[]}|{kind:'unavailable'} {
 if(!input.workspaceReady||!input.brandId)return {kind:'unavailable'};
 const valid=input.productions.filter(p=>p.id&&(!p.brandId||p.brandId===input.brandId));
 const q=norm(input.prompt);
 const named=valid.filter(p=>{const title=norm(p.title);return (title.length>=3&&(' '+q+' ').includes(' '+title+' '))||(p.id.length>=8&&input.prompt.split(/\s+/).some(token=>token===p.id))});
 if(named.length===1)return {kind:'match',production:named[0]};
 if(named.length>1)return {kind:'choices',productions:named.slice(0,5)};
 const previous=input.recentProductionIds.map(id=>valid.find(p=>p.id===id)).find(Boolean);
 if(previous&&/\b(?:this|that|it|our|current|same|the film|the video|the movie|the screenplay)\b/i.test(input.prompt))return {kind:'match',production:previous};
 const active=valid.filter(p=>p.isGeneratingAssets||p.status==='Generating'||p.status==='Drafting');
 if(input.kind==='status'&&active.length===1)return {kind:'match',production:active[0]};
 const eligible=input.kind==='status'?(active.length?active:valid):input.kind==='screenplay'?valid.filter(p=>Boolean(p.brief?.originalFilmScreenplay)):valid;
 if(eligible.length===1)return {kind:'match',production:eligible[0]};
 return {kind:'choices',productions:eligible.slice(0,5)};
}
