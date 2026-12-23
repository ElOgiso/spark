import React from "react";
import {BarChart3,TrendingUp,Wallet,Film,AlertTriangle,Sparkles} from "lucide-react";
import type {AnalyticsInsight,ViralSpark} from "../../domain/types";
export type V16CardKind="trend"|"analytics"|"credits"|"plans"|"refill"|"first_clip";
export const V16_PLANS=[["Free",0],["Pro",2],["Premium",4],["Super",10],["Ultra",20]] as const;
const headers:Record<V16CardKind,string>={trend:"Trending, and right for Spark",analytics:"Your analytics",credits:"Your credits",plans:"Plans and access",refill:"Credit refill",first_clip:"Your first clip"};
const clean=(v:unknown,max=280)=>typeof v==="string"?v.replace(/\s+/g," ").trim().slice(0,max):"";
export function v16ReadOnlyIntent(prompt:string):V16CardKind|undefined{
 const p=prompt.trim().toLowerCase().replace(/[?!\.]+$/,"").replace(/^(?:please |can you |could you |would you )+/,"");
 if(/^(?:show(?: me)? (?:my |our |the )?(?:actual )?(?:analytics|performance)(?: please)?|how (?:did it|are we) (?:do|doing)|analytics|what(?:'s| is) our performance)$/.test(p))return "analytics";
 if(/^(?:what(?:'s| is) trending(?: for my project)?|show(?: me)? (?:my |the |our )?trends|trends|check trends|scan market trends)$/.test(p))return "trend";
 if(/^(?:show(?: me)? (?:my |the )?credits|credit balance|how many credits (?:do i have|are left)|credits|check (?:my )?credits)$/.test(p))return "credits";
 if(/^(?:show(?: me)? (?:the |my )?plans|plans|upgrade plan|subscription plans|billing plans)$/.test(p))return "plans";
 if(/^(?:credit refill|refill credits|show(?: me)? (?:credit )?refill(?: packs)?|top up credits)$/.test(p))return "refill";
 if(/^(?:show(?: me)? (?:my |the )?(?:first|free) clip|free clip|my first clip)$/.test(p))return "first_clip";
}
export function makeV16CardText(kind:V16CardKind, data:{ready:boolean;trends?:ViralSpark[];insights?:AnalyticsInsight[];balance?:number|null;firstClip?:string}):string {
 const lead=headers[kind];
 if(!data.ready)return lead+"\nWorkspace information is not verified. Please reopen the workspace.";
 if(kind==="trend"){
  const rows=(data.trends||[]).filter(t=>t && t.id && clean(t.title)).slice(0,3);
  return [lead,"Saved research · no live scan has been started",...rows.map(t=>[clean(t.title),clean(t.whyNow||t.hook)||"No saved research explanation.",clean(t.velocity||t.timeWindow)||"Timing not confirmed"].join(" · ")),...(rows.length?[]:["No saved trends for this workspace yet."])].join("\n");
 }
 if(kind==="analytics"){
  const rows=(data.insights||[]).filter(i=>i&&clean(i.title)).slice(0,6);
  return [lead,"Latest saved workspace analytics · figures are not a new live refresh",...rows.map(i=>[clean(i.title),clean(i.metric,40)||"Unavailable",clean(i.change,40)||"—",clean(i.description)].join(" · ")),...(rows.length?[]:["No verified performance measurements have been saved yet."])].join("\n");
 }
 if(kind==="credits")return [lead,typeof data.balance==="number"&&Number.isFinite(data.balance)&&data.balance>=0?data.balance.toLocaleString()+" credits available":"Balance unavailable","This is the account balance, not a subscription allowance. Plan expiry and refill purchases are not connected."].join("\n");
 if(kind==="plans")return [lead,"Approved plan structure · prices and billing are not configured.",...V16_PLANS.map(([name,limit])=>name+" · "+(limit?limit+" connected accounts":"One proposed setup and first clip; no ongoing connected accounts")),"No active commercial plan or checkout is verified in Spark."].join("\n");
 if(kind==="refill")return [lead,"Payment and refill purchases are not connected. No pack price or credit purchase is confirmed.","Your existing credits remain available under the current production safeguards."].join("\n");
 return [lead,data.firstClip?"Saved cut: "+clean(data.firstClip):"No playable first clip verified yet.","The proposed one-time free creation entitlement is not connected. Existing credit and approval safeguards still apply."].join("\n");
}
export function v16SnapshotKind(text:string):V16CardKind|undefined{return (Object.keys(headers) as V16CardKind[]).find(k=>text.startsWith(headers[k]+"\n"));}
export function SparkV16InlineCard({kind,text,onPrompt,onGallery}:{kind:V16CardKind;text:string;onPrompt:(q:string)=>void;onGallery:()=>void}){
 const [title,subtitle,...rows]=text.split("\n");
 const Icon=kind==="trend"?TrendingUp:kind==="analytics"?BarChart3:kind==="first_clip"?Film:Wallet;
 return <section className="v16-inline-insight" aria-label={title}>
  <header><span className="v16-inline-icon"><Icon size={18}/></span><div><b>{title}</b><small>{kind==="trend"?"Research in this workspace":kind==="analytics"?"Saved performance":kind==="credits"?"Account balance":kind==="first_clip"?"Production preview":"Plan and billing"}</small></div></header>
  {kind==="credits"?<><strong className="v16-big-credit">{subtitle}</strong>{rows.map((r,i)=><p key={i}>{r}</p>)}<div className="v16-inline-actions"><button onClick={()=>onPrompt("Show plans")}>View plans</button><button onClick={()=>onPrompt("Credit refill")}>Refill credits</button></div></>:
  kind==="plans"?<><p>{subtitle}</p><div className="v16-plan-grid">{rows.slice(0,-1).map((r,i)=>{const [name,...tail]=r.split(" · ");return <article key={i}><b>{name}</b><p>{tail.join(" · ")}</p><small>Pricing not configured</small></article>})}</div>{rows.length>0&&<p>{rows[rows.length-1]}</p>}<button className="v16-primary-card" disabled>Choose plan · unavailable</button></>:
  kind==="refill"?<><p>{subtitle}</p>{rows.map((r,i)=><p key={i}>{r}</p>)}<div className="v16-inline-info"><AlertTriangle size={16}/> No payment will be taken.</div><button className="v16-primary-card" disabled>Refill unavailable</button></>:
  kind==="first_clip"?<><p>{subtitle}</p>{rows.map((r,i)=><p key={i}>{r}</p>)}<button className="v16-primary-card" onClick={onGallery}>Open your gallery</button></>:
  <><small>{subtitle}</small>{rows.map((r,i)=>{const [heading,...parts]=r.split(" · ");return <article className="v16-insight-row" key={i}><b>{heading}</b>{parts.length>0&&<p>{parts.join(" · ")}</p>}</article>})}{kind==="trend"&&<button className="v16-primary-card" onClick={()=>onPrompt("Help me develop an original idea from my saved research")}>Discuss ideas</button>}</>}
 </section>;
}
