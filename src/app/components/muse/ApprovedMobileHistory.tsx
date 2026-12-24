import React,{useEffect,useRef,useState} from "react";
import {Search,Plus,X,ChevronDown,ChevronRight,Check,MoreHorizontal,Bookmark,Images,Settings,Edit2,Trash2,Sparkles} from "lucide-react";
import type {ConversationSession} from "../../domain/types";
import "./approved-drawer.css";
import "./muse-chat-integration.css";
type Project={id:string;name:string;subtitle?:string;poster?:string};
type Group={label:string;sessions:ConversationSession[]};
export interface ApprovedMobileHistoryProps{
 open:boolean;projects:Project[];currentProject?:Project;groups:Group[];activeSessionId?:string|null;
 query:string;onQuery:(text:string)=>void;onClose:()=>void;onNewSession:()=>void;onSwitchSession:(id:string)=>void;
 onRename:(id:string,title:string)=>void;onDelete:(id:string)=>void;onSwitchProject:(id:string)=>void;onNewProject:()=>void;
 onOpenSettings:()=>void;onOpenLibrary:()=>void;onOpenAccount:()=>void;onOpenMemory:()=>void;
 profileName:string;blocked:boolean;creditBalance?:number|null;onOpenCredits?:()=>void;historyUnavailable?:boolean;
}
export function ApprovedMobileHistory(p:ApprovedMobileHistoryProps){
 const [projectsOpen,setProjectsOpen]=useState(false),[peek,setPeek]=useState<"memory"|"assets"|null>(null);
 const [action,setAction]=useState<{session:ConversationSession;mode:"menu"|"rename"|"delete"}|null>(null);
 const [title,setTitle]=useState("");
 const [pendingDelete,setPendingDelete]=useState<ConversationSession|null>(null);
 const deleteTimer=useRef<ReturnType<typeof setTimeout>|null>(null),pendingRef=useRef<ConversationSession|null>(null);
 const commitDelete=()=>{if(deleteTimer.current){clearTimeout(deleteTimer.current);deleteTimer.current=null;}const cur=pendingRef.current;pendingRef.current=null;setPendingDelete(null);if(cur)p.onDelete(cur.id);};
 const queueDelete=(session:ConversationSession)=>{commitDelete();pendingRef.current=session;setPendingDelete(session);deleteTimer.current=setTimeout(commitDelete,5600);};
 const undoDelete=()=>{if(deleteTimer.current){clearTimeout(deleteTimer.current);deleteTimer.current=null;}pendingRef.current=null;setPendingDelete(null);};
 useEffect(()=>()=>{if(deleteTimer.current)clearTimeout(deleteTimer.current);},[]);
 const closeRef=useRef<HTMLButtonElement>(null);
 const drawer=useRef<HTMLElement>(null);
 const actionRef=useRef<HTMLDivElement>(null);
 const longPress=useRef<ReturnType<typeof setTimeout>|null>(null);
 const clearPress=()=>{if(longPress.current){clearTimeout(longPress.current);longPress.current=null;}};
 useEffect(()=>{
  if(!p.open){setAction(null);setProjectsOpen(false);setPeek(null);commitDelete();return;}
  const before=document.activeElement as HTMLElement|null;
  if(action)actionRef.current?.querySelector<HTMLElement>("input,button:not([disabled])")?.focus();else closeRef.current?.focus();
  const onKey=(e:KeyboardEvent)=>{
   if(e.key==="Escape"){e.preventDefault();if(action)setAction(null);else p.onClose();}
   const focusRoot=action?actionRef.current:drawer.current;
   if(e.key==="Tab"&&focusRoot){
    const list=Array.from(focusRoot.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),[tabindex="0"]')).filter(x=>x.offsetParent);
    if(!list.length)return;
    if(e.shiftKey&&document.activeElement===list[0]){e.preventDefault();list[list.length-1]?.focus();}
    else if(!e.shiftKey&&document.activeElement===list[list.length-1]){e.preventDefault();list[0].focus();}
   }
  };
  document.addEventListener("keydown",onKey);
  return()=>{clearPress();document.removeEventListener("keydown",onKey);before?.focus({preventScroll:true});};
 },[p.open,action]);
 if(!p.open)return null;
 return <div className="spark-muse-drawer-host">
  <div className="drawer-scrim" onClick={p.onClose}/>
  <aside className="drawer" id="spark-muse-history" ref={drawer} role="dialog" aria-modal="true" aria-label="History and film projects"
   onPointerDown={e=>{(e.currentTarget as HTMLElement).dataset.swipeX=String(e.clientX);}}
   onPointerUp={e=>{const x=Number((e.currentTarget as HTMLElement).dataset.swipeX);if(Number.isFinite(x)&&x-e.clientX>72)p.onClose();}}>
   <div className="drawer-top">
    <button className="proj-btn" type="button" aria-label={`Current film project: ${p.currentProject?.name||"unavailable"}. Switch film project`} aria-expanded={projectsOpen} aria-controls="spark-muse-project-list" onClick={()=>setProjectsOpen(!projectsOpen)}>
     <span className="proj-poster" aria-hidden="true">{p.currentProject?.poster&&<img src={p.currentProject.poster} alt="" style={{width:"100%",height:"100%",objectFit:"cover",borderRadius:9}}/>}</span>
     <span className="proj-text"><b>{p.currentProject?.name||"Project unavailable"}</b><span className="proj-sub">{p.currentProject?.subtitle||"Spark"}</span></span>
     <ChevronDown className="proj-chev" size={15}/>
    </button>
    <button className="drawer-close" ref={closeRef} type="button" aria-label="Close history" onClick={p.onClose}><X size={18}/></button>
   </div>
   <div className={`proj-panel ${projectsOpen?"open":""}`} id="spark-muse-project-list" role="group" aria-label="Switch film project">
    {p.projects.map(project=><button key={project.id} type="button" role="radio" aria-checked={project.id===p.currentProject?.id} disabled={p.blocked} onClick={()=>{setProjectsOpen(false);p.onSwitchProject(project.id);}}><span className="proj-poster" aria-hidden="true"/>{project.name}{project.id===p.currentProject?.id&&<Check className="proj-check" size={17}/>}</button>)}
    <button type="button" disabled={p.blocked} onClick={p.onNewProject}><span className="proj-poster new" aria-hidden="true"><Plus size={15}/></span>New project</button>
   </div>
   <div className={`drawer-search ${p.query?"has-text":""}`}><Search size={18} aria-hidden/><input type="search" placeholder="Search chats" aria-label="Search chats" value={p.query} onChange={e=>p.onQuery(e.target.value)}/><button className="clear" type="button" aria-label="Clear search" onClick={()=>p.onQuery("")}><X size={14}/></button></div>
   <button className="new-session" type="button" disabled={p.blocked} onClick={p.onNewSession}><span className="plus"><Plus size={21}/></span><span>New session<small>Start a fresh conversation</small></span></button>
   <div className="drawer-scroll">
    {p.historyUnavailable&&<p className="drawer-empty show">History could not be verified. Local sessions may still be available.</p>}
    {p.groups.map(g=>({...g,sessions:g.sessions.filter(s=>s.id!==pendingDelete?.id)})).filter(g=>g.sessions.length).map(group=><div className="drawer-group" key={group.label}><h3>{group.label}</h3>{group.sessions.map(session=><div key={session.id} className={`session ${session.id===p.activeSessionId?"active":""}`}>
      <button className="session-main" type="button" disabled={p.blocked} onClick={()=>{if(!action)p.onSwitchSession(session.id);}} onPointerDown={()=>{clearPress();longPress.current=setTimeout(()=>setAction({session,mode:"menu"}),550)}} onPointerUp={clearPress} onPointerCancel={clearPress} onPointerMove={clearPress}><span className="live-dot"/><span className="s-text"><b>{session.title}</b>{session.subtitle&&<span className="s-sub">{session.subtitle}</span>}</span>{Number.isFinite(Date.parse(session.updatedAt))&&<span className="s-time">{new Date(session.updatedAt).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}</span>}</button>
      <button className="s-more" type="button" aria-label={`Actions for ${session.title}`} disabled={p.blocked} onClick={()=>setAction({session,mode:"menu"})}><MoreHorizontal size={19}/></button>
    </div>)}</div>)}
    {!p.groups.some(g=>g.sessions.some(s=>s.id!==pendingDelete?.id))&&<p className="drawer-empty show">No matching chats.</p>}
   </div>
   <div className="drawer-foot">
    <button className="drawer-entry" type="button" aria-expanded={peek==="memory"} aria-controls="muse-memory-peek" disabled={p.blocked} onClick={()=>setPeek(peek==="memory"?null:"memory")}><span className="e-ico"><Bookmark size={18}/></span><span><b>Memory</b><span className="e-sub">Saved rules and decisions</span></span><ChevronRight className="e-chev" size={17}/></button>
    {peek==="memory"&&<div className="drawer-peek open" id="muse-memory-peek"><button type="button" className="drawer-entry" onClick={p.onOpenMemory}>Manage memory <ChevronRight className="e-chev" size={17}/></button></div>}
    <button className="drawer-entry" type="button" aria-expanded={peek==="assets"} aria-controls="muse-assets-peek" disabled={p.blocked} onClick={()=>setPeek(peek==="assets"?null:"assets")}><span className="e-ico"><Images size={18}/></span><span><b>Assets</b><span className="e-sub">Cast, sets, voices, media</span></span><ChevronRight className="e-chev" size={17}/></button>
    {peek==="assets"&&<div className="drawer-peek open" id="muse-assets-peek"><button type="button" className="drawer-entry" onClick={p.onOpenLibrary}>Open full library <ChevronRight className="e-chev" size={17}/></button></div>}
    <button className="drawer-entry" type="button" onClick={p.onOpenSettings}><span className="e-ico"><Settings size={18}/></span><span><b>Settings</b></span><ChevronRight className="e-chev" size={17}/></button>
    {typeof p.creditBalance==="number"&&<button className="drawer-entry drawer-credits" type="button" onClick={p.onOpenCredits}><span className="e-ico"><Sparkles size={18}/></span><span><b>{p.creditBalance.toLocaleString()} credits</b><span className="e-sub">Tap for plans and refill</span></span><ChevronRight className="e-chev" size={17}/></button>}
    <button className="drawer-profile" type="button" onClick={p.onOpenAccount}><span className="avatar" aria-hidden="true">{p.profileName.slice(0,1).toUpperCase()}</span><span><b>{p.profileName}</b><span className="p-sub">{p.currentProject?.name||"Spark"}</span></span><ChevronRight size={17}/></button>
   </div>
  </aside>
  {action&&<><div className="action-scrim show" onClick={()=>setAction(null)}/><div className="action-sheet show" ref={actionRef} role="dialog" aria-modal="true" aria-label="Session actions" data-mode={action.mode}><div className="grab" aria-hidden/>
    {action.mode==="menu"?<div className="action-state state-menu"><h3>{action.session.title}</h3><p className="a-sub">Rename it, or remove it from your history.</p><button className="action-row" type="button" onClick={()=>{setTitle(action.session.title);setAction({...action,mode:"rename"})}}><span className="a-ico"><Edit2 size={18}/></span>Rename</button><button className="action-row danger" type="button" onClick={()=>setAction({...action,mode:"delete"})}><span className="a-ico"><Trash2 size={18}/></span>Delete chat</button><button className="action-cancel" type="button" onClick={()=>setAction(null)}>Cancel</button></div>:action.mode==="rename"?<div className="action-state state-rename"><h3>Rename chat</h3><p className="a-sub">Give it a name you will recognise later.</p><form onSubmit={e=>{e.preventDefault();if(title.trim())p.onRename(action.session.id,title.trim());setAction(null)}}><label className="rename-field"><input autoFocus maxLength={80} aria-label="Chat name" value={title} onChange={e=>setTitle(e.target.value)}/></label><button className="action-primary" type="submit" disabled={!title.trim()}>Save name</button><button className="action-cancel" type="button" onClick={()=>setAction(null)}>Cancel</button></form></div>:<div className="action-state state-delete"><h3>Delete this chat?</h3><p className="a-sub">This removes the conversation from your history. You can undo right after.</p><button className="action-primary danger" type="button" onClick={()=>{queueDelete(action.session);setAction(null)}}>Delete chat</button><button className="action-cancel" type="button" onClick={()=>setAction(null)}>Keep it</button></div>}
   </div></>}
  {pendingDelete&&<div className="toast show" role="status" aria-live="polite"><span>Deleted “{pendingDelete.title}”</span><button type="button" onClick={undoDelete}>Undo</button></div>}
 </div>
}
