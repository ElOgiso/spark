import React,{useEffect,useRef,type ReactNode} from "react";
import "./spark-muse-shell.css";
import {classifySparkDevice,readSafeAreaTop} from "./sparkDevice";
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
    const dev=classifySparkDevice(navigator.userAgent,navigator.maxTouchPoints||0,window.innerWidth,window.innerHeight,readSafeAreaTop(document),window.matchMedia("(display-mode: standalone)").matches||!!(navigator as any).standalone);
    el.dataset.deviceOs=dev.os;el.dataset.deviceForm=dev.form;el.dataset.notch=dev.notch?"true":"false";el.dataset.standalone=dev.standalone?"true":"false";
    el.style.setProperty("--spark-vw",`${window.innerWidth}px`);el.style.setProperty("--spark-vh",`${window.innerHeight}px`);
    if(!media.matches){el.removeAttribute("data-keyboard-open");el.style.removeProperty("--spark-app-h");return;}
    const active=document.activeElement;
    const editing=active instanceof HTMLElement&&!!active.closest(".spark-muse-composer")&&(active.matches("textarea,input,[contenteditable=true]"));
    el.dataset.keyboardOpen=editing?"true":"false";
    // True full-screen by default (100dvh in CSS). Only shrink to the
    // visual viewport while the keyboard is open; using visualViewport
    // height at rest leaves a blank gap under the footer on mobile Safari.
    if(editing){el.style.setProperty("--spark-app-h",`${Math.round(viewport?.height||window.innerHeight)}px`);
     // iOS Safari scrolls the visual viewport to reveal the focused
     // composer; without offsetTop compensation the fixed shell (and
     // composer) jumps to the top with a blank gap above the keyboard.
     el.style.setProperty("--spark-vv-top",`${Math.round(viewport?.offsetTop||0)}px`);}
    else{el.style.removeProperty("--spark-app-h");el.style.removeProperty("--spark-vv-top");}
   });
  };
  update();const settle=()=>{update();setTimeout(update,140);setTimeout(update,380);};
  window.addEventListener("resize",update);window.addEventListener("orientationchange",settle);el.addEventListener("focusin",settle);viewport?.addEventListener("resize",update);viewport?.addEventListener("scroll",update);el.addEventListener("focusin",update);el.addEventListener("focusout",update);media.addEventListener?.("change",update);
  return()=>{cancelAnimationFrame(frame);window.removeEventListener("resize",update);window.removeEventListener("orientationchange",settle);el.removeEventListener("focusin",settle);viewport?.removeEventListener("resize",update);viewport?.removeEventListener("scroll",update);el.removeEventListener("focusin",update);el.removeEventListener("focusout",update);media.removeEventListener?.("change",update);};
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
