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
  /** Tap opens real task history/workflow. While her setup sign is up, tap opens setup instead. */
  onOpenActivity?:()=>void;
  userTyping?:boolean;
  /** Account setup outstanding: now and then, while idle, she holds up a
   * little typed sign. Tapping her opens setup. Never a popup. */
  setupHint?:boolean;
  onSetupHint?:()=>void;
}
const working=new Set(["talking","dancing","production","generating","singing","magic","posting","warning","listening","bored-eating","bored-playing","bored-dancing","bored-movie","setup-hint"]);
const BORED=[{pack:"bored-eating",label:"Snack break…"},{pack:"bored-playing",label:"Playing while we wait…"},{pack:"bored-dancing",label:"Dancing a little…"},{pack:"bored-movie",label:"Watching a movie…"}] as const;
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
 const [boredIdx,setBoredIdx]=useState(-1);
 const [signUp,setSignUp]=useState(false);
 useEffect(()=>{ if(!props.setupHint){setSignUp(false);return;}
   let hide:ReturnType<typeof setTimeout>|undefined;
   const show=()=>{setSignUp(true);hide=setTimeout(()=>setSignUp(false),5200);};
   const first=setTimeout(show,6000);
   const cycle=setInterval(show,26000);
   return()=>{clearTimeout(first);clearInterval(cycle);if(hide)clearTimeout(hide);};
 },[props.setupHint]);
 const isIdle=props.activity.pack==="idle";
 useEffect(()=>{ if(!isIdle||props.userTyping){setBoredIdx(-1);return;}
   let cycle:ReturnType<typeof setInterval>|undefined;
   const start=setTimeout(()=>{setBoredIdx(0);cycle=setInterval(()=>setBoredIdx(i=>(i+1)%BORED.length),9000);},45000);
   return()=>{clearTimeout(start);if(cycle)clearInterval(cycle);};
 },[isIdle,props.userTyping]);
 const activity:SparkAgentActivity=!isIdle?props.activity:props.userTyping?{pack:"listening",label:"Listening…"}:signUp&&props.setupHint?{pack:"setup-hint",label:"Setup your account"}:boredIdx>=0?{pack:BORED[boredIdx].pack,label:BORED[boredIdx].label}:props.activity;
 // Approved tap/hold separation: tap mutes/unmutes, 550ms hold (ring
 // fills, pointer or keyboard) opens voice; release click is swallowed.
 const press=useRef<ReturnType<typeof setTimeout>|null>(null), raf=useRef(0), holdStart=useRef(0), holdFrom=useRef<{x:number;y:number}|null>(null), fired=useRef(false), suppress=useRef(false), keyHolding=useRef(false);
 const voiceRef=useRef<HTMLButtonElement>(null);
 const [holding,setHolding]=useState(false);
 const clearPress=()=>{if(press.current){clearTimeout(press.current);press.current=null;}cancelAnimationFrame(raf.current);holdFrom.current=null;setHolding(false);voiceRef.current?.style.setProperty("--hold","0%");};
 useEffect(()=>()=>{if(press.current)clearTimeout(press.current);cancelAnimationFrame(raf.current);},[]);
 const startPress=(x?:number,y?:number)=>{if(!props.onToggleReadAloud||props.callDisabled)return;clearPress();fired.current=false;holdFrom.current=typeof x==="number"&&typeof y==="number"?{x,y}:null;holdStart.current=performance.now();setHolding(true);
   const tick=()=>{const frac=Math.min(1,(performance.now()-holdStart.current)/550);voiceRef.current?.style.setProperty("--hold",`${frac*100}%`);if(frac<1&&press.current)raf.current=requestAnimationFrame(tick);};
   raf.current=requestAnimationFrame(tick);
   press.current=setTimeout(()=>{press.current=null;fired.current=true;suppress.current=true;setHolding(false);voiceRef.current?.style.setProperty("--hold","0%");navigator.vibrate?.(12);props.onCall();setTimeout(()=>{suppress.current=false;},800);},550);};
 const voiceClick=()=>{if(suppress.current){suppress.current=false;return;}(props.onToggleReadAloud||props.onCall)();};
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
    {props.setupHint&&props.onSetupHint&&signUp ? <button className="agent" data-state={activity.pack} onClick={props.onSetupHint} type="button" aria-label="Super Spark: setup your account">{visual}</button> : props.onOpenActivity ? <button className="agent" data-state={activity.pack} onClick={props.onOpenActivity} type="button" aria-label={`Super Spark: ${activity.label}`}>{visual}</button> : <div className="agent" data-state={activity.pack}>{visual}</div>}
    <span className="spark-muse-sr-only" role="status" aria-live="polite" aria-atomic="true">{activity.label}</span>
    <button ref={voiceRef} className={`m-round${props.onToggleReadAloud?" voice-btn":""}${holding?" holding":""}${props.onToggleReadAloud&&!props.readAloud?" muted":""}`} type="button" onClick={voiceClick}
      onPointerDown={e=>{if(e.pointerType==="mouse"&&e.button!==0)return;startPress(e.clientX,e.clientY);}}
      onPointerMove={e=>{if(holdFrom.current&&Math.hypot(e.clientX-holdFrom.current.x,e.clientY-holdFrom.current.y)>14)clearPress();}}
      onPointerUp={()=>{if(!fired.current)clearPress();}} onPointerCancel={()=>{if(!fired.current)clearPress();}} onPointerLeave={()=>{if(!fired.current)clearPress();}}
      onContextMenu={e=>{if(props.onToggleReadAloud)e.preventDefault();}}
      onKeyDown={e=>{if(!props.onToggleReadAloud||(e.key!=="Enter"&&e.key!==" "))return;e.preventDefault();if(e.repeat||keyHolding.current)return;keyHolding.current=true;startPress();}}
      onKeyUp={e=>{if(!props.onToggleReadAloud||(e.key!=="Enter"&&e.key!==" "))return;e.preventDefault();if(!keyHolding.current)return;keyHolding.current=false;if(fired.current){fired.current=false;return;}clearPress();props.onToggleReadAloud();}}
      aria-pressed={props.onToggleReadAloud?!props.readAloud:undefined} aria-haspopup={props.onToggleReadAloud?"dialog":undefined}
      aria-label={props.onToggleReadAloud?(props.readAloud?"Voice. Tap to mute Spark while she is talking. Press and hold to open voice conversation":"Voice muted. Tap to unmute Spark. Press and hold to open voice conversation"):"Voice call"} title={props.onToggleReadAloud?"Tap to mute Spark · Hold for voice conversation":"Voice call"} disabled={props.callDisabled}>
      {props.onToggleReadAloud?<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9.5v5h3.5L12 18.6V5.4L7.5 9.5H4Z" fill="currentColor" stroke="none"/>{props.readAloud?<path d="M15.5 9.2a4 4 0 0 1 0 5.6M18.2 6.8a7.4 7.4 0 0 1 0 10.4"/>:<path d="m16 9.5 5 5M21 9.5l-5 5"/>}</svg>:<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/></svg>}
    </button>
   </div>
 </header>
}
