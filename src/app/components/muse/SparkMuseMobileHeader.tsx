import React,{useEffect,useLayoutEffect,useRef,useState} from "react";
import {ApprovedSparkStar} from "./ApprovedSparkStar";
import type {SparkAgentActivity} from "./sparkAgentActivity";
import "./approved-star.css";
import "./spark-muse-shell.css";

export interface SparkMuseMobileHeaderProps {
  activity:SparkAgentActivity;
  historyOpen:boolean;
  historyDialogId?:string;
  onOpenHistory:()=>void;
  onCall:()=>void;
  callDisabled?:boolean;
  readAloud?:boolean;
  onToggleReadAloud?:()=>void;
  /** Optional existing, real current-task detail action. Not a preview-pack cycler. */
  onOpenActivity?:()=>void;
}
const working=new Set(["dancing","production","generating","singing","magic","posting","warning"]);
function useTypedActivity(activity:SparkAgentActivity) {
  const [text,setText]=useState(activity.label);
  const [reduce,setReduce]=useState(()=>typeof matchMedia!=="undefined"&&matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(()=>{
    if(typeof matchMedia==="undefined")return;
    const m=matchMedia("(prefers-reduced-motion: reduce)");
    const change=()=>setReduce(m.matches);
    m.addEventListener?.("change",change);
    return()=>m.removeEventListener?.("change",change);
  },[]);
  useEffect(()=>{
    if(reduce||!working.has(activity.pack)){setText(activity.label);return;}
    // Type the one verified current activity once. No synthetic stage cycle or fake progress.
    let i=0;setText("");
    const timer=setInterval(()=>{i++;setText(activity.label.slice(0,i));if(i>=activity.label.length)clearInterval(timer);},36);
    return()=>clearInterval(timer);
  },[activity.pack,activity.label,reduce]);
  return {text,caret:!reduce&&working.has(activity.pack)};
}
export function SparkMuseMobileHeader(props:SparkMuseMobileHeaderProps){
 const {activity}=props;
 const press=useRef<ReturnType<typeof setTimeout>|null>(null), long=useRef(false);
 const clearPress=()=>{if(press.current){clearTimeout(press.current);press.current=null;}};
 useEffect(()=>()=>clearPress(),[]);
 const startPress=()=>{if(!props.onToggleReadAloud||props.callDisabled)return;clearPress();long.current=false;press.current=setTimeout(()=>{long.current=true;props.onCall();},550);};
 const voiceClick=()=>{if(long.current){long.current=false;return;}(props.onToggleReadAloud||props.onCall)();};
 const {text,caret}=useTypedActivity(activity);
 const pillRef=useRef<HTMLSpanElement>(null);
 const statusRef=useRef<HTMLSpanElement>(null);
 useLayoutEffect(()=>{
   const pill=pillRef.current,status=statusRef.current;if(!pill||!status)return;
   const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");if(!ctx)return;
   const cs=getComputedStyle(status);ctx.font=cs.fontWeight+" "+cs.fontSize+" "+cs.fontFamily;
   const width=ctx.measureText(text).width+(parseFloat(cs.letterSpacing)||0)*Math.max(text.length-1,0)+(caret?4:0);
   // Exact fitPill rule from approved HTML, bounded by the existing max-width.
   pill.style.width=Math.ceil(width+22)+"px";
 },[text,caret]);
 const visual=<><span className="spark-wrap" aria-hidden="true"><ApprovedSparkStar/></span><span className="agent-pill" ref={pillRef}><span className="status" ref={statusRef} aria-hidden="true">{text}{caret&&<span className="caret" aria-hidden="true"/>}</span></span></>;
 return <header className="spark-muse-header">
   <div className="m-head">
    <button className="m-round" type="button" onClick={props.onOpenHistory} aria-label="Open history" aria-haspopup="dialog" aria-expanded={props.historyOpen} aria-controls={props.historyDialogId}>
      <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 7h13M4 13h9"/></svg>
    </button>
    {props.onOpenActivity ? <button className="agent" data-state={activity.pack} onClick={props.onOpenActivity} type="button" aria-label={`Super Spark: ${activity.label}`}>{visual}</button> : <div className="agent" data-state={activity.pack}>{visual}</div>}
    <span className="spark-muse-sr-only" role="status" aria-live="polite" aria-atomic="true">{activity.label}</span>
    <button className="m-round" type="button" onClick={voiceClick} onPointerDown={startPress} onPointerUp={clearPress} onPointerCancel={clearPress} onPointerLeave={clearPress} aria-label={props.onToggleReadAloud?(props.readAloud?"Mute replies":"Read replies aloud"):"Voice call"} title={props.onToggleReadAloud?"Tap to mute or unmute; hold for voice conversation":"Voice call"} disabled={props.callDisabled}>
      {props.onToggleReadAloud?<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M4 9H7L12 5V19L7 15H4Z"/>{props.readAloud?<path d="M15 9Q19 12 15 15M18 6Q24 12 18 18"/>:<path d="M16 9L21 15M21 9L16 15"/>}</svg>:<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/></svg>}
    </button>
   </div>
 </header>
}
