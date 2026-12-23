import React,{useRef,useState} from "react";
import {useAuth} from "../../state/AuthContext";
import {useSpark} from "../../state/SparkContext";
import {hubWorkspaceReady,projectHubProduction} from "../chat/approved/approvedSettingsProjection";
import {safeChatMediaUrl,type ChatProductionCardView} from "../../services/production/ui/chatProductionCard";
import {ArrowLeft,Film,Play,Clapperboard,X,ImageIcon,MessageCircle} from "lucide-react";
import "./spark-v16.css";

function useCatalogue(){
 const auth=useAuth(),spark=useSpark(),brandId=auth.brand?.id||"";
 const ready=hubWorkspaceReady({ownerId:auth.currentUser?.id,brandId,brandOwnerId:auth.brand?.owner_id,loadedBrandId:spark.workspaceLoad.brandId,status:spark.workspaceLoad.status,access:auth.accessStatus,authenticated:auth.isAuthenticated})&&spark.brand?.id===brandId;
 return {auth,spark,ready,...projectHubProduction(brandId,ready,spark.productions||[],spark.reviewItems||[],spark.publishJobs||[])};
}
function Poster({card}:{card:ChatProductionCardView}){
 const poster=safeChatMediaUrl(card.production.thumbnailUrl,"image")||card.scenes.find(s=>s.imageUrl)?.imageUrl||safeChatMediaUrl(card.production.storyboardGridUrl,"image");
 return <div className="v16-poster">{poster?<img src={poster} alt="" loading="lazy"/>:<Film aria-hidden size={34}/>}</div>;
}

type RowId="production"|"review"|"posted";
const ROWS:{id:RowId;title:string;sub:string;empty:string}[]=[
 {id:"production",title:"In Production",sub:"Spark is making these now",empty:"Nothing in production in this selection."},
 {id:"review",title:"Ready for Review",sub:"Cuts Spark is holding for you",empty:"No cut is waiting for your review in this selection."},
 {id:"posted",title:"Posted",sub:"Verified publications only",empty:"Nothing posted in this selection yet."},
];

/**
 * Approved Spark v16 Studio: the studio floor for every production Spark is
 * making, directing and posting autonomously — not a watch shelf. Rows are
 * In Production / Ready for Review / Posted, fed only by actual owned
 * productions and verified publication receipts. Detail tabs are Scenes and
 * Assets; assets stay with the production, shown inline here.
 * (v16-gallery-* class names are retained only because spark-v16.css, outside
 * this change's scope, styles them; no user-facing copy says Gallery.)
 */
