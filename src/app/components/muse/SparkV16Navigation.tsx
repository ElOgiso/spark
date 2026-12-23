import React from "react";
import {Home,Table2,MessageCircle,SquarePlay,ImageIcon} from "lucide-react";
export const V16_ROUTES = ["/","/my-spark","/chat","/review","/studio"] as const;
const items=[{path:"/",label:"Home",Icon:Home},{path:"/my-spark",label:"Projects",Icon:Table2},{path:"/chat",label:"Chat",Icon:MessageCircle},{path:"/review",label:"Review",Icon:SquarePlay},{path:"/studio",label:"Library",Icon:ImageIcon}] as const;
export function SparkV16Navigation({path,onNavigate,blocked=false}:{path:string;onNavigate:(path:string)=>void;blocked?:boolean}){
 const active=path.split("?")[0];
 return <nav className="spark-v16-nav" aria-label="Spark navigation">{items.map(({path:url,label,Icon})=><button key={url} type="button" aria-label={label} aria-current={active===url?"page":undefined} disabled={blocked&&url!=="/chat"} onClick={()=>onNavigate(url)}><Icon size={21} strokeWidth={1.8}/><span>{label}</span></button>)}</nav>;
}
