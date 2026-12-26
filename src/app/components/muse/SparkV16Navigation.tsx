import React from "react";
import {CirclePlay} from "lucide-react";
export const V16_ROUTES = ["/home","/studio","/chat","/library"] as const;
const paths=[
 {path:"/home",label:"Home",icon:<><path d="m3 10.5 9-7.5 9 7.5"/><path d="M5 9.5V21h14V9.5"/></>},
 {path:"/studio",label:"Studio",icon:<><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M8 4v16M16 4v16"/></>},
 {path:"/chat",label:"Chat",icon:<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5Z"/>},
 {path:"/library",label:"Library",icon:<><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L6 21"/></>},
] as const;
export function SparkV16Navigation({path,onNavigate,blocked=false}:{path:string;onNavigate:(path:string)=>void;blocked?:boolean}){
 const active=path.split("?")[0];
 return <nav className="spark-v16-nav" aria-label="Spark navigation">{paths.map(({path:url,label,icon})=><button key={url} type="button" aria-label={label} aria-current={active===url?"page":undefined} aria-disabled={blocked&&url!=="/chat"||undefined} style={blocked&&url!=="/chat"?{opacity:.42}:undefined} onClick={()=>onNavigate(url)}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icon}</svg><span>{label}</span></button>)}<button className="v16-desktop-channel" type="button" aria-label="Channels" aria-disabled={blocked||undefined} style={blocked?{opacity:.42}:undefined} onClick={()=>onNavigate("/more/accounts")}><CirclePlay size={19} strokeWidth={1.9}/><span>Channels</span></button></nav>;
}
