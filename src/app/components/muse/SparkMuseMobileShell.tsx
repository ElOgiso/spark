import React,{useEffect,useRef,type ReactNode} from "react";
import "./spark-muse-shell.css";
export type SparkMuseMobileShellProps = {header:ReactNode; thread:ReactNode; composer:ReactNode; navigation:ReactNode};
/** Optional mobile wrapper. Keep desktop existing host and caller's real navigation/actions. */
export function useSparkMuseViewport(root:React.RefObject<HTMLDivElement|null>, enabled=true){
 useEffect(()=>{
  if(!enabled)return;
  const el=root.current;if(!el)return;
  const media=window.matchMedia("(max-width:860px)");
  const viewport=window.visualViewport;
  let frame=0;
  const update=()=>{
   cancelAnimationFrame(frame);
   frame=requestAnimationFrame(()=>{
    if(!media.matches){el.removeAttribute("data-keyboard-open");el.style.removeProperty("--spark-app-h");return;}
    const active=document.activeElement;
    const editing=active instanceof HTMLElement&&!!active.closest(".spark-muse-composer")&&(active.matches("textarea,input,[contenteditable=true]"));
    el.dataset.keyboardOpen=editing?"true":"false";
    // True full-screen by default (100dvh in CSS). Only shrink to the
    // visual viewport while the keyboard is open; using visualViewport
    // height at rest leaves a blank gap under the footer on mobile Safari.
    if(editing)el.style.setProperty("--spark-app-h",`${Math.round(viewport?.height||window.innerHeight)}px`);
    else el.style.removeProperty("--spark-app-h");
   });
  };
  update();window.addEventListener("resize",update);viewport?.addEventListener("resize",update);viewport?.addEventListener("scroll",update);el.addEventListener("focusin",update);el.addEventListener("focusout",update);media.addEventListener?.("change",update);
  return()=>{cancelAnimationFrame(frame);window.removeEventListener("resize",update);viewport?.removeEventListener("resize",update);viewport?.removeEventListener("scroll",update);el.removeEventListener("focusin",update);el.removeEventListener("focusout",update);media.removeEventListener?.("change",update);};
 },[root,enabled]);
}
export function SparkMuseMobileShell({header,thread,composer,navigation}:SparkMuseMobileShellProps){
 const root=useRef<HTMLDivElement>(null);
 useSparkMuseViewport(root);
 return <div className="spark-muse-shell" ref={root}>
  {header}
  <div className="spark-muse-thread">{thread}</div>
  <div className="spark-muse-composer">{composer}</div>
  <div className="spark-muse-nav">{navigation}</div>
 </div>
}
