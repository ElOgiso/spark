import React from "react";
export type ApprovedChatNavPage="production"|"workspace"|"library";
export function ApprovedMobileChatNav({onOpenPage,onChat,disabled=false}:{onOpenPage:(page:ApprovedChatNavPage)=>void;onChat:()=>void;disabled?:boolean}){
 return <nav className="spark-muse-approved-nav" aria-label="Spark navigation">
  <button type="button" disabled={disabled} aria-label="Home" onClick={()=>onOpenPage("production")}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 10.5 9-7.5 9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg><span>Home</span></button>
  <button type="button" disabled={disabled} aria-label="Projects" onClick={()=>onOpenPage("workspace")}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M8 4v16M16 4v16"/></svg><span>Projects</span></button>
  <button type="button" aria-label="Chat" aria-current="page" onClick={onChat}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5Z"/></svg><span>Chat</span></button>
  <button type="button" disabled={disabled} aria-label="Library" onClick={()=>onOpenPage("library")}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L6 21"/></svg><span>Library</span></button>
 </nav>
}
