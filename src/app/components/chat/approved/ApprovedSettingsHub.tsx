import React,{useState,useRef} from "react";
import {useAuth} from "../../../state/AuthContext";
import {useSpark} from "../../../state/SparkContext";
import {APPROVED_HUB_GROUPS,type ApprovedSettingsPage} from "./approvedSettingsDesign";
import {hubWorkspaceReady,projectHubProduction} from "./approvedSettingsProjection";
import {safeChatMediaUrl,type ChatProductionCardView} from "../../../services/production/ui/chatProductionCard";
import {openProductionReviewDetail} from "../../../services/production/homeReviewCardMedia";
import {normalizeSocialPlatform} from "../../../domain/sparkExperience";
import {isUuid} from "../../../backend/mappers/workspaceMappers";
import "./approvedSettingsHub.css";
export type {ApprovedSettingsPage} from "./approvedSettingsDesign";

const Arrow=()=> <svg className="e-chev" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>;
const Tag=({children,tone=""}:{children:React.ReactNode;tone?:string})=><span className={"hub-tag "+tone}>{children}</span>;
const Btn=({children,onClick,off=false,primary=false,title}:{children:React.ReactNode;onClick?:()=>void;off?:boolean;primary?:boolean;title?:string})=><button type="button" className={"hub-btn"+(primary?" primary":"")} disabled={off||!onClick} onClick={onClick} title={title}>{children}</button>;
const Note=({children}:{children:React.ReactNode})=><p className="hub-note">{children}</p>;
const Item=({label,sub,children,progress}:{label:React.ReactNode;sub?:React.ReactNode;children?:React.ReactNode;progress?:number})=><div className="hub-item"><div className="grow"><b>{label}</b>{sub!==undefined&&<span>{sub}</span>}{Number.isFinite(progress)&&<div className="hub-bar" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><i style={{width:Math.max(0,Math.min(100,progress!))+"%"}}/></div>}</div>{children}</div>;
const Switch=({label,sub,value,onToggle}:{label:string;sub:string;value:boolean|undefined;onToggle?:()=>void})=><div className="set-row"><div className="grow"><b>{label}</b><span>{sub}</span></div><button className="switch" type="button" role="switch" aria-label={label} aria-checked={value===undefined?"mixed":value} disabled={!onToggle} onClick={onToggle}/></div>;
const groups=APPROVED_HUB_GROUPS;

function useHub(){
 const auth=useAuth(),spark=useSpark();
 const brandId=auth.brand?.id||"";
 const ready=hubWorkspaceReady({ownerId:auth.currentUser?.id,brandId,brandOwnerId:auth.brand?.owner_id,loadedBrandId:spark.workspaceLoad.brandId,status:spark.workspaceLoad.status,access:auth.accessStatus,authenticated:auth.isAuthenticated})&&spark.brand?.id===brandId;
 return {auth,spark,brandId,ready,projection:projectHubProduction(brandId,ready,spark.productions||[],spark.reviewItems||[],spark.publishJobs||[])};
}
export function ApprovedSettingsHomeRows({onOpenPage,onResumeSetup}:{onOpenPage:(page:ApprovedSettingsPage)=>void;onResumeSetup?:()=>void}){
 const {auth,ready,projection}=useHub();
 const waiting=projection.cards.filter(c=>c.review?.status==="Pending Review"&&c.status==="Ready for Review").length;
 const drafts=projection.owned.filter(p=>p.brief?.scriptOutline);
 return <div className="spark-approved-hub hub-home on" data-approved-settings-home>{groups.map(group=><React.Fragment key={group.title}><h3>{group.title}</h3>{group.rows.map(row=>{
  const subtitle=row.page==="workspace"?(ready?auth.brand?.name:"Workspace unavailable"):row.page==="screenplay"?(ready?(drafts.length?drafts.length+" saved draft"+(drafts.length!==1?"s":""):"No saved draft"):"Drafts unavailable"):row.subtitle;
  return <button key={row.page} type="button" className="hub-row" onClick={()=>row.page==="welcome"&&onResumeSetup?onResumeSetup():onOpenPage(row.page)}><span className="e-ico" aria-hidden="true">{row.icon}</span><span><b>{row.label}</b><span className="e-sub">{subtitle}</span></span>{row.page==="production"&&ready&&waiting>0&&<Tag tone="wait">{waiting} waiting</Tag>}<Arrow/></button>
 })}</React.Fragment>)}</div>;
}

