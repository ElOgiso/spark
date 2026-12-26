import React from "react";
import {BarChart3,TrendingUp,Wallet,Film,AlertTriangle,Sparkles,Clock} from "lucide-react";
import type {AnalyticsInsight,ViralSpark} from "../../domain/types";
export type V16CardKind="trend"|"analytics"|"credits"|"plans"|"refill"|"first_clip"|"scheduled_create"|"scheduled_list"|"scheduled_pause";
/**
 * Approved v16 plan structure. Connected-account limits are the approved
 * limits (any platform mix); prices and monthly credits are the prototype's
 * demo estimates, never final pricing and never a live offer: checkout is
 * not connected, so nothing here can be bought and no receipt is issued.
 * Tuple: [name, connectedAccounts, demoMonthlyPriceUsd, demoCreditsPerMonth].
 */
export const V16_PLANS=[
 ["Free",0,0,0],
 ["Pro",2,19,300],
 ["Premium",4,49,1200],
 ["Super",10,99,3000],
 ["Ultra",20,199,7500],
] as const;
/** Demo-estimate refill packs: [credits, demoPriceUsd]. Checkout unavailable. */
export const V16_REFILL_PACKS=[[100,8.5],[500,39],[1500,105],[5000,325]] as const;
/** Demo estimate only: credits for one 15-30s clip. */
export const V16_CLIP_CREDIT_ESTIMATE=15;
const headers:Record<V16CardKind,string>={trend:"Trending, and right for Spark",analytics:"Your analytics",credits:"Your credits",plans:"Plans and access",refill:"Credit refill",first_clip:"Your first clip",scheduled_create:"Schedule a task",scheduled_list:"Your scheduled tasks",scheduled_pause:"Pause or cancel a schedule"};
const clean=(v:unknown,max=280)=>typeof v==="string"?v.replace(/\s+/g," ").trim().slice(0,max):"";
const money=(n:number)=>"$"+(Number.isInteger(n)?String(n):n.toFixed(2));
const clipsFor=(credits:number)=>Math.floor(credits/V16_CLIP_CREDIT_ESTIMATE);
const CHECKOUT_UNAVAILABLE="Checkout is unavailable in Spark right now: nothing can be bought here, nothing will be charged, and no billing receipt will be issued.";
export function v16ReadOnlyIntent(prompt:string):V16CardKind|undefined{
 const p=prompt.trim().toLowerCase().replace(/[?!\.]+$/,"").replace(/^(?:please |can you |could you |would you )+/,"");
 if(/^(?:show(?: me)? (?:my |our |the )?(?:actual )?(?:analytics|performance)(?: please)?|how (?:did it|are we) (?:do|doing)|analytics|what(?:'s| is) our performance)$/.test(p))return "analytics";
 if(/^(?:what(?:'s| is) trending(?: for my project)?|show(?: me)? (?:my |the |our )?trends|trends|check trends|scan market trends)$/.test(p))return "trend";
 if(/^(?:show(?: me)? (?:my |the )?credits|credit balance|how many credits (?:do i have|are left)|credits|check (?:my )?credits)$/.test(p))return "credits";
 if(/^(?:show(?: me)? (?:the |my )?plans|plans|upgrade plan|subscription plans|billing plans)$/.test(p))return "plans";
 if(/^(?:credit refill|refill credits|show(?: me)? (?:credit )?refill(?: packs)?|top up credits)$/.test(p))return "refill";
 // Checkout asks (buy/upgrade/downgrade/cancel) open the same honest
 // plans/refill card: checkout is not connected, so the card states
 // plainly that nothing can be bought, changed or cancelled here and
 // no receipt is issued, instead of the LLM improvising a purchase.
 // Conservative: a buying verb plus credits/a plan name/subscription,
 // never negations or story/film requests.
 if(!/^(?:don'?t|do not|never|no)\b/.test(p)&&!/\b(?:film|movie|story|video|clip|script|character)\b/.test(p)){
  if(/^(?:buy|purchase|get|add|top up|refill)(?: me)?(?: another| more)? [\d,]+ credits?(?: now| please)?$/.test(p))return "refill";
  if(/^(?:buy|purchase|get|add)(?: me)?(?: more| some)? credits?(?: now| please)?$/.test(p))return "refill";
  if(/^(?:i (?:want|need) to )?(?:buy|purchase|get)(?: me)? (?:the )?(?:pro|premium|super|ultra)(?: plan)?(?: now| please)?$/.test(p))return "plans";
  if(/^(?:i (?:want|need) to )?(?:upgrade|downgrade|switch|change)(?: me| my plan| my subscription)?(?: to| onto)? (?:the )?(?:free|pro|premium|super|ultra)(?: plan)?(?: now| please)?$/.test(p))return "plans";
  if(/^(?:i (?:want|need) to )?(?:upgrade|downgrade)(?: me| my plan| my subscription)?(?: now| please)?$/.test(p))return "plans";
  if(/^(?:i (?:want|need) to )?cancel (?:my )?(?:subscription|plan|membership)(?: now| please)?$/.test(p))return "plans";
  if(/^(?:checkout|check out|pay|subscribe)(?: now| please)?$/.test(p))return "plans";
  if(/^(?:how much (?:is|does) (?:the )?(?:pro|premium|super|ultra)(?: plan)?(?: cost)?|what(?:'s| is) (?:the )?(?:price|cost) of (?:the )?(?:pro|premium|super|ultra)(?: plan)?)$/.test(p))return "plans";
 }
 // Scheduled-task asks open the honest scheduled card: Spark has no
 // scheduler backend yet (no scheduled-tasks table or worker), so nothing
 // can be created, listed from a scheduler, paused or cancelled here and
 // nothing will fire. Before this, a create ask fell through to a bare
 // "Want me to proceed?" and list/pause were improvised by the LLM.
 // Conservative: explicit schedule/reminder wording, never negations,
 // publishing a post (the publishing gate runs earlier), or story/film.
 if(!/^(?:don'?t|do not|never|no)\b/.test(p)&&!/\b(?:film|movie|story|script|character)\b/.test(p)){
  if(/^(?:show|list|view|see)(?: me)? (?:my |the |all )?(?:scheduled tasks?|schedules?|reminders?)(?: please)?$/.test(p))return "scheduled_list";
  if(/^(?:what(?:'s| is) scheduled|any scheduled tasks?|do i have (?:any )?scheduled tasks?)$/.test(p))return "scheduled_list";
  if(/^(?:pause|cancel|delete|remove|stop|resume|restart)(?: my| the| all)? (?:scheduled tasks?|schedules?|reminders?)(?: please)?$/.test(p))return "scheduled_pause";
  if(/^(?:schedule|set up|create|add)(?: me)? (?:a |an |the )?(?:recurring |daily |weekly |scheduled )?(?:task|reminder|schedule)\b/.test(p))return "scheduled_create";
  if(/^remind me\b/.test(p))return "scheduled_create";
  if(/^(?:every (?:morning|day|week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|daily|weekly)\b.*\b(?:check|report|send|remind|post|publish|research|scan)\b/.test(p))return "scheduled_create";
 }
 if(/^(?:show(?: me)? (?:my |the )?(?:first|free) clip|free clip|my first clip)$/.test(p))return "first_clip";
}
export function checkoutSelection(prompt:string):string|undefined{
 const p=prompt.trim().toLowerCase().replace(/[!\.]+$/,"");
 const pack=p.match(/([\d,]+) credits?\b/);
 if(/\b(?:buy|purchase|get|add|top up|refill)\b/.test(p)&&pack)return "+"+Number(pack[1].replace(/,/g,"")).toLocaleString()+" credits";
 if(/\bcancel\b/.test(p))return "cancel your subscription";
 const plan=p.match(/\b(free|pro|premium|super|ultra)\b/);
 if(plan&&/\b(?:buy|purchase|get|upgrade|downgrade|switch|change|how much|price|cost)\b/.test(p))return plan[1][0].toUpperCase()+plan[1].slice(1)+" plan";
 if(/\b(?:upgrade|downgrade)\b/.test(p))return p.includes("downgrade")?"a lower plan":"a higher plan";
 return undefined;
}
export function makeV16CardText(kind:V16CardKind, data:{ready:boolean;trends?:ViralSpark[];insights?:AnalyticsInsight[];balance?:number|null;firstClip?:string;selection?:string}):string {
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
 if(kind==="credits"){
  const balance=typeof data.balance==="number"&&Number.isFinite(data.balance)&&data.balance>=0?data.balance:null;
  const lines=[lead,balance===null?"Balance unavailable":balance.toLocaleString()+" credits available"];
  if(balance!==null&&balance<V16_CLIP_CREDIT_ESTIMATE)lines.push("Credits are out for another clip: one 15-30s clip is about "+V16_CLIP_CREDIT_ESTIMATE+" credits (demo estimate), and the exact cost is always shown before Spark generates.");
  else if(balance!==null&&clipsFor(balance)<=2)lines.push("Running low: about "+clipsFor(balance)+" more 15-30s clip"+(clipsFor(balance)===1?"":"s")+" at the demo estimate of "+V16_CLIP_CREDIT_ESTIMATE+" credits a clip. Spark warns you here before credits run out; the exact cost is always shown before any spend.");
  lines.push("This is the account balance, not a subscription allowance. Plan period and credit expiry are not connected, so Spark cannot confirm an expiry date here and no expiry is assumed.");
  lines.push(CHECKOUT_UNAVAILABLE);
  return lines.join("\n");
 }
 const balanceNote=typeof data.balance==="number"&&Number.isFinite(data.balance)&&data.balance>=0?"Balance "+data.balance.toLocaleString()+" credits · ":"";
 const selectionNote=data.selection?"You asked for "+data.selection+" · ":"";
 if(kind==="plans")return [
  lead,
  selectionNote+balanceNote+"Demo estimates, not final pricing · connected accounts can be any platform mix",
  ...V16_PLANS.map(([name,accounts,price,credits])=>name==="Free"
   ?"Free · No ongoing connected accounts · $0 · Setup creation + one 15-30s clip to watch and review"
   :name+" · "+accounts+" connected accounts · "+money(price)+"/month demo estimate · "+credits.toLocaleString()+" credits/month demo estimate · about "+clipsFor(credits)+" clips/month demo estimate"),
  CHECKOUT_UNAVAILABLE+" No active commercial plan is verified in Spark, and the exact cost is always shown before Spark generates — never a surprise charge.",
 ].join("\n");
 if(kind==="refill")return [
  lead,
  selectionNote+balanceNote+"Demo estimates, not final pricing · refill packs sit on top of an active plan",
  ...V16_REFILL_PACKS.map(([credits,price])=>"+"+credits.toLocaleString()+" credits · "+money(price)+" demo estimate · about "+clipsFor(credits)+" clips demo estimate"),
  "Your existing credits remain available under the current production safeguards, and your plan's connected-account limit still applies. Plan period and credit expiry are not connected, so a refill cannot be shown to extend them. "+CHECKOUT_UNAVAILABLE,
 ].join("\n");
 if(kind==="scheduled_create"||kind==="scheduled_list"||kind==="scheduled_pause"){
  const action=kind==="scheduled_create"?"created":kind==="scheduled_list"?"listed from a scheduler":"paused, cancelled or resumed";
  return [
   lead,
   "Scheduler not connected yet · nothing has been "+action,
   "Spark cannot run recurring tasks yet: there is no scheduler backend behind this card, so no task was "+action+", nothing will fire on a schedule, and no scheduled results will arrive in this chat.",
   "When the scheduler is connected, this card is where you will confirm the task and its timing, see every schedule, pause or cancel it, and get each run's receipt here — with any credit cost shown before a run spends.",
   "For now, ask Super Spark in chat whenever you want the work done, and it runs straight away.",
  ].join("\n");
 }
 return [
  lead,
  data.firstClip?"Saved cut: "+clean(data.firstClip):"No playable first clip verified yet.",
  "On Free you get your setup creation plus one 15-30s movie clip to watch and review — no card, no charge. That clip is yours to keep; asking for another creation, or to continue it into a film, brings the plans up right here in chat, never a wall, and dismissing them keeps this chat and your clip.",
  "The one-time free entitlement is not connected to billing yet, so Spark cannot confirm whether it has been used. Existing credit and approval safeguards still apply, and nothing will be charged.",
 ].join("\n");
}
export function v16SnapshotKind(text:string):V16CardKind|undefined{return (Object.keys(headers) as V16CardKind[]).find(k=>text.startsWith(headers[k]+"\n"));}
export function SparkV16InlineCard({kind,text,onPrompt,onGallery}:{kind:V16CardKind;text:string;onPrompt:(q:string)=>void;onGallery:()=>void}){
 const [title,subtitle,...rows]=text.split("\n");
 const Icon=kind==="trend"?TrendingUp:kind==="analytics"?BarChart3:kind==="first_clip"?Film:kind==="plans"?Sparkles:kind.startsWith("scheduled")?Clock:Wallet;
 const sub=kind==="trend"?"Research in this workspace":kind==="analytics"?"Saved performance":kind==="credits"?"Account balance":kind==="first_clip"?"Free · setup + one 15-30s clip":kind.startsWith("scheduled")?"Scheduler not connected yet":"Demo estimates · checkout unavailable";
 return <section className="v16-inline-insight" aria-label={title}>
  <header><span className="v16-inline-icon"><Icon size={18}/></span><div><b>{title}</b><small>{sub}</small></div></header>
  {kind==="credits"?<><strong className="v16-big-credit">{subtitle}</strong>{rows.map((r,i)=><p key={i}>{r}</p>)}<div className="v16-inline-actions"><button onClick={()=>onPrompt("Show plans")}>View plans</button><button onClick={()=>onPrompt("Credit refill")}>Refill credits</button></div></>:
  kind==="plans"||kind==="refill"?<><p>{subtitle}</p><div className="v16-plan-grid">{rows.slice(0,-1).map((r,i)=>{const [name,...tail]=r.split(" · ");return <article key={i}><b>{name}</b><p>{tail.join(" · ")}</p><small>Demo estimate · not final pricing</small></article>})}</div>{rows.length>0&&<p>{rows[rows.length-1]}</p>}<div className="v16-inline-info"><AlertTriangle size={16}/> Checkout unavailable — no payment will be taken and no receipt issued.</div><button className="v16-primary-card" disabled>{kind==="plans"?"Choose plan · checkout unavailable":"Refill · checkout unavailable"}</button>{kind==="refill"&&<div className="v16-inline-actions"><button onClick={()=>onPrompt("Show plans")}>Or view plans</button></div>}</>:
  kind.startsWith("scheduled")?<><p>{subtitle}</p>{rows.map((r,i)=><p key={i}>{r}</p>)}<div className="v16-inline-info"><AlertTriangle size={16}/> Scheduler unavailable — nothing was scheduled and nothing will fire.</div><button className="v16-primary-card" disabled>{kind==="scheduled_create"?"Create schedule · scheduler unavailable":kind==="scheduled_list"?"Scheduled tasks · scheduler unavailable":"Pause or cancel · scheduler unavailable"}</button></>:
  kind==="first_clip"?<><p>{subtitle}</p>{rows.map((r,i)=><p key={i}>{r}</p>)}<div className="v16-inline-actions"><button className="v16-primary-card" onClick={onGallery}>Open Spark Studio</button><button onClick={()=>onPrompt("Show plans")}>View plans</button></div></>:
  <><small>{subtitle}</small>{rows.map((r,i)=>{const [heading,...parts]=r.split(" · ");return <article className="v16-insight-row" key={i}><b>{heading}</b>{parts.length>0&&<p>{parts.join(" · ")}</p>}</article>})}{kind==="trend"&&<button className="v16-primary-card" onClick={()=>onPrompt("Help me develop an original idea from my saved research")}>Discuss ideas</button>}</>}
 </section>;
}
