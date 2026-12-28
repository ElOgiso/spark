import React from "react";
import {BarChart3,TrendingUp,Wallet,Film,AlertTriangle,Sparkles,Clock} from "lucide-react";
import type {AnalyticsInsight,ViralSpark} from "../../domain/types";
export type V16CardKind="trend"|"analytics"|"credits"|"plans"|"refill"|"first_clip"|"scheduled_create"|"scheduled_list"|"scheduled_pause"|"settings_redeem"|"settings_invite"|"settings_captions"|"settings_push"|"production_list"|"production_review";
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
const headers:Record<V16CardKind,string>={trend:"Trending, and right for Spark",analytics:"Your analytics",credits:"Your credits",plans:"Plans and access",refill:"Credit refill",first_clip:"Your first clip",scheduled_create:"Schedule a task",scheduled_list:"Your scheduled tasks",scheduled_pause:"Pause or cancel a schedule",settings_redeem:"Redeem a code",settings_invite:"Invite your team",settings_captions:"Captions",settings_push:"Task notifications",production_list:"Your productions",production_review:"Awaiting your review"};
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
 // Scheduled-task asks open the scheduled card wired to the real
 // scheduled_tasks backend (create/list/pause/cancel); the firing worker
 // is live (pg_cron checks every minute, 84b3c7e) and the card shows each
 // schedule's last run/result. Before this, a create ask
 // fell through to a bare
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

 // Settings keys open their focused card: redeem, invite/team,
 // captions and push now have real backends (2026-12-27). Before this, signed-in
 // QC showed all four asks deflected by the LLM to settings pages
 // where the same keys are dead. Conservative: explicit wording,
 // never negations or story/film requests.
 if(!/^(?:don'?t|do not|never|no)\b/.test(p)&&!/\b(?:film|movie|story|script|character)\b/.test(p)){
  if(/^(?:redeem|apply|use)(?: my| the| a)? (?:promo |coupon |voucher |gift |redeem )?code\b/.test(p)||/^redeem\b.*\b(?:code|coupon|promo|voucher)\b/.test(p))return "settings_redeem";
  if(/^invite\b.*\b(?:teammate|team|member|workspace|collaborator|editor|someone)\b/.test(p)||/^(?:add|invite)(?: a| an| my)? (?:teammate|team member|member|collaborator)(?: to (?:my |the )?(?:workspace|team|brand))?$/.test(p))return "settings_invite";
  if(/^(?:turn|switch|enable|disable|toggle)(?: my| the)? (?:captions|subtitles)(?: on| off)?$/.test(p)||/^(?:captions|subtitles) (?:on|off)$/.test(p))return "settings_captions";
  if(/^(?:enable|turn on|switch on|activate)(?: my| the)? push notifications\b/.test(p)||/^push notifications (?:on|off)$/.test(p)||/^(?:notify|tell) me when (?:a |the |my )?task finishes$/.test(p))return "settings_push";
 }
 // Production list / review queue asks open the real-data production
 // card: signed-in QC showed "Show my productions" and "What is
 // awaiting my review?" fell through to the LLM, which answered in
 // plain text and contradicted the greeting's review count (1 vs
 // zero). The card reads the same productions/reviewItems the
 // greeting counts, so the numbers cannot disagree. Viewing changes
 // nothing: approve/request-changes stay on the exact cut's card,
 // where the verified master and its evidence are shown. Conservative:
 // explicit list/review wording, never negations or create/generate.
 if(!/^(?:don'?t|do not|never|no)\b/.test(p)){
  if(/^(?:show|list|view|see)(?: me)? (?:my |the |all )?(?:productions?|production list)(?: please)?$/.test(p))return "production_list";
  if(/^(?:what(?:'s| is) (?:the )?status of (?:my |the )?(?:latest )?production|production status|how is (?:my |the )?(?:latest )?production (?:doing|going)|(?:latest|current) production status)$/.test(p))return "production_list";
  if(/^(?:what(?:'s| is) awaiting (?:my )?review|what needs (?:my )?review|show(?: me)? (?:my |the )?(?:review queue|items? awaiting review|pending reviews?)|(?:review queue|pending review|awaiting review|needs you))$/.test(p))return "production_review";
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

export interface ScheduledTaskRow{id:string;prompt:string;kind:string;time_of_day:string;weekday:number|null;timezone:string;status:string;next_run_at:string;last_run_at?:string|null;last_result?:string|null}
const WEEKDAYS=["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
export function scheduledTaskLine(t:ScheduledTaskRow):string{
 const when=t.kind==="weekly"&&t.weekday!=null?"Weekly "+WEEKDAYS[t.weekday][0].toUpperCase()+WEEKDAYS[t.weekday].slice(1):t.kind==="daily"?"Daily":"Once";
 const next=t.next_run_at?new Date(t.next_run_at):null;
 const nextText=next&&!Number.isNaN(next.getTime())?" · next "+next.toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:t.timezone||undefined}):"";
 const last=t.last_run_at?new Date(t.last_run_at):null;
 const lastText=last&&!Number.isNaN(last.getTime())?" · last run "+last.toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:t.timezone||undefined})+(clean(t.last_result||"",160)?": "+clean(t.last_result||"",160):""):"";
 return clean(t.prompt,120)+" · "+when+" "+clean(t.time_of_day,5)+" "+clean(t.timezone,40)+" · "+(t.status==="active"?"Active":t.status==="paused"?"Paused":clean(t.status,20))+nextText+lastText;
}
/**
 * Parse a create ask into the scheduled_tasks service input. Requires an
 * explicit time (or morning/noon/evening, stated in the receipt) so Spark
 * never invents a schedule: "Schedule a task to check trends every
 * morning at 9", "every Monday at 8pm review analytics", "remind me to
 * review analytics tomorrow at 10". Returns an error string to show in
 * the card when the ask is missing the task or the time.
 */
export function parseScheduledCreate(prompt:string):{prompt:string;kind:"once"|"daily"|"weekly";timeOfDay:string;weekday:number|null}|{error:string}{
 const raw=prompt.trim().replace(/[?!\.]+$/,"");
 const lower=raw.toLowerCase();
 let kind:"once"|"daily"|"weekly"="once"; let weekday:number|null=null;
 const dayMatch=lower.match(/\b(?:every|each|on)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/)||lower.match(/\bweekly\s+on\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
 if(dayMatch){kind="weekly";weekday=WEEKDAYS.indexOf(dayMatch[1]);}
 else if(/\b(?:every\s+(?:day|morning|evening|night)|daily|each\s+day)\b/.test(lower))kind="daily";
 else if(/\bweekly\b/.test(lower))return{error:"Which day each week? Say it like: schedule a task to check trends every Monday at 9am."};
 let timeOfDay="";
 const timeMatch=lower.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/)||lower.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/)||lower.match(/\b(\d{1,2})\s*(am|pm)\b/);
 if(timeMatch){
  let hh=Number(timeMatch[1]); const mm=timeMatch[2]&&/^\d{2}$/.test(timeMatch[2])?Number(timeMatch[2]):0;
  const meridiem=timeMatch[3]||(timeMatch[2]==="am"||timeMatch[2]==="pm"?timeMatch[2]:undefined);
  if(meridiem==="pm"&&hh<12)hh+=12; if(meridiem==="am"&&hh===12)hh=0;
  if(hh>23||mm>59)return{error:"That time does not look right. Give a time like 9am or 17:30."};
  timeOfDay=String(hh).padStart(2,"0")+":"+String(mm).padStart(2,"0");
 } else if(/\bmorning\b/.test(lower))timeOfDay="09:00";
 else if(/\bnoon\b/.test(lower))timeOfDay="12:00";
 else if(/\bevening\b/.test(lower))timeOfDay="18:00";
 if(!timeOfDay)return{error:"What time should it run? Say it like: schedule a task to check trends every day at 9am. Nothing was scheduled yet."};
 let task=raw
  .replace(/^(?:please\s+)?(?:schedule|set up|create|add)(?:\s+me)?\s+(?:a\s+|an\s+|the\s+)?(?:recurring\s+|daily\s+|weekly\s+|scheduled\s+)?(?:task|reminder|schedule)\s*(?:to\s+|:)?\s*/i,"")
  .replace(/^remind me\s+(?:to\s+)?/i,"")
  .replace(/\b(?:every|each)\s+(?:day|morning|evening|night|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/gi,"")
  .replace(/\bweekly\s+on\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi,"")
  .replace(/\b(?:daily|weekly|tomorrow|today)\b/gi,"")
  .replace(/\bat\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/gi,"")
  .replace(/\b\d{1,2}:\d{2}\s*(?:am|pm)?\b/gi,"")
  .replace(/\s+/g," ").replace(/^[\s,;:.-]+|[\s,;:.-]+$/g,"").trim();
 if(task.length<3)return{error:"Tell me what the scheduled task should do, like: schedule a task to check trends every day at 9am. Nothing was scheduled yet."};
 return{prompt:task[0].toUpperCase()+task.slice(1),kind,timeOfDay,weekday};
}
export function makeV16CardText(kind:V16CardKind, data:{ready:boolean;trends?:ViralSpark[];insights?:AnalyticsInsight[];balance?:number|null;firstClip?:string;selection?:string;productions?:{title?:string;status?:string}[];pendingReviews?:{title?:string}[];scheduledTasks?:ScheduledTaskRow[];scheduledCreated?:ScheduledTaskRow|null;scheduledError?:string}):string {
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
  const tasks=(data.scheduledTasks||[]).filter(t=>t&&clean(t.prompt));
  const workerNote="Saved schedules are real and kept on your account. Spark checks every minute and runs each active task at its saved time; its result is kept on the schedule and shown here as the last run.";
  if(kind==="scheduled_create"){
   if(data.scheduledCreated)return [lead,"Saved \u00b7 "+scheduledTaskLine(data.scheduledCreated),workerNote,"Ask \u201cShow my scheduled tasks\u201d to pause or cancel it."].join("\n");
   return [lead,"Nothing scheduled yet",data.scheduledError||"Tell me the task and its time, like: schedule a task to check trends every day at 9am.",workerNote].join("\n");
  }
  const active=tasks.filter(t=>t.status==="active").length;
  return [
   lead,
   tasks.length?tasks.length+" saved schedule"+(tasks.length===1?"":"s")+" \u00b7 "+active+" active":"No schedules saved yet",
   ...(tasks.length?tasks.slice(0,6).map(scheduledTaskLine):["Say: schedule a task to check trends every day at 9am."]),
   ...(tasks.length>6?["And "+(tasks.length-6)+" more."]:[]),
   workerNote,
  ].join("\n");
 }
 if(kind==="production_list"||kind==="production_review"){
  const prods=(data.productions||[]).filter(x=>x&&clean(x.title));
  const pending=(data.pendingReviews||[]).filter(x=>x&&clean(x.title));
  const pendingNote=pending.length===1?"1 item awaiting review":pending.length+" items awaiting review";
  const rows=kind==="production_review"
   ?(pending.length?pending.slice(0,5).map(x=>clean(x.title)+" · Pending Review"):["Nothing is awaiting your review right now."])
   :(prods.length?prods.slice(-5).reverse().map(x=>clean(x.title)+" · "+(clean(x.status,60)||"Status not saved")):["No productions saved in this workspace yet."]);
  const more=kind==="production_review"&&pending.length>5?"\nAnd "+(pending.length-5)+" more awaiting review.":kind==="production_list"&&prods.length>5?"\nAnd "+(prods.length-5)+" earlier production"+(prods.length-5===1?"":"s")+" in Spark Studio.":"";
  return [
   lead,
   kind==="production_review"?pendingNote+" · nothing is decided by viewing":prods.length+" production"+(prods.length===1?"":"s")+" in this workspace · "+pendingNote,
   ...rows,
  ].join("\n")+more+"\nViewing this card approves, rejects and changes nothing. Ask \u201cShow me the latest cut\u201d to watch the saved cut and its real status; approving or requesting changes happens on that exact cut's card, where the verified master is shown.";
 }
 if(kind.startsWith("settings_")){
  const copy:Record<string,[string,string,string]> = {
   settings_redeem:["Enter your code · nothing redeemed yet","Type the promo, coupon or voucher code exactly as you received it, then tap Redeem code. Spark checks it once, adds its credits to your balance and shows the receipt here. Never paste a payment card in chat.","A code can be redeemed once per account. If it is invalid, expired or already used, your balance stays unchanged and this card says so."],
   settings_invite:["Invite by email · nobody invited yet","Enter their email and choose a role. The invite is saved for that exact email: Spark sends no email, so share Spark with them, and when they sign in with that email this card lets them accept.","Members can see the brand and editors can update it. Productions and publishing stay owner-only for now. Invites expire after 14 days and you can revoke a pending one here."],
   settings_captions:["Captions default · nothing changed yet","Set captions once for new productions. Existing productions keep the captions they were made with.","Choose below and the receipt here confirms the saved default."],
   settings_push:["Push on this device · nothing changed yet","Turn push on and your browser asks permission for this device only. The subscription is saved to your account, and a test notification proves this device can receive Spark alerts.","Turning it off unsubscribes this device and removes its saved subscription. Other devices keep theirs."],
  };
  const [sub,body,next]=copy[kind];
  if(kind==="settings_redeem"||kind==="settings_invite"||kind==="settings_push")return [lead,sub,body,next].join("\n");
  return [lead,sub,body,next,"For now, ask Super Spark in chat and it will show the real state it can verify, rather than pretending a switch worked."].join("\n");
 }
 return [
  lead,
  data.firstClip?"Saved cut: "+clean(data.firstClip):"No playable first clip verified yet.",
  "On Free you get your setup creation plus one 15-30s movie clip to watch and review — no card, no charge. That clip is yours to keep; asking for another creation, or to continue it into a film, brings the plans up right here in chat, never a wall, and dismissing them keeps this chat and your clip.",
  "The one-time free entitlement is not connected to billing yet, so Spark cannot confirm whether it has been used. Existing credit and approval safeguards still apply, and nothing will be charged.",
 ].join("\n");
}
export function v16SnapshotKind(text:string):V16CardKind|undefined{return (Object.keys(headers) as V16CardKind[]).find(k=>text.startsWith(headers[k]+"\n"));}
/**
 * Focused inline (Sparkly 2026-12-26): one request = one focused card +
 * receipt, collapse after done. Every card kind collapses to this
 * one-line receipt (title stays in the header, this is the summary
 * under it); scheduled cards already did, the rest stayed full in
 * chat history with no Done at all.
 */
export function v16CardReceipt(_kind:V16CardKind,text:string):string{
 const [,subtitle]=text.split("\n");
 return clean(subtitle||"",140)||"Done";
}
export function SparkV16InlineCard({kind,text,onPrompt,onGallery}:{kind:V16CardKind;text:string;onPrompt:(q:string)=>void;onGallery:()=>void}){
 const [title,subtitle,...rows]=text.split("\n");
 const [liveTasks,setLiveTasks]=React.useState<ScheduledTaskRow[]|null>(null);
 const [schedReceipt,setSchedReceipt]=React.useState("");
 const [schedBusy,setSchedBusy]=React.useState("");
 const [schedDone,setSchedDone]=React.useState(false);
 const [done,setDone]=React.useState(false);
 const [redeemCode,setRedeemCode]=React.useState("");
 const [redeemBusy,setRedeemBusy]=React.useState(false);
 const [redeemReceipt,setRedeemReceipt]=React.useState("");
 const [captionsOn,setCaptionsOn]=React.useState<boolean|null>(null);
 const [captionsBusy,setCaptionsBusy]=React.useState(false);
 const [captionsReceipt,setCaptionsReceipt]=React.useState("");
 const [inviteEmail,setInviteEmail]=React.useState("");
 const [inviteRole,setInviteRole]=React.useState<"viewer"|"editor">("editor");
 const [inviteBrands,setInviteBrands]=React.useState<{id:string;name:string;label:string}[]>([]);
 const [inviteBrandId,setInviteBrandId]=React.useState("");
 const [inviteSent,setInviteSent]=React.useState<any[]>([]);
 const [inviteWaiting,setInviteWaiting]=React.useState<any[]>([]);
 const [inviteBusy,setInviteBusy]=React.useState(false);
 const [inviteReceipt,setInviteReceipt]=React.useState("");
 const [pushLine,setPushLine]=React.useState("");
 const [pushOn,setPushOn]=React.useState<boolean|null>(null);
 const [pushBusy,setPushBusy]=React.useState(false);
 const [pushReceipt,setPushReceipt]=React.useState("");
 React.useEffect(()=>{
  if(kind!=="settings_captions")return;
  let alive=true;
  import("../../services/captionsPreference").then(m=>m.getCaptionsDefault()).then(v=>{if(alive)setCaptionsOn(v);}).catch(()=>{});
  return ()=>{alive=false;};
 },[kind]);
 React.useEffect(()=>{
  if(kind!=="settings_invite")return;
  let alive=true;
  import("../../services/teamInvites").then(async m=>{
   const [brands,invites]=await Promise.all([m.listOwnedBrands(),m.listBrandInvites()]);
   if(!alive)return;
   setInviteBrands(brands); if(brands.length)setInviteBrandId(brands[0].id);
   setInviteSent(invites.sent); setInviteWaiting(invites.waiting);
  }).catch(()=>{});
  return ()=>{alive=false;};
 },[kind]);
 React.useEffect(()=>{
  if(kind!=="settings_push")return;
  let alive=true;
  import("../../services/pushNotifications").then(async m=>{
   const state=await m.getPushState();
   if(!alive)return;
   setPushLine(m.pushStateLine(state));
   setPushOn(state.subscribedHere&&state.preferenceOn===true);
  }).catch(()=>{});
  return ()=>{alive=false;};
 },[kind]);
 React.useEffect(()=>{
  if(!kind.startsWith("scheduled"))return;
  let alive=true;
  import("../../services/scheduledTasks").then(m=>m.listScheduledTasks()).then(list=>{if(alive)setLiveTasks(list as ScheduledTaskRow[]);}).catch(()=>{});
  return ()=>{alive=false;};
 },[kind]);
 const schedAction=async(t:ScheduledTaskRow,status:"active"|"paused"|"cancelled")=>{
  setSchedBusy(t.id);
  try{
   const m=await import("../../services/scheduledTasks");
   const updated=await m.setScheduledTaskStatus(t.id,status);
   if(updated){setLiveTasks(await m.listScheduledTasks() as ScheduledTaskRow[]);setSchedReceipt("Done \u2014 \u201c"+clean(t.prompt,80)+"\u201d is now "+(status==="active"?"active again":status)+".");}
   else setSchedReceipt("That change could not be saved. Please retry.");
  }catch{setSchedReceipt("That change could not be saved. Please retry.");}
  setSchedBusy("");
 };
 const redeemAction=async()=>{
  if(redeemBusy||!redeemCode.trim())return;
  setRedeemBusy(true);
  try{
   const m=await import("../../services/redeemCode");
   const result=await m.redeemCouponCode(redeemCode);
   if(result.ok){setRedeemReceipt("Done \u2014 "+result.value.amount+" credits added. Your balance is now "+result.value.creditBalance+" credits.");setRedeemCode("");}
   else setRedeemReceipt(result.message);
  }catch{setRedeemReceipt("Redemption could not be completed, so your balance is unchanged. Please retry.");}
  setRedeemBusy(false);
 };
 const captionsAction=async(enabled:boolean)=>{
  if(captionsBusy)return;
  setCaptionsBusy(true);
  try{
   const m=await import("../../services/captionsPreference");
   const result=await m.setCaptionsDefault(enabled);
   if(result.ok){setCaptionsOn(result.enabled);setCaptionsReceipt(m.captionsReceipt(result.enabled));}
   else setCaptionsReceipt(result.message);
  }catch{setCaptionsReceipt("That captions change could not be saved, so nothing changed. Please retry.");}
  setCaptionsBusy(false);
 };
 const refreshInvites=async()=>{
  const m=await import("../../services/teamInvites");
  const invites=await m.listBrandInvites();
  setInviteSent(invites.sent); setInviteWaiting(invites.waiting);
 };
 const inviteAction=async()=>{
  if(inviteBusy||!inviteBrandId||!inviteEmail.trim())return;
  setInviteBusy(true);
  try{
   const m=await import("../../services/teamInvites");
   const result=await m.createBrandInvite(inviteBrandId,inviteEmail,inviteRole);
   if(result.ok){setInviteReceipt(m.inviteReceipt(result.invite,inviteBrands.find(b=>b.id===inviteBrandId)?.name));setInviteEmail("");await refreshInvites();}
   else setInviteReceipt(result.message);
  }catch{setInviteReceipt("The invite could not be saved, so nobody was invited. Please retry.");}
  setInviteBusy(false);
 };
 const acceptInviteAction=async(invite:any)=>{
  if(inviteBusy)return;
  setInviteBusy(true);
  try{
   const m=await import("../../services/teamInvites");
   const result=await m.acceptBrandInvite(invite.id);
   setInviteReceipt(result.ok?"Done \u2014 you are now a "+result.role+" of "+(invite.brandName||"that brand")+".":result.message);
   if(result.ok)await refreshInvites();
  }catch{setInviteReceipt("That invite could not be accepted, so nothing changed. Please retry.");}
  setInviteBusy(false);
 };
 const revokeInviteAction=async(invite:any)=>{
  if(inviteBusy)return;
  setInviteBusy(true);
  try{
   const m=await import("../../services/teamInvites");
   if(await m.revokeBrandInvite(invite.id)){setInviteReceipt("Done \u2014 the pending invite for "+invite.email+" was revoked.");await refreshInvites();}
   else setInviteReceipt("That invite could not be revoked. Please retry.");
  }catch{setInviteReceipt("That invite could not be revoked. Please retry.");}
  setInviteBusy(false);
 };
 const pushAction=async(action:"enable"|"disable"|"test")=>{
  if(pushBusy)return;
  setPushBusy(true);
  try{
   const m=await import("../../services/pushNotifications");
   const result=action==="enable"?await m.enablePush():action==="disable"?await m.disablePush():await m.sendTestPush();
   setPushReceipt(result.message);
   const state=await m.getPushState();
   setPushLine(m.pushStateLine(state));
   setPushOn(state.subscribedHere&&state.preferenceOn===true);
  }catch{setPushReceipt("That push change could not be completed, so nothing changed. Please retry.");}
  setPushBusy(false);
 };
 const Icon=kind==="trend"?TrendingUp:kind==="analytics"?BarChart3:kind==="first_clip"?Film:kind==="plans"?Sparkles:kind.startsWith("scheduled")?Clock:kind.startsWith("settings_")?Sparkles:kind.startsWith("production_")?Film:Wallet;
 const sub=kind==="trend"?"Research in this workspace":kind==="analytics"?"Saved performance":kind==="credits"?"Account balance":kind==="first_clip"?"Free · setup + one 15-30s clip":kind.startsWith("scheduled")?"Real schedules · runs at the saved time":kind==="settings_redeem"?"One code, checked once · receipt here":kind==="settings_captions"?"One default for new productions · receipt here":kind==="settings_invite"?"One invite, saved for their email · receipt here":kind==="settings_push"?"Alerts on this device · receipt here":kind.startsWith("settings_")?"Not connected yet · nothing changed":kind.startsWith("production_")?"Real workspace records · viewing changes nothing":"Demo estimates · checkout unavailable";
 if(kind.startsWith("scheduled")&&schedDone)return <section className="v16-inline-insight" aria-label={title}><header><span className="v16-inline-icon"><Clock size={18}/></span><div><b>{title}</b><small>{schedReceipt||(liveTasks?liveTasks.length+" saved schedule"+(liveTasks.length===1?"":"s")+" · "+liveTasks.filter(t=>t.status==="active").length+" active":subtitle)}</small></div></header></section>;
 if(done&&!kind.startsWith("scheduled"))return <section className="v16-inline-insight" aria-label={title}><header><span className="v16-inline-icon"><Icon size={18}/></span><div><b>{title}</b><small>{pushReceipt||inviteReceipt||captionsReceipt||redeemReceipt||v16CardReceipt(kind,text)}</small></div></header><div className="v16-inline-actions"><button style={{minHeight:44}} onClick={()=>setDone(false)}>Show</button></div></section>;
 return <section className="v16-inline-insight" aria-label={title}>
  <header><span className="v16-inline-icon"><Icon size={18}/></span><div><b>{title}</b><small>{sub}</small></div></header>
  {kind==="credits"?<><strong className="v16-big-credit">{subtitle}</strong>{rows.map((r,i)=><p key={i}>{r}</p>)}<div className="v16-inline-actions"><button onClick={()=>onPrompt("Show plans")}>View plans</button><button onClick={()=>onPrompt("Credit refill")}>Refill credits</button></div></>:
  kind==="plans"||kind==="refill"?<><p>{subtitle}</p><div className="v16-plan-grid">{rows.slice(0,-1).map((r,i)=>{const [name,...tail]=r.split(" · ");return <article key={i}><b>{name}</b><p>{tail.join(" · ")}</p><small>Demo estimate · not final pricing</small></article>})}</div>{rows.length>0&&<p>{rows[rows.length-1]}</p>}<div className="v16-inline-info"><AlertTriangle size={16}/> Checkout unavailable — no payment will be taken and no receipt issued.</div><button className="v16-primary-card" disabled>{kind==="plans"?"Choose plan · checkout unavailable":"Refill · checkout unavailable"}</button>{kind==="refill"&&<div className="v16-inline-actions"><button onClick={()=>onPrompt("Show plans")}>Or view plans</button></div>}</>:
  kind.startsWith("scheduled")?<><p>{liveTasks&&kind!=="scheduled_create"?(liveTasks.length?liveTasks.length+" saved schedule"+(liveTasks.length===1?"":"s")+" \u00b7 "+liveTasks.filter(t=>t.status==="active").length+" active":"No schedules saved yet"):subtitle}</p>{liveTasks?(liveTasks.length?liveTasks.slice(0,6).map(t=><div key={t.id}><p>{scheduledTaskLine(t)}</p><div className="v16-inline-actions">{t.status==="active"?<button style={{minHeight:44}} disabled={schedBusy===t.id} onClick={()=>void schedAction(t,"paused")}>Pause</button>:<button style={{minHeight:44}} disabled={schedBusy===t.id} onClick={()=>void schedAction(t,"active")}>Resume</button>}<button style={{minHeight:44}} disabled={schedBusy===t.id} onClick={()=>void schedAction(t,"cancelled")}>Cancel schedule</button></div></div>):kind==="scheduled_create"?rows.map((r,i)=><p key={i}>{r}</p>):<p>Say: schedule a task to check trends every day at 9am.</p>):rows.map((r,i)=><p key={i}>{r}</p>)}{schedReceipt&&<p role="status">{schedReceipt}</p>}<div className="v16-inline-info"><Clock size={16}/> Spark checks every minute. A paused schedule will not run.</div><div className="v16-inline-actions"><button style={{minHeight:44}} onClick={()=>onPrompt("Show my scheduled tasks")}>Show my scheduled tasks</button><button style={{minHeight:44}} onClick={()=>setSchedDone(true)}>Done</button></div></>:
  kind==="settings_redeem"?<><p>{subtitle}</p>{rows.map((r,i)=><p key={i}>{r}</p>)}<label style={{display:"block"}}>Coupon code<input aria-label="Coupon code" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={redeemCode} onChange={e=>setRedeemCode(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")void redeemAction();}} placeholder="Enter your code" style={{display:"block",width:"100%",minHeight:44,marginTop:6,boxSizing:"border-box"}}/></label>{redeemReceipt&&<p role="status">{redeemReceipt}</p>}<button className="v16-primary-card" style={{minHeight:44}} disabled={redeemBusy||!redeemCode.trim()} onClick={()=>void redeemAction()}>{redeemBusy?"Checking code\u2026":"Redeem code"}</button></>:
  kind==="settings_captions"?<><p>{captionsOn===null?subtitle:"Captions are currently "+(captionsOn?"on":"off")+" for new productions."}</p>{rows.map((r,i)=><p key={i}>{r}</p>)}{captionsReceipt&&<p role="status">{captionsReceipt}</p>}<div className="v16-inline-actions"><button style={{minHeight:44}} disabled={captionsBusy||captionsOn===true} onClick={()=>void captionsAction(true)}>{captionsBusy?"Saving…":"Turn captions on"}</button><button style={{minHeight:44}} disabled={captionsBusy||captionsOn===false} onClick={()=>void captionsAction(false)}>Turn captions off</button></div></>:
  kind==="settings_invite"?<><p>{subtitle}</p>{rows.map((r,i)=><p key={i}>{r}</p>)}{inviteWaiting.map((inv:any)=><div key={inv.id}><p>An invite is waiting for your email: join {inv.brandName||"a brand"} as {inv.role}.</p><div className="v16-inline-actions"><button style={{minHeight:44}} disabled={inviteBusy} onClick={()=>void acceptInviteAction(inv)}>Accept invite</button></div></div>)}{inviteBrands.length>1&&<label style={{display:"block"}}>Brand<select aria-label="Brand" value={inviteBrandId} onChange={e=>setInviteBrandId(e.target.value)} style={{display:"block",width:"100%",minHeight:44,marginTop:6,boxSizing:"border-box",border:"1px solid rgba(128,128,128,.45)",borderRadius:10,padding:"0 10px",background:"transparent",color:"inherit"}}>{inviteBrands.map(b=><option key={b.id} value={b.id}>{b.label}</option>)}</select></label>}<label style={{display:"block"}}>Their email<input aria-label="Their email" type="email" autoComplete="off" spellCheck={false} value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")void inviteAction();}} placeholder="name@example.com" style={{display:"block",width:"100%",minHeight:44,marginTop:6,boxSizing:"border-box",border:"1px solid rgba(128,128,128,.45)",borderRadius:10,padding:"0 10px",background:"transparent",color:"inherit"}}/></label><label style={{display:"block"}}>Role<select aria-label="Role" value={inviteRole} onChange={e=>setInviteRole(e.target.value as "viewer"|"editor")} style={{display:"block",width:"100%",minHeight:44,marginTop:6,boxSizing:"border-box",border:"1px solid rgba(128,128,128,.45)",borderRadius:10,padding:"0 10px",background:"transparent",color:"inherit"}}><option value="editor">Editor — can see and update the brand</option><option value="viewer">Viewer — can see the brand</option></select></label>{inviteReceipt&&<p role="status">{inviteReceipt}</p>}<button className="v16-primary-card" style={{minHeight:44}} disabled={inviteBusy||!inviteBrandId||!inviteEmail.trim()} onClick={()=>void inviteAction()}>{inviteBusy?"Saving invite\u2026":inviteBrands.length?"Save invite":"Save invite · no brand you own found"}</button>{inviteSent.length>0&&<><p>Pending invites you sent:</p>{inviteSent.slice(0,5).map((inv:any)=><div key={inv.id}><p>{inv.email} · {inv.role} · pending</p><div className="v16-inline-actions"><button style={{minHeight:44}} disabled={inviteBusy} onClick={()=>void revokeInviteAction(inv)}>Revoke</button></div></div>)}</>}</>:
  kind==="settings_push"?<><p>{pushLine||subtitle}</p>{rows.map((r,i)=><p key={i}>{r}</p>)}{pushReceipt&&<p role="status">{pushReceipt}</p>}<div className="v16-inline-actions"><button style={{minHeight:44}} disabled={pushBusy||pushOn===true} onClick={()=>void pushAction("enable")}>{pushBusy?"Working…":"Turn push on"}</button><button style={{minHeight:44}} disabled={pushBusy||pushOn!==true} onClick={()=>void pushAction("disable")}>Turn push off</button><button style={{minHeight:44}} disabled={pushBusy||pushOn!==true} onClick={()=>void pushAction("test")}>Send test</button></div></>:
  kind.startsWith("settings_")?<><p>{subtitle}</p>{rows.map((r,i)=><p key={i}>{r}</p>)}<div className="v16-inline-info"><AlertTriangle size={16}/> Not connected yet — nothing was changed and no receipt was issued.</div><button className="v16-primary-card" disabled>Unavailable</button></>:
  kind.startsWith("production_")?<><p>{subtitle}</p>{rows.map((r,i)=><p key={i}>{r}</p>)}<div className="v16-inline-actions"><button className="v16-primary-card" onClick={()=>onPrompt("Show me the latest cut")}>Show latest cut</button><button onClick={onGallery}>Open Spark Studio</button></div></>:
  kind==="first_clip"?<><p>{subtitle}</p>{rows.map((r,i)=><p key={i}>{r}</p>)}<div className="v16-inline-actions"><button className="v16-primary-card" onClick={onGallery}>Open Spark Studio</button><button onClick={()=>onPrompt("Show plans")}>View plans</button></div></>:
  <><small>{subtitle}</small>{rows.map((r,i)=>{const [heading,...parts]=r.split(" · ");return <article className="v16-insight-row" key={i}><b>{heading}</b>{parts.length>0&&<p>{parts.join(" · ")}</p>}</article>})}{kind==="trend"&&<button className="v16-primary-card" onClick={()=>onPrompt("Help me develop an original idea from my saved research")}>Discuss ideas</button>}</>}
  {!kind.startsWith("scheduled")&&<div className="v16-inline-actions"><button style={{minHeight:44}} onClick={()=>setDone(true)}>Done</button></div>}
 </section>;
}