export function SparkV16Studio({onNavigate,onClose,onDiscuss}:{onNavigate:(path:string)=>void;onClose:()=>void;onDiscuss:(id:string,title:string)=>void}){
 const {auth,spark,ready,cards,receipts}=useCatalogue();
 const [chosen,setChosen]=useState<string|null>(null),[filter,setFilter]=useState("All"),[detail,setDetail]=useState<"Scenes"|"Assets">("Scenes"),[watching,setWatching]=useState(false);
 const videoRef=useRef<HTMLVideoElement|null>(null);
 const selected=cards.find(c=>c.production.id===chosen);
 const postedIds=new Set(receipts.map(r=>r.production.id));
 const series=spark.seriesList||[];
 const seriesFor=(c:ChatProductionCardView)=>series.find(x=>x.id===c.production.seriesId&&(!x.brandId||x.brandId===auth.brand?.id));
 const kind=(c:ChatProductionCardView)=>{const s=seriesFor(c);if(s?.productionType==="documentary")return "Documentaries";if(s&&["serialized_narrative","episodic_show"].includes(s.productionType||""))return "Series";if(c.production.targetDurationSec!==undefined&&c.production.targetDurationSec<=60)return "Shorts";if(s?.productionType==="standalone")return "Films";return "Production";};
 const isPosted=(c:ChatProductionCardView)=>postedIds.has(c.production.id)||c.production.status==="Published";
 const isReview=(c:ChatProductionCardView)=>!c.active&&(c.status==="Ready for Review"||c.review?.status==="Pending Review");
 const inRow=(c:ChatProductionCardView,row:RowId)=>row==="posted"?isPosted(c):row==="review"?isReview(c):!isPosted(c)&&!isReview(c)||c.active;
 const stage=(c:ChatProductionCardView,row?:RowId)=>{
  if(row==="posted"||(!row&&isPosted(c)&&!c.active&&!isReview(c)))return "Posted";
  if(row==="review"||isReview(c))return "Ready for Review";
  if(c.active||c.production.status==="Generating")return "In Production";
  return c.status;
 };
 /** What Spark is doing now, from saved state only — never invented progress. */
 const sparkNow=(c:ChatProductionCardView,row?:RowId)=>{
  if(c.pending||c.unknown)return "Holding here: generation is awaiting reconciliation, so Spark will not retry while the current job is unresolved.";
  if(c.active)return c.production.generationProgress?.message||(c.progress?.stage?"Spark is directing this production now — "+c.progress.stage+".":"Spark is directing this production now.");
  if(row==="posted"||isPosted(c))return "Posted and verified. The cut and its assets stay here in the Studio.";
  if(isReview(c))return "Cut assembled and holding for your review. Spark posts only after you approve it.";
  if(c.status==="Needs Edit"||c.review?.status==="Needs Edit")return "Waiting on your edit notes before Spark revises the cut.";
  if(c.status==="Approved")return "Approved. Spark prepares posting next and brings you the verified receipt.";
  if(c.status==="Failed"||c.status==="Cancelled")return "Stopped. Spark will not restart or spend again without your direction.";
  if(c.screenplayOnly)return "Screenplay saved. Spark is holding media generation until the screenplay is ready.";
  return "In production with Spark. Direct the next step in chat whenever you are ready.";
 };
 /** The one autonomous next step, honest about approval and spend gates. */
 const nextAction=(c:ChatProductionCardView,row?:RowId)=>{
  if(c.pending||c.unknown)return "Next autonomous step: reconcile the unresolved job, then report back — no retry, no new spend.";
  if(c.active)return "Next autonomous step: finish the current stage, then bring the cut to you for review.";
  if(row==="posted"||isPosted(c))return "Next: direct the next scene or episode with Spark.";
  if(isReview(c))return c.videoUrl?"Next: watch the cut and approve or direct changes; Spark posts only on your approval.":"Next: your review; Spark posts only on your approval.";
  if(c.status==="Needs Edit"||c.review?.status==="Needs Edit")return "Next: tell Spark what to change and Spark revises the cut.";
  if(c.status==="Approved")return "Next autonomous step: prepare the post, then show you the verified publication receipt.";
  if(c.status==="Failed"||c.status==="Cancelled")return "Next: review the blocker with Spark before anything restarts.";
  if(c.screenplayOnly)return "Next: finish the screenplay with Spark, then production begins.";
  return "Next autonomous step: continue production and bring you the next cut for review.";
 };
 const cardAction=(c:ChatProductionCardView,row:RowId)=>row==="review"&&c.videoUrl?"Watch cut":row==="posted"?"View production":c.active?"Continue production":"Open production";
 const open=(c:ChatProductionCardView,watch=false)=>{setChosen(c.production.id);setDetail("Scenes");setWatching(watch&&!!c.videoUrl);};
 const watchCut=()=>{setWatching(true);videoRef.current?.play().catch(()=>{});};
 const renderCard=(c:ChatProductionCardView,row:RowId)=><button type="button" className="v16-gallery-tile" key={row+"-"+c.production.id} onClick={()=>open(c,row==="review")} aria-label={"Open "+(c.production.title||"Untitled production")+", "+stage(c,row)+". Spark now: "+sparkNow(c,row)+" Next action: "+cardAction(c,row)}>
  <Poster card={c}/><span className="v16-status">{stage(c,row)}</span>
  <span className="v16-gallery-tile-copy"><b>{c.production.title||"Untitled production"}</b><small>{kind(c)} · {stage(c,row)}</small><small>Spark now: {sparkNow(c,row)}</small>
  {c.active&&typeof c.production.generationProgress?.percent==="number"&&<progress max={100} value={Math.max(0,Math.min(100,c.production.generationProgress.percent))}/>}
  <small>{cardAction(c,row)} →</small></span></button>;
 const visible=cards.filter(c=>filter==="All"||kind(c)===filter);
 const hero=visible.find(c=>inRow(c,"production"))||visible.find(c=>inRow(c,"review"))||visible[0];
 const heroRow:RowId=hero&&inRow(hero,"review")&&!inRow(hero,"production")?"review":hero&&isPosted(hero)&&!inRow(hero,"production")?"posted":"production";

 /** Assets that belong to this production, shown inline from saved data only. */
 const assetGroups=(c:ChatProductionCardView)=>{
  const p=c.production,brief=p.brief,gen=p.generatedAssets||brief?.generatedAssets;
  const seen=new Set<string>();
  const img=(label:string,url:unknown,note?:string)=>{const u=safeChatMediaUrl(url,"image");if(!u||seen.has(u))return null;seen.add(u);return{label,url:u,note,kind:"image" as const};};
  const aud=(label:string,url:unknown,note?:string)=>{const u=safeChatMediaUrl(url,"audio");if(!u||seen.has(u))return null;seen.add(u);return{label,url:u,note,kind:"audio" as const};};
  const cast=(seriesFor(c)?.characters||[]).map(ch=>img(ch.name,ch.characterSheetUrl,ch.role||ch.description)).filter(Boolean);
  const setProps=[
   ...Object.entries(gen?.locationPlates||{}).map(([n,u])=>img(n,u,"Set / location plate")),
   ...Object.entries(gen?.propSheets||{}).map(([n,u])=>img(n,u,"Prop sheet")),
   ...Object.entries(gen?.wardrobeSheets||{}).map(([n,u])=>img(n,u,"Wardrobe sheet")),
  ].filter(Boolean);
  const stills=[
   img("Storyboard",p.storyboardGridUrl||brief?.storyboardGridUrl||gen?.storyboardGridUrl,"Storyboard grid"),
   img("Poster",p.thumbnailUrl,"Production poster"),
   ...(gen?.thumbnails||[]).map(t=>img(t.concept||"Thumbnail",t.url||t.image,"Thumbnail")),
   ...(gen?.takeGrids||brief?.takeGrids||[]).map((u,i)=>img("Take grid "+(i+1),u,"Takes")),
   ...c.scenes.map(s=>img("Scene "+s.scene+" still",s.imageUrl,s.description)),
  ].filter(Boolean);
  const voiceScore=[
   aud("Voiceover",p.audioUrl||brief?.audioUrl||gen?.voiceoverUrl||p.generationProgress?.partialAssets?.voiceUrl,"Saved voice track"),
   ...(gen?.generatedAudio||[]).map((u,i)=>aud("Audio "+(i+1),u,"Voice / score")),
  ].filter(Boolean);
  return [
   {label:"Cast",items:cast},{label:"Set & props",items:setProps},
   {label:"Stills & storyboard",items:stills},{label:"Voice & score",items:voiceScore},
  ].filter(g=>g.items.length) as {label:string;items:{label:string;url:string;note?:string;kind:"image"|"audio"}[]}[];
 };

 return <section className="spark-v16-catalogue" data-view="studio" aria-label="Spark Studio — films Spark is making for you">
  {!selected&&<header className="v16-heading"><span className="v16-brand-icon">✦</span><div><h1>Spark Studio</h1><small>Your productions</small></div><button className="v16-round" aria-label="Close studio, back to chat" onClick={onClose}><X size={20}/></button></header>}
  {!ready?<div role="status" className="v16-empty"><h2>{spark.workspaceLoad.status==="error"?"Workspace unavailable":"Loading your workspace…"}</h2><p>No unverified production data will be shown.</p><button className="v16-button" onClick={()=>spark.refreshWorkspace()}>Retry</button></div>:
   selected?<section className="v16-gallery-detail">
    <div className="v16-detail-preview"><Poster card={selected}/><button className="v16-detail-back" onClick={()=>{setChosen(null);setWatching(false);}} aria-label="Back to studio"><ArrowLeft size={20}/></button>
     {selected.videoUrl&&<video ref={videoRef} controls playsInline autoPlay={watching} preload="metadata" poster={safeChatMediaUrl(selected.production.thumbnailUrl,"image")} src={selected.videoUrl} aria-label={"Watch the cut of "+(selected.production.title||"this production")}/>}</div>
    <div role="heading" aria-level={1} className="v16-film-title">{selected.production.title||"Untitled production"}</div>
    <p className="v16-muted">{kind(selected)} · {stage(selected)} {selected.settings.duration?` · ${selected.settings.duration}s`:""}{selected.videoUrl?" · "+selected.videoLabel:""}</p>
    <b className="v16-gallery-detail-status">{stage(selected)}</b>
    <section aria-label={"Spark's autonomous plan for "+(selected.production.title||"this production")}>
     <h2 className="v16-shelf-heading">Spark&rsquo;s autonomous plan</h2>
     <p className="v16-muted">Now: {sparkNow(selected)}</p>
     <p className="v16-muted">{nextAction(selected)}</p>
     {selected.active&&typeof selected.production.generationProgress?.percent==="number"&&<progress max={100} value={Math.max(0,Math.min(100,selected.production.generationProgress.percent))}/>}
    </section>
    {selected.videoUrl&&<button className="v16-button primary" onClick={watchCut}><Play size={16}/> Watch cut</button>}
    <button className={selected.videoUrl?"v16-button":"v16-button primary"} onClick={()=>onDiscuss(selected.production.id,selected.production.title||"Untitled production")}><MessageCircle size={16}/> Direct with Spark</button>
    <button className="v16-button" onClick={()=>setDetail("Assets")}><ImageIcon size={17}/> Cast, set, voice &amp; score</button>
    {(selected.production.brief?.hook||selected.production.brief?.scriptOutline)&&<p className="v16-gallery-synopsis">{selected.production.brief?.hook||selected.production.brief?.scriptOutline?.slice(0,420)}</p>}
    {selected.screenplayOutline&&<p className="v16-muted">Saved screenplay available in Spark.</p>}
    <div className="v16-gallery-detail-tabs" role="tablist" aria-label={(selected.production.title||"Production")+" sections"}>
     {(["Scenes","Assets"] as const).map(t=><button key={t} role="tab" aria-selected={detail===t} aria-pressed={detail===t} onClick={()=>setDetail(t)}>{t==="Assets"?"Cast & Assets":t}</button>)}
    </div>
    {detail==="Scenes"?<>
     {selected.scenes.map(s=><div className="v16-detail-row" key={s.scene}>{s.imageUrl&&<img src={s.imageUrl} alt="" loading="lazy"/>}<div><b>Scene {s.scene}</b><p>{s.description}</p>{s.videoUrl&&<video controls playsInline preload="metadata" src={s.videoUrl} className="v16-actual-video"/>}</div></div>)}
     {!selected.scenes.length&&<p className="v16-muted">No saved scene previews yet. Spark is making them in production.</p>}
    </>:<>
     {assetGroups(selected).map(g=><section key={g.label} aria-label={g.label}><h3 className="v16-shelf-heading">{g.label}</h3>
      {g.items.map(a=><div className="v16-detail-row" key={a.url}>{a.kind==="image"?<img src={a.url} alt="" loading="lazy"/>:null}<div><b>{a.label}</b>{a.note&&<p>{a.note}</p>}{a.kind==="audio"&&<audio controls preload="metadata" src={a.url}/>}</div></div>)}
     </section>)}
     {!assetGroups(selected).length&&<p className="v16-muted">No saved cast, set, voice or score assets for this production yet. They will appear here, with the production, as Spark makes them.</p>}
     <p className="v16-muted">Assets stay with the production — cast, set, voice and score, locked and well arranged.</p>
     <button className="v16-button" onClick={()=>onNavigate("/more/assets")}>Open full asset studio</button>
     {receipts.filter(r=>r.production.id===selected.production.id).map(r=><a key={r.job.id} className="v16-button" href={r.url} target="_blank" rel="noopener noreferrer">View verified publication</a>)}
    </>}
   </section>:
   <><div className="v16-filters" role="group" aria-label="Browse the studio">{["All","Films","Series","Shorts","Documentaries"].map(t=><button key={t} aria-pressed={filter===t} onClick={()=>setFilter(t)}>{t}</button>)}</div>
   {hero?<>
    <article className="v16-hero"><Poster card={hero}/><div className="v16-hero-copy">
     <span className="v16-status">{stage(hero,heroRow)}</span>
     <span className="v16-gallery-eyebrow">{hero.active?"Spark is directing":auth.brand?.name||"Spark"}</span>
     <div role="heading" aria-level={2} className="v16-film-title">{hero.production.title||"Untitled production"}</div>
     <p>{kind(hero)} · {stage(hero,heroRow)}</p>
     <p className="v16-muted">Spark now: {sparkNow(hero,heroRow)} {nextAction(hero,heroRow)}</p>
     {hero.videoUrl
      ?<button className="v16-button primary" onClick={()=>open(hero,true)}><Play size={15}/> Watch cut</button>
      :<button className="v16-button primary" onClick={()=>open(hero)}><Play size={15}/> Continue production</button>}
     <button className="v16-button" onClick={()=>onDiscuss(hero.production.id,hero.production.title||"Untitled production")}><MessageCircle size={15}/> Direct with Spark</button>
    </div></article>
    {ROWS.map(row=>{const items=visible.filter(c=>inRow(c,row.id));return <section key={row.id} aria-label={row.title}>
     <h2 className="v16-shelf-heading">{row.title} <small>{row.sub}</small></h2>
     <div className="v16-shelf">{items.map(c=>renderCard(c,row.id))}{!items.length&&<p className="v16-muted">{row.empty}</p>}</div>
    </section>;})}
    <p className="v16-muted">Spark makes, directs and posts autonomously — you approve the moments that matter. Tap any production for its scenes, assets and Spark&rsquo;s plan.</p>
   </>:<div className="v16-empty"><Clapperboard size={34}/><h2>{cards.length?"No matching productions":"Your studio starts here"}</h2><p>{cards.length?"Choose a different category.":"Your productions will appear here — in production, ready for review, and posted — as Spark creates them."}</p><button className="v16-button primary" onClick={onClose}>Back to Spark</button></div>}</>}
 </section>;
}
