import React,{useEffect,useMemo,useState} from "react";
import {useAuth} from "../../state/AuthContext";
import {useSpark} from "../../state/SparkContext";
import {hubWorkspaceReady,projectHubProduction} from "../chat/approved/approvedSettingsProjection";
import {safeChatMediaUrl,type ChatProductionCardView} from "../../services/production/ui/chatProductionCard";
import {Film,Play,Search,X} from "lucide-react";
import {effectiveBrandFilterId,isOtherBrandSelection,productionSectionVisibility,visionBrandLabels} from "./visionBrandLabels";
import "./spark-v16.css";

export type VisionSurface="home"|"studio"|"library"|"needs";
const poster=(c:ChatProductionCardView)=>safeChatMediaUrl(c.production.thumbnailUrl,"image")||c.scenes.find(s=>s.imageUrl)?.imageUrl;
const isReview=(c:ChatProductionCardView)=>!c.active&&(c.status==="Ready for Review"||c.review?.status==="Pending Review"||c.status==="Needs Edit");
const pct=(c:ChatProductionCardView)=>typeof c.production.generationProgress?.percent==="number"?Math.round(Math.max(0,Math.min(100,c.production.generationProgress.percent))):null;

export function SparkVisionScreens({surface,onSurface,onClose,onOpenStudio,onDiscuss,onReview,onLibrary,onOpenMenu}:{surface:VisionSurface;onSurface:(s:VisionSurface)=>void;onClose:()=>void;onOpenStudio:()=>void;onDiscuss:(t:string)=>void;onReview:()=>void;onLibrary:()=>void;onOpenMenu:()=>void}){
 const auth=useAuth(),spark=useSpark(),brandId=auth.brand?.id||"";
 const ready=hubWorkspaceReady({ownerId:auth.currentUser?.id,brandId,brandOwnerId:auth.brand?.owner_id,loadedBrandId:spark.workspaceLoad.brandId,status:spark.workspaceLoad.status,access:auth.accessStatus,authenticated:auth.isAuthenticated})&&spark.brand?.id===brandId;
 const {cards}=projectHubProduction(brandId,ready,spark.productions||[],spark.reviewItems||[],spark.publishJobs||[]);
 const [brandFilterId,setBrandFilterId]=useState<string|null>(null),[libFilter,setLibFilter]=useState("All"),[query,setQuery]=useState("");
 const [savedVoices,setSavedVoices]=useState<{name:string;note:string;audioUrl?:string}[]>([]);
 useEffect(()=>{ if(surface!=="library"||!brandId) return; let live=true;
  (async()=>{ try{
   const {listMediaAssetsByBrandId}=await import("../../backend/repositories/productionAssetRepository");
   const rows=(await listMediaAssetsByBrandId(brandId)).filter((r:any)=>/audio|voice/i.test(r.file_type||r.mime_type||"")&&r.is_active!==false);
   const {getSupabaseClient}=await import("../../backend/supabaseClient");
   const supabase=getSupabaseClient();
   const items=await Promise.all(rows.map(async(r:any)=>{
    let audioUrl:string|undefined;
    if(supabase&&r.storage_path){ const {data}=await supabase.storage.from(r.storage_bucket||"Spark").createSignedUrl(r.storage_path,60*60); audioUrl=data?.signedUrl||undefined; }
    const script=String(r.source_prompt||"").trim();
    return {name:script?script.slice(0,60):"Voiceover",note:r.source_tool||"Saved voiceover",audioUrl};
   }));
   if(live) setSavedVoices(items.reverse());
  }catch{ if(live) setSavedVoices([]); } })();
  return ()=>{live=false;};
 },[surface,brandId]);
 const brands=auth.brands?.length?auth.brands:(auth.brand?[auth.brand]:[]);
 const brandEntries=useMemo(()=>visionBrandLabels(brands),[brands]);
 const currentBrandLabel=brandEntries.find(e=>e.id===brandId)?.label||auth.brand?.name||"Spark";
 const selectedBrandId=effectiveBrandFilterId(brandFilterId,brands);
 const selectedBrandEntry=brandEntries.find(e=>e.id===selectedBrandId);
 const needs=cards.filter(isReview),running=cards.filter(c=>c.active||c.production.status==="Generating");
 const rest=cards.filter(c=>!running.includes(c)&&!needs.includes(c));
 const sections=productionSectionVisibility({ready,running:running.length,needs:needs.length,rest:rest.length});
 const name=(auth.profile?.display_name||"").split(" ")[0];
 const hour=new Date().getHours(),greet=hour<12?"Morning":hour<18?"Afternoon":"Evening";
 const row=(c:ChatProductionCardView,action?:React.ReactNode)=><article className="vision-row" key={c.production.id}>
   <button className="vision-row-main" onClick={onOpenStudio} aria-label={"Open "+(c.production.title||"production")+" in Studio"}>
    <span className="vision-thumb">{poster(c)?<img src={poster(c)} alt="" loading="lazy"/>:<Film size={26}/>}</span>
    <span className="vision-row-copy"><small>{currentBrandLabel.toUpperCase()} · {c.status.toUpperCase()}</small>
    <b>{c.production.title||"Untitled production"}</b>
    <span>{c.production.generationProgress?.message||(isReview(c)?"One look from you and Spark can lock it.":c.active?"Spark is directing this now.":c.status)}</span>
    {pct(c)!==null&&c.active&&<span className="vision-bar"><i style={{width:pct(c)+"%"}}/></span>}</span>
    {pct(c)!==null&&c.active&&<strong className="vision-pct">{pct(c)}%</strong>}</button>{action}</article>;
 const head=(title:string,sub:string)=><><header className="vision-top"><button type="button" className="vision-disc" aria-label="Open side menu" aria-haspopup="dialog" onClick={onOpenMenu}>≡</button><b>{title}</b><button className="vision-disc" aria-label="Back to chat" onClick={onClose}><X size={18}/></button></header>
  <h1 className="vision-h1">{title==="Home"?`${greet}${name?", "+name:""}.`:title}</h1><p className="vision-sub">{sub}</p></>;
 const empty=(t:string)=><p className="vision-empty">{ready?t:"Loading your workspace…"}</p>;

 const libraryItems=useMemo(()=>{
  const cast=(spark.characters||[]).filter((c:any)=>c?.name).map((c:any)=>({kind:"Cast",name:c.name,note:c.role||c.description||"Character",img:safeChatMediaUrl(c.characterSheetUrl||c.imageUrl||c.avatarUrl,"image")}));
  const assets=(spark.assets||[]).map((a:any)=>({kind:/voice|audio/i.test(a.type||a.kind||"")?"Voices":/brand|logo/i.test(a.type||a.name||"")?"Brand kits":"Sets",name:a.name||a.title||"Asset",note:a.type||a.kind||"Saved asset",img:safeChatMediaUrl(a.url||a.imageUrl||a.thumbnailUrl,"image")}));
  const kits=brandEntries.map(e=>({kind:"Brand kits",id:e.id,name:e.label,note:[e.brand.niche||"Brand workspace",e.id===brandId?"Current workspace":null].filter(Boolean).join(" · "),img:undefined as string|undefined}));
  const voices=savedVoices.map(v=>({kind:"Voices",name:v.name,note:v.note,img:undefined as string|undefined,audioUrl:v.audioUrl}));
  return [...cast,...voices,...assets,...kits].filter(i=>(libFilter==="All"||i.kind===libFilter)&&(i.name+" "+i.note).toLowerCase().includes(query.toLowerCase()));
 },[spark.characters,spark.assets,brandEntries,brandId,libFilter,query,savedVoices]);

 return <section className="vision-screen" aria-label={surface}>
  {surface==="home"&&<>{head("Home",`${brands.length} brand${brands.length===1?"":"s"} · ${running.length} production${running.length===1?"":"s"} running · ${needs.length} need${needs.length===1?"s":""} you.`)}
   {sections.showLoading&&empty("")}
   {sections.showNeeds&&<><div className="vision-section"><span>NEEDS YOU</span><button onClick={()=>onSurface("needs")}>Review all</button></div>
   {needs.slice(0,2).map(c=>row(c,<button className="vision-cta" onClick={()=>onSurface("needs")}>Review</button>))}</>}
   {sections.showRunning&&<><div className="vision-section"><span>RUNNING NOW</span><button onClick={()=>onSurface("studio")}>Studio</button></div>
   {running.map(c=>row(c))}</>}
   {sections.showRest&&<><div className="vision-section"><span>RECENT</span><button onClick={()=>onSurface("studio")}>All productions</button></div>{rest.slice(0,3).map(c=>row(c))}</>}
   {sections.showOverallEmpty&&empty("Nothing running yet — direct Spark in chat and productions appear here.")}</>}
  {surface==="studio"&&<>{head("Studio","Every production, every brand, one board.")}
   <div className="vision-chips"><button key="__all" aria-pressed={selectedBrandId===null} onClick={()=>setBrandFilterId(null)}>All brands</button>{brandEntries.map(e=><button key={e.id||e.label} aria-pressed={selectedBrandId===e.id} aria-label={e.label+(e.id===brandId?", current workspace":"")} title={e.label+(e.id===brandId?" (current workspace)":"")} onClick={()=>setBrandFilterId(e.id||null)}>{e.label}{e.duplicateName&&e.id===brandId?" · Current":""}</button>)}</div>
   {isOtherBrandSelection(selectedBrandId,brandId)?empty("Switch to "+(selectedBrandEntry?.label||"that brand")+" in the side menu to see its productions — Spark keeps each brand's work separate."): <>
   {sections.showLoading&&empty("")}
   {sections.showRunning&&<><div className="vision-section"><span>IN PRODUCTION</span></div>{running.map(c=>row(c))}</>}
   {sections.showNeeds&&<><div className="vision-section"><span>IN REVIEW</span></div>{needs.map(c=>row(c,<button className="vision-chip-btn" onClick={()=>onSurface("needs")}>Review</button>))}</>}
   {sections.showRest&&<><div className="vision-section"><span>ALL PRODUCTIONS</span></div>{rest.map(c=>row(c))}</>}
   {sections.showOverallEmpty&&empty("Your productions will appear here as Spark creates them.")}</>}</>}
  {surface==="library"&&<>{head("Library","Cast, sets, voices and brand kits — shared across every production.")}
   <label className="vision-search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search cast, sets, voices…" aria-label="Search library"/></label>
   <div className="vision-chips">{["All","Cast","Sets","Voices","Brand kits"].map(f=><button key={f} aria-pressed={libFilter===f} onClick={()=>setLibFilter(f)}>{f}</button>)}</div>
   <div className="vision-grid">{libraryItems.map((i,x)=>(i as any).audioUrl?<article key={i.kind+((i as any).id||i.name)+x} className="vision-card"><b>{i.name}</b><small>{i.kind} · {i.note}</small><audio src={(i as any).audioUrl} controls style={{width:"100%"}}/></article>:<button key={i.kind+((i as any).id||i.name)+x} className="vision-card" onClick={onLibrary}>{i.img?<img src={i.img} alt="" loading="lazy"/>:<span className="vision-card-blank"><Film size={28}/></span>}<b>{i.name}</b><small>{i.kind} · {i.note}</small></button>)}</div>
   {!libraryItems.length&&empty("Nothing saved here yet — cast, sets and voices Spark creates will live in your Library.")}</>}
  {surface==="needs"&&<>{head("Needs you",needs.length?`${needs.length} decision${needs.length===1?"":"s"}, then the studio runs itself.`:"Nothing needs you. The studio is running itself.")}
   {needs.map(c=><article className="vision-need" key={c.production.id}>
    <button className="vision-need-media" onClick={onOpenStudio} aria-label={"Watch "+(c.production.title||"cut")}>{poster(c)?<img src={poster(c)} alt="" loading="lazy"/>:<Film size={36}/>}<span className="vision-play"><Play size={22}/></span>{c.settings?.duration&&<em>{Math.floor(c.settings.duration/60)}:{String(Math.round(c.settings.duration%60)).padStart(2,"0")}</em>}</button>
    <small>{currentBrandLabel.toUpperCase()} · {c.status.toUpperCase()}</small><h2>{c.production.title||"Untitled production"}</h2>
    <p>{c.production.brief?.hook||"Spark is holding this cut for your decision. Nothing posts without your approval."}</p>
    <div className="vision-actions"><button className="vision-cta" onClick={onReview}>Approve in Review</button><button className="vision-ghost" onClick={()=>onDiscuss(c.production.title||"this cut")}>Request changes</button></div></article>)}
   {!needs.length&&empty("Approvals will appear here when a cut is ready for you.")}</>}
 </section>;
}
