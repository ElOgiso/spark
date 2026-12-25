import React,{useEffect,useRef,useState} from "react";
import {ApprovedSettingsHomeRows,ApprovedSettingsPanel,type ApprovedSettingsPage} from "../chat/approved/ApprovedSettingsHub";
import {applyTheme,getStoredTheme,THEME_OPTIONS} from "../../theme";
export type {ApprovedSettingsPage} from "../chat/approved/ApprovedSettingsHub";
function LockedSwitch({label,description,value}:{label:string;description:string;value?:boolean}){
 return <div className="set-row"><div className="grow"><b>{label}</b><span>{description}</span></div><button className="switch" type="button" role="switch" aria-label={label} aria-checked={value===undefined?"mixed":value} aria-disabled="true" disabled/></div>
}
// A real settings switch: flips immediately, the caller persists to the
// existing backend authority and returns a verified receipt; on failure
// the switch stays where it was and the reason is shown inline.
function LiveSwitch({label,description,value,busy,onToggle}:{label:string;description:string;value:boolean;busy?:boolean;onToggle:()=>void}){
 return <div className="set-row"><div className="grow"><b>{label}</b><span>{description}</span></div><button className="switch" type="button" role="switch" aria-label={label} aria-checked={value} aria-busy={busy||undefined} disabled={busy} onClick={onToggle}/></div>
}
export function ApprovedChatSettingsOverlay(p:{notice?:string;page:"home"|ApprovedSettingsPage;onClose:()=>void;onOpenPage:(page:"home"|ApprovedSettingsPage)=>void;onNavigate:(path:string)=>void;onResumeSetup:()=>void;onDraftPrompt:(prompt:string)=>void;onExitChat?:()=>void;consentBlocked:boolean;brandApproval?:boolean;onBrandApprovalChange?:(next:boolean)=>Promise<boolean>;historyVerified:boolean;readRepliesAloud?:boolean;onReadRepliesAloudChange?:(enabled:boolean)=>void}){
 const [appearance,setAppearance]=useState(false);
 const [postingBusy,setPostingBusy]=useState(false);
 const [postingConfirm,setPostingConfirm]=useState(false);
 const [postingReceipt,setPostingReceipt]=useState("");
 const askBeforePosting=p.brandApproval!==false;
 const setAskBeforePosting=async(next:boolean)=>{
  if(!p.onBrandApprovalChange||postingBusy)return;
  setPostingBusy(true);setPostingReceipt("");
  try{
   const ok=await p.onBrandApprovalChange(next);
   setPostingReceipt(ok?(next?"Saved. Spark will ask before posting.":"Saved. Spark can post without asking each time."):"Could not save. Nothing was changed; please retry.");
   if(ok)setPostingConfirm(false);
  }catch{setPostingReceipt("Could not save. Nothing was changed; please retry.");}
  finally{setPostingBusy(false);}
 };
 const close=useRef<HTMLButtonElement>(null),sheet=useRef<HTMLElement>(null);
 useEffect(()=>{
  const before=document.activeElement as HTMLElement|null;close.current?.focus();
  const handler=(e:KeyboardEvent)=>{
   if(e.key==="Escape"){e.preventDefault();p.onClose();}
   if(e.key==="Tab"&&sheet.current){const controls=Array.from(sheet.current.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),[tabindex="0"]')).filter(el=>el.offsetParent);
    if(e.shiftKey&&document.activeElement===controls[0]){e.preventDefault();controls[controls.length-1]?.focus();}
    else if(!e.shiftKey&&document.activeElement===controls[controls.length-1]){e.preventDefault();controls[0]?.focus();}
   }
  };
  document.addEventListener("keydown",handler);return()=>{document.removeEventListener("keydown",handler);before?.focus({preventScroll:true});};
 },[p.page,appearance]);
 useEffect(()=>{sheet.current?.scrollTo({top:0});},[appearance,p.page]);
 return <div className="spark-muse-settings-overlay">
  <div className="spark-muse-settings-scrim" onClick={p.onClose}/>
  <aside className="spark-muse-settings-sheet" ref={sheet} role="dialog" aria-modal="true" aria-label="Settings">
   <div className="sheet-head"><h2>{appearance?"Appearance & theme":"Settings"}</h2><button className="icon-btn" ref={close} type="button" aria-label="Close settings" onClick={p.onClose}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div>
   {appearance?<><button type="button" className="hub-btn" onClick={()=>setAppearance(false)}>‹ Back to settings</button><p className="sub">Choose the approved new interface or the original app.</p><div className="v16-theme-list">{THEME_OPTIONS.map(t=><button key={t.id} type="button" aria-pressed={getStoredTheme()===t.id} onClick={()=>{applyTheme(t.id);p.onClose();}}><b>{t.id==="spark_chat"?"Spark Chat · New design":t.name+" · Original app"}</b><small>{t.desc}</small></button>)}</div></>:<>
   {p.notice&&<p role="status" className="sub">{p.notice}</p>}
   {p.consentBlocked?<><p className="sub">Review the existing agreements before using production tools or publishing.</p><button type="button" className="rounded-xl px-4 py-3 bg-purple-600 text-white" onClick={p.onResumeSetup}>Review agreements in chat</button></>:
   p.page==="home"?<>
    <p className="sub">Simple switches, in plain words. Super Spark only asks when something is about to happen.</p>
    <h3>Approvals</h3>
    <LockedSwitch label="Ask before generating" description="Always on. The existing production and credit gates show the cost and ask before credits are spent; this cannot be turned off here." value={true}/>
    {p.onBrandApprovalChange?<>
     <LiveSwitch label="Ask before posting" description={askBeforePosting?"Spark asks for your approval before anything is published.":"Spark can publish without asking each time (autonomous mode)."} value={askBeforePosting} busy={postingBusy} onToggle={()=>{if(askBeforePosting)setPostingConfirm(true);else void setAskBeforePosting(true);}}/>
     {postingConfirm&&<div className="set-row" role="alertdialog" aria-label="Turn off ask before posting"><div className="grow"><b>Post without asking?</b><span>Autonomous mode lets Spark publish without asking each time. You can turn this back on here anytime.</span></div><button type="button" className="hub-btn" disabled={postingBusy} onClick={()=>setPostingConfirm(false)}>Keep asking</button><button type="button" className="hub-btn" disabled={postingBusy} onClick={()=>void setAskBeforePosting(false)}>Turn off</button></div>}
     {postingReceipt&&<p role="status" className="sub">{postingReceipt}</p>}
    </>:<LockedSwitch label="Ask before posting" description="Workspace publishing approval is unavailable until your workspace is verified." value={p.brandApproval}/>}
    <h3>Conversation</h3>
    <LockedSwitch label="Tell me when a task finishes" description="Finished tasks report back in chat and in Super Spark's activity. Push notifications are not available yet, so there is nothing to switch here."/>
    <LockedSwitch label="Save drafts automatically" description={p.historyVerified?"Always on. Your message draft is saved on this device as you type, and finished messages are saved to your history.":"Always on for drafts. Your message draft is saved on this device as you type; remote history saves are not verified in this session."} value={true}/>
    <ApprovedSettingsHomeRows onOpenPage={p.onOpenPage} onResumeSetup={p.onResumeSetup}/>
    <button type="button" className="set-theme-row" onClick={()=>setAppearance(true)}><span>Appearance &amp; theme</span><small>{THEME_OPTIONS.find(t=>t.id===getStoredTheme())?.name}</small><span aria-hidden>›</span></button>
   </>:<><ApprovedSettingsPanel key={p.page} page={p.page} onBack={()=>p.onOpenPage("home")} onNavigate={p.onNavigate} onResumeSetup={p.onResumeSetup} onDraftPrompt={p.onDraftPrompt} readRepliesAloud={p.readRepliesAloud} onReadRepliesAloudChange={p.onReadRepliesAloudChange}/>{p.page==="workspace"&&p.onExitChat&&<div className="spark-approved-hub hub-item"><div className="grow"><b>Close Chat</b><span>Return to the existing workspace.</span></div><button type="button" className="hub-btn" onClick={p.onExitChat}>Close Chat</button></div>}</>}
   </>}
  </aside>
 </div>
}
