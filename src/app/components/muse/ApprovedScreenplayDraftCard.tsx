import React,{useState,useId} from "react";
import type {ChatProductionCardView} from "../../services/production/ui/chatProductionCard";
export function ApprovedScreenplayDraftCard({view,receiptSaved,onRevise}:{view:ChatProductionCardView;receiptSaved:boolean;onRevise:(prompt:string)=>void}){
 const [open,setOpen]=useState(false),id=useId();
 const body=view.screenplayOutline?.trim()||"";
 const title=view.production.title;
 const saved=receiptSaved&&!!body;
 const preview=body.length>680?body.slice(0,680).replace(/\s+\S*$/,"")+"…":body;
 const lines=(open?body:preview).split("\n");
 return <section className="spark-muse-screenplay-card" aria-label="Screenplay draft">
  <div className="spark-muse-script-head">
   <div className="spark-muse-script-icon" aria-hidden="true"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg></div>
   <div className="spark-muse-script-label"><b>Screenplay draft</b><span>{title}</span></div>
   <span className={`spark-muse-script-tag ${saved?"is-saved":""}`}>{saved?<><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4.5 12.5 5 5 10-11"/></svg>Saved</>:body?"Draft":"Unavailable"}</span>
  </div>
  <div className="spark-muse-script-body" id={id}>
   {body?lines.map((line,i)=>!line.trim()?<div key={i} className="script-break"/>:/^(INT\.|EXT\.|INT\/EXT\.|I\/E\.)\s/i.test(line)?<div key={i} className="slug">{line}</div>:<p key={i}>{line}</p>):<p>Screenplay text is unavailable.</p>}
  </div>
  <div className="spark-muse-script-actions">
   <button type="button" disabled={!body} aria-expanded={open} aria-controls={id} onClick={()=>setOpen(!open)}>{open?"Close draft":"Open draft"}</button>
   <button type="button" className="quiet" disabled={!body} onClick={()=>onRevise(`Revise the line in the screenplay for “${title}” (production ID ${view.production.id}): `)}>Revise the line</button>
  </div>
  {open&&<p className="spark-muse-script-gate">Screenplay only · no media authorized.</p>}
 </section>
}