interface PanelProps {page:ApprovedSettingsPage;onBack:()=>void;onNavigate:(path:string)=>void;onResumeSetup?:()=>void;onDraftPrompt?:(prompt:string)=>void;readRepliesAloud?:boolean;onReadRepliesAloudChange?:(enabled:boolean)=>void;}
function ProductionRow({c,open}:{c:ChatProductionCardView;open:()=>void}){
 const percent=typeof c.production.generationProgress?.percent==="number"&&c.active?c.production.generationProgress.percent:undefined;
 const sub=c.screenplayOnly?"Screenplay draft · no media authorized":c.pending||c.unknown?"Provider status unresolved; retry blocked":c.production.generationProgress?.message||c.production.generationProgress?.stage||c.production.lastError||c.status;
 const blockedApproval=c.review?.status==="Pending Review"&&!c.canApprove&&!c.active&&!c.canRegenerate;
 return <Item label={c.production.title} sub={sub} progress={percent}><Tag tone={c.active?"wait":c.status==="Failed"||c.status==="Cancelled"?"bad":c.status==="Approved"?"ok":""}>{Number.isFinite(percent)?percent+"%":c.status}</Tag>{blockedApproval&&<Btn title={c.reason||"A verified finished master and QC are required before approval."}>Approve</Btn>}<Btn onClick={open} title="Open the existing exact production review to perform this action">{c.canCancel?"Cancel":c.canApprove?"Approve":c.canRegenerate?"Retry":"Open"}</Btn></Item>;
}
type LibraryKind="all"|"cast"|"voice"|"place"|"prop"|"scene"|"story";
const filters:{id:LibraryKind;label:string}[]=[{id:"all",label:"All"},{id:"cast",label:"Cast"},{id:"voice",label:"Voices"},{id:"place",label:"Locations"},{id:"prop",label:"Props"},{id:"scene",label:"Scenes"},{id:"story",label:"Story"}];
export function ApprovedSettingsPanel({page,onBack,onNavigate,onResumeSetup,onDraftPrompt,readRepliesAloud,onReadRepliesAloudChange}:PanelProps){
 const {auth,spark,ready,brandId,projection}=useHub();
 const [filter,setFilter]=useState<LibraryKind>("all"),[selectedLibraryId,setSelectedLibraryId]=useState<string|null>(null),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const scope=useRef("");scope.current=(auth.currentUser?.id||"")+":"+brandId;
 const nav=(path:string)=>()=>onNavigate(path);
 const review=(id:string)=>()=>openProductionReviewDetail(onNavigate,id);
 const draft=(text:string)=>onDraftPrompt?()=>onDraftPrompt(text):undefined;
 const read=ready;
 const savePin=async(id:string,pinned:boolean)=>{if(!read||busy||!isUuid(id)||!spark.memoryItems.some(m=>m.id===id))return;const old=scope.current;setBusy(true);setNotice("");try{const ok=await spark.pinMemoryItem(id,pinned,true);if(old===scope.current)setNotice(ok?"Memory saved.":"Memory change was not confirmed saved.");}catch{if(old===scope.current)setNotice("Memory change was not confirmed saved.");}finally{setBusy(false);}};
 const switchBrand=async(id:string)=>{if(!read||busy||!auth.brands.some(b=>b.id===id&&b.owner_id===auth.currentUser?.id))return;setBusy(true);try{await auth.switchBrand(id);}finally{setBusy(false);}};
 const label=groups.flatMap(g=>[...g.rows] as {page:ApprovedSettingsPage;label:string}[]).find(r=>r.page===page)?.label||"Settings";
 let content:React.ReactNode=null;
 if(!read&&!["account","access","support"].includes(page)){
  content=<><Note>{spark.workspaceLoad.status==="error"?"Workspace data could not be verified.":"Loading verified workspace data."}</Note><Btn onClick={spark.refreshWorkspace}>Retry</Btn></>;
 }else switch(page){
 case "production":{
  const active=projection.cards.filter(c=>c.active||c.status==="Drafting"||c.screenplayOnly);
  const attention=projection.cards.filter(c=>!active.includes(c)&&(c.review?.status==="Pending Review"||["Failed","Cancelled","Needs Edit","Ready for Review"].includes(c.status)));
  const done=projection.cards.filter(c=>!active.includes(c)&&!attention.includes(c));
  content=<>{[["Working now",active],["Needs you",attention],["Done",done]].map(([heading,items])=><React.Fragment key={heading as string}><h3>{heading as string}</h3>{(items as ChatProductionCardView[]).map(c=><ProductionRow key={c.production.id} c={c} open={review(c.production.id)}/>)}{(items as ChatProductionCardView[]).length===0&&<Note>No saved items.</Note>}</React.Fragment>)}<Note>Task controls open the existing production review with that exact task. Approval and retry use its existing quality, consent and credit gates. Recorded progress is not a live provider check.</Note></>;break;
 }
 case "library":{
  const library:{id:string;kind:LibraryKind;name:string;sub:string;image?:string;audio?:string;video?:string;open:()=>void}[]=[];
  for(const c of spark.characters||[])if(c.id&&(!c.brandId||c.brandId===brandId)){library.push({id:c.id,kind:"cast",name:c.name,sub:"Saved cast reference",image:safeChatMediaUrl(c.characterSheetUrl||c.imageUrl||c.avatarUrl,"image"),open:nav("/my-spark")});if(c.voice?.voiceId||c.voice?.previewUrl)library.push({id:c.id+":voice",kind:"voice",name:c.voice.name||c.name,sub:"Saved voice reference",audio:safeChatMediaUrl(c.voice.previewUrl,"audio"),open:nav("/my-spark")});}
  const place=safeChatMediaUrl(spark.brand.locationPlateUrl,"image");if(place)library.push({id:"location",kind:"place",name:"Workspace location",sub:"Saved location reference",image:place,open:nav("/my-spark")});
  for(const c of projection.cards){
   const p=c.production;
   if(c.screenplayOutline||p.brief?.scriptOutline)library.push({id:p.id+":script",kind:"story",name:p.title,sub:"Saved screenplay",open:draft("Show me the saved screenplay for "+p.title)||review(p.id)});
   for(const scene of c.scenes){if(scene.imageUrl||scene.videoUrl)library.push({id:p.id+":"+scene.scene,kind:"scene",name:p.title+" · Scene "+scene.scene,sub:"Saved scene preview",image:scene.imageUrl,video:scene.videoUrl,open:review(p.id)});}
   if(c.screenplayOnly)continue;
   const assets=p.generatedAssets||p.brief?.generatedAssets;
   for(const [kind,map] of [["prop",assets?.propSheets],["place",assets?.locationPlates],["cast",assets?.wardrobeSheets]] as const){
     for(const [tag,url] of Object.entries(map||{})){
       const image=safeChatMediaUrl(url,"image");
       if(image)library.push({id:p.id+":"+kind+":"+tag,kind,name:(p.assetBible||p.brief?.assetBible||[]).find(a=>a.tag===tag)?.label||tag,sub:"Saved production reference · "+p.title,image,open:review(p.id)});
     }
   }
   const audio=safeChatMediaUrl(assets?.voiceoverUrl||p.audioUrl,"audio");
   if(audio)library.push({id:p.id+":voice",kind:"voice",name:p.title,sub:"Saved production audio",audio,open:review(p.id)});
  }
  const selected=library.find(l=>l.id===selectedLibraryId);
  content=<><div className="hub-chips" role="group" aria-label="Filter library">{filters.map(f=><button key={f.id} type="button" aria-pressed={filter===f.id} onClick={()=>{setFilter(f.id);setSelectedLibraryId(null);}}>{f.label}</button>)}</div><div className="lib-grid">{library.filter(l=>filter==="all"||filter===l.kind).map(l=><button className="lib-card" type="button" key={l.id} onClick={()=>{if(l.image||l.audio||l.video)setSelectedLibraryId(l.id);else l.open();}}>{l.image?<img className="hub-img" alt="" loading="lazy" src={l.image}/>:<span className="thumb" aria-hidden="true"/>}<span className="meta"><b>{l.name}</b><span>{l.sub}</span></span></button>)}</div>{selected&&<div className="hub-item"><div className="grow"><b>{selected.name}</b><span>{selected.sub}</span>{selected.video?<video className="hub-preview" src={selected.video} controls playsInline preload="none"/>:selected.image?<img className="hub-preview" src={selected.image} alt={selected.name}/>:null}{selected.audio&&<audio className="hub-audio" src={selected.audio} controls preload="none"/>}<Btn onClick={selected.open}>Open</Btn></div><Btn onClick={()=>setSelectedLibraryId(null)}>Close</Btn></div>}{!library.some(l=>filter==="all"||filter===l.kind)&&<Note>No saved references in this category. Use the existing asset library to manage private files.</Note>}<Item label="Open full library" sub="Existing private asset storage"><Btn onClick={nav("/more/assets")}>Open</Btn></Item><h3>Memory</h3>{(spark.memoryItems||[]).filter(m=>!m.archived&&isUuid(m.id)).map(m=><Item key={m.id} label={m.text} sub={m.pinned?"Pinned":"Saved memory"}><Btn off={busy} onClick={()=>void savePin(m.id,!m.pinned)}>{m.pinned?"Unpin":"Pin"}</Btn><Btn onClick={nav("/more/memory")} title="Open the existing Memory manager to delete this rule">Delete</Btn></Item>)}<Item label="Manage memory" sub="Review and remove saved rules"><Btn onClick={nav("/more/memory")}>Open</Btn></Item><Note>Only saved workspace assets and memory are shown. No generated or duplicate files.</Note></>;break;
 }
 case "screenplay":{
  content=<>{projection.owned.filter(p=>p.brief?.scriptOutline).map(p=><React.Fragment key={p.id}><h3>{p.title}</h3><Item label="Saved screenplay" sub={p.brief?.scriptOutline?.slice(0,240)}><Btn onClick={draft("Show me the saved screenplay for "+p.title)||review(p.id)}>Edit line</Btn></Item><h3>Shots</h3>{(p.scenes||[]).map((s,i)=><Item key={i} label={"Shot "+s.scene} sub={s.description+" · "+s.duration}><Btn onClick={draft("Show me shot "+s.scene+" of "+p.title)||review(p.id)}>Notes</Btn></Item>)}</React.Fragment>)}{!projection.owned.some(p=>p.brief?.scriptOutline)&&<Note>No saved screenplay or shot list yet.</Note>}<Note>Open the actual saved draft in chat or the existing review. This page is a map, not a separate editor.</Note></>;break;
 }
 case "research":{
  content=<><h3>Sources for this project</h3>{(spark.researchSources||[]).filter(s=>isUuid(s.id)).map(s=><Item key={s.id} label={s.displayName||s.username||s.platform} sub={s.url}><Tag tone={s.status==="active"?"ok":s.status==="error"?"bad":"wait"}>{s.status==="active"?"Saved":s.status}</Tag></Item>)}<Item label="Add a source" sub="Register a link through the existing research workflow"><Btn onClick={draft("Add this research source: ")||nav("/my-spark")}>Add</Btn></Item><Note>Saved sources are not automatically citations. Research analysis requires verified evidence; unavailable analysis is not synthesized.</Note></>;break;
 }
 case "channels":{
  const platforms=["YouTube","TikTok","Instagram","X"];
  content=<><h3>Connections</h3>{platforms.map(p=>{const a=spark.accounts.find(a=>normalizeSocialPlatform(a.platform)===normalizeSocialPlatform(p));return <Item key={p} label={p} sub={a?.status==="connected"?"Saved connection · "+a.handle:a?.status==="needs_reconnect"?"Reconnect required":"Not connected"}><Btn onClick={nav("/more/accounts")}>{a?.status==="connected"?"Manage":"Connect"}</Btn></Item>})}<h3>Release</h3><Item label="Plan" sub="Open existing calendar and planning"><Btn onClick={nav("/calendar")}>Open</Btn></Item><Item label="Export" sub={projection.jobs.filter(j=>j.status==="Export Ready").length+" saved export-ready jobs"}><Btn onClick={nav("/review")}>Open</Btn></Item><Item label="Private draft" sub="Not confirmed unless the platform provides a separate draft receipt"><Tag>Unverified</Tag></Item><Item label="Scheduled" sub={projection.jobs.filter(j=>j.status==="Scheduled"&&Number.isFinite(Date.parse(j.scheduledTime))).length+" recorded scheduled jobs"}><Btn onClick={nav("/calendar")}>Open</Btn></Item><Item label="Published receipt" sub={projection.receipts.length?projection.receipts.length+" verified receipt(s)":"None yet"}><Tag tone={projection.receipts.length?"ok":""}>{projection.receipts.length? "Verified":"None yet"}</Tag></Item>{projection.receipts.map(r=><Item key={r.job.id} label={r.production.title} sub={<a href={r.url} target="_blank" rel="noopener noreferrer">Open verified post</a>}><Tag tone="ok">{r.job.platform}</Tag></Item>)}<Note>Planning, export, private draft, schedule and verified public post are distinct. These controls do not publish.</Note></>;break;
 }
 case "analytics":{
  content=<><Note>Observed channel performance is available from the existing Analytics view. Unavailable metrics are not shown as zero.</Note><div className="ana-stats">{["Views","Watch time","New followers"].map(l=><div key={l}><b>—</b><span>{l}</span></div>)}</div><h3>Top release</h3><Item label={projection.receipts.length?"Ranking unavailable":"Nothing published with a verified receipt yet"} sub="Open Analytics to view connected account performance"><Btn onClick={nav("/analytics")}>Open</Btn></Item></>;break;
 }
 case "workspace":{
  content=<><h3>Current project</h3>{auth.brands.filter(b=>b.owner_id===auth.currentUser?.id).map(b=><Item key={b.id} label={b.name} sub={b.id===brandId?"Current workspace":"Saved workspace"}>{b.id===brandId?<Tag tone="ok">Active</Tag>:<Btn off={busy} onClick={()=>void switchBrand(b.id)}>Switch</Btn>}</Item>)}<Item label="New project" sub="Open the existing workspace creation flow"><Btn onClick={()=>auth.openCreateWorkspaceModal()}>New</Btn></Item><Note>Switching projects preserves each saved workspace and its chat history. Workspace creation uses the existing authenticated flow.</Note></>;break;
 }
 case "roles":{
  content=<><Item label={auth.profile?.display_name||auth.currentUser?.email||"Owner"} sub="Authenticated workspace owner"><Tag tone="ok">Owner</Tag></Item>{["Editor","Reviewer","Viewer"].map(r=><Item key={r} label={r} sub="Invitation and role enforcement are not available from this panel"><Btn title="Team invitations are not available yet">Invite</Btn></Item>)}<Note>Team management is not confirmed server-authoritative. No invitation or role change is simulated.</Note></>;break;
 }
 case "credits":{
  content=<><Item label="Balance" sub="Saved account credit balance"><Tag>{typeof auth.profile?.credit_balance==="number"?auth.profile.credit_balance:"Unavailable"}</Tag></Item><h3>Quality</h3><div className="hub-seg" role="group" aria-label="Generation quality">{["Fast","Balanced","Best"].map(l=><button key={l} type="button" disabled aria-pressed={false}>{l}</button>)}</div><Note>Quality presets do not yet have a verified one-to-one provider/cost mapping. Use existing production controls.</Note><Item label="Production settings" sub="Existing video format and generation controls"><Btn onClick={nav("/more/production-settings")}>Open</Btn></Item><Switch label="Ask before spending" sub="Always on. Every generation shows its credit cost and waits for your approval; this cannot be turned off." value={true}/><Switch label="Ask before voice generation" sub="Always on. Voice generation uses the same cost and confirmation gate as every other generation." value={true}/><Item label="Credit controls" sub="Manage the existing cost limits"><Btn onClick={nav("/more/credit-control")}>Open</Btn></Item><Item label="Redeem a code" sub="Not available yet: there is no code redemption in Spark today"><Btn title="Code redemption is not available yet">Redeem</Btn></Item></>;break;
 }
 case "account":{
  content=<><Item label={auth.profile?.display_name||auth.currentUser?.email||"Account"} sub={auth.isAuthenticated?"Signed in":"Not signed in"}><Tag tone={auth.isAuthenticated?"ok":""}>{auth.isAuthenticated?"Verified":"Unavailable"}</Tag></Item><Switch label="Use my projects to improve Spark" sub="Not available yet: Spark has no consent control for this, so nothing here can change it." value={undefined}/><Item label="Export my data" sub="Exports your chat and memory from chat, where you can review it first"><Btn onClick={draft("Export my memory")}>Export</Btn></Item><Item label="Terms & account approval" sub={auth.isOnboardingComplete?"Account onboarding completed":"Account onboarding not completed"}><Tag tone={auth.isOnboardingComplete?"ok":"wait"}>{auth.isOnboardingComplete?"Completed":"Pending"}</Tag></Item><Item label="Delete account" sub="Starts in chat with a confirmation step; this tap deletes nothing"><Btn onClick={draft("Delete my account")}>Delete</Btn></Item><Item label="Privacy" sub="Existing account privacy controls"><Btn onClick={nav("/more/privacy")}>Open</Btn></Item></>;break;
 }
 case "access":{
  const reduce=typeof window!=="undefined"&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  content=<><h3>Text size</h3><div className="hub-seg" role="group" aria-label="Text size">{["Small","Comfortable","Large"].map(l=><button type="button" key={l} disabled aria-pressed={false}>{l}</button>)}</div><Note>App-wide text size controls are not wired; use device accessibility settings.</Note><Switch label="Reduce motion" sub="Follows the device’s accessibility setting." value={reduce}/><Switch label="Captions on previews" sub="Not a global setting yet: captions depend on each saved media asset." value={undefined}/><Switch label="Read replies aloud" sub={onReadRepliesAloudChange?"Existing voice preference":"Voice preference is available in the main chat controls."} value={!!readRepliesAloud} onToggle={onReadRepliesAloudChange?()=>onReadRepliesAloudChange(!readRepliesAloud):undefined}/></>;break;
 }
 case "support":content=<><Item label="Help & guides" sub="Existing support page"><Btn onClick={nav("/more/support")}>Open</Btn></Item><Item label="Contact support" sub="Existing support options"><Btn onClick={nav("/more/support")}>Contact</Btn></Item><Item label="Terms of service" sub="Read the existing Terms"><Btn onClick={nav("/terms")}>Read</Btn></Item><Item label="Privacy policy" sub="Read the existing Privacy policy"><Btn onClick={nav("/privacy")}>Read</Btn></Item><Item label="Content & licences" sub="Existing legal information"><Btn onClick={nav("/more/legal")}>Read</Btn></Item></>;break;
 case "welcome":content=<><Item label="First-run welcome" sub="Resume optional setup in the existing conversation"><Btn onClick={onResumeSetup}>Open</Btn></Item></>;break;
 }
 return <section className="spark-approved-hub hub-panel on" aria-label={label} data-approved-settings-panel={page}><button type="button" className="hub-back" onClick={onBack}>‹ Settings</button>{notice&&<p className="hub-note" role="status">{notice}</p>}{content}</section>;
}
