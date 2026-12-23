import {useState} from "react";
import {AlertTriangle,Film,Sparkles,Image as ImageIcon} from "lucide-react";
import type {ChatProductionCardView} from "../services/production/ui/chatProductionCard";
function Clip({url,label}:{url:string;label:string}){
 const [error,setError]=useState(false);
 return <div className="space-y-1">
   <span className="text-[10px] font-semibold text-muted-foreground">{label}</span>
   <video key={url} src={url} controls playsInline preload="metadata" onError={()=>setError(true)} className="w-full rounded-lg border border-border/40 aspect-video bg-black object-contain" aria-label={label}/>
   {error&&<p role="status" className="text-[11px] text-muted-foreground">Preview could not load. It may have expired. Refresh the production before trying again.</p>}
 </div>;
}
function Still({url,label}:{url:string;label:string}){
 const [error,setError]=useState(false);
 return error?<span className="text-[10px] text-muted-foreground">Image preview unavailable.</span>:<img src={url} alt={label} loading="lazy" onError={()=>setError(true)} className="w-full max-h-56 object-contain rounded-md bg-black/40"/>;
}
export function ChatProductionMedia({view}:{view:ChatProductionCardView|null}){
 if(!view)return <p className="rounded-lg border border-border/40 p-3 text-[11px] text-muted-foreground" role="status">This production could not be verified in the active workspace. No media or actions are available.</p>;
 const {production,progress}=view;
 if(view.screenplayOnly)return <div className="space-y-2 min-w-0">
  <p className="text-xs text-muted-foreground" role="status">Screenplay draft · no media authorized. Direction, approved assets, and quality checks are still required before rendering.</p>
  <details className="rounded-lg border border-border/40 bg-background/30 p-3" open>
   <summary className="cursor-pointer font-semibold text-xs">Read screenplay draft</summary>
   {view.screenplayOutline?<div className="whitespace-pre-wrap break-words leading-relaxed text-xs mt-3">{view.screenplayOutline}</div>:<p className="text-xs text-muted-foreground mt-2">Screenplay outline has not been saved.</p>}
  </details>
 </div>;
 return <div className="space-y-3 min-w-0">
  {view.active&&<div className="space-y-1.5 bg-background/50 p-3 rounded-lg border border-border/40" role="status">
   <div className="flex items-center justify-between text-[11px]"><span className="font-semibold text-foreground flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5 text-purple-400 animate-spin" />Stage: {progress?.stage||"Generation status"}</span><span className="font-mono text-purple-300 font-bold">{progress?.percent==null?"Undetermined":`${progress.percent}%`}</span></div>
   {progress?.percent!=null?<div role="progressbar" aria-label="Generation progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} className="h-2 w-full rounded-full bg-muted/40 overflow-hidden"><div className="h-full bg-gradient-to-r from-purple-600 to-indigo-500 rounded-full transition-all duration-500" style={{width:`${Math.max(0,Math.min(100,progress.percent))}%`}}/></div>:<p className="text-[10px] text-muted-foreground">No measured progress is available yet.</p>}
   {production.generationProgress?.message&&<p className="text-[10px] text-muted-foreground break-words">{production.generationProgress.message}</p>}
  </div>}
  {(production.lastError||view.pending||view.unknown)&&<div className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/10 p-2.5 text-[11px] text-muted-foreground"><AlertTriangle className="w-4 h-4 shrink-0 text-destructive"/><span>{view.pending||view.unknown?view.reason:production.lastError}</span></div>}
  {view.videoUrl&&<Clip key={view.videoUrl} url={view.videoUrl} label={view.videoLabel}/>}
  {!view.videoUrl&&!view.scenes.some(s=>s.imageUrl||s.videoUrl)&&<p className="text-[11px] text-muted-foreground">No playable video or storyboard image is saved for this production yet.</p>}
  {view.scenes.length>0&&<details className="rounded-lg border border-border/40 bg-background/30 p-2.5" open={!view.videoUrl}>
   <summary className="cursor-pointer font-semibold text-[11px]">Storyboard and scene previews · {view.scenes.length}</summary>
   <div className="space-y-3 max-h-[60dvh] overflow-y-auto mt-2">
   {view.scenes.map((scene,index)=><article key={`${scene.scene}-${index}`} className="space-y-1.5 border-b border-border/30 pb-2 last:border-b-0">
    <div className="flex items-center gap-2 text-[11px] font-semibold"><span className="flex-1">Scene {scene.scene}</span><span className="font-mono text-muted-foreground">{scene.duration||"Duration unavailable"}</span></div>
    {scene.videoUrl?<Clip key={scene.videoUrl} url={scene.videoUrl} label={`Scene ${scene.scene} candidate · not a master`}/>:scene.imageUrl?<Still key={scene.imageUrl} url={scene.imageUrl} label={`Scene ${scene.scene} storyboard`}/>:<p className="text-[10px] text-muted-foreground flex gap-1 items-center"><ImageIcon className="size-3"/>No preview saved</p>}
    {scene.description&&<p className="text-[11px] text-muted-foreground break-words">{scene.description}</p>}
   </article>)}</div>
  </details>}
  {!view.videoUrl&&view.scenes.some(s=>s.videoUrl)&&<p className="text-[11px] text-muted-foreground flex items-center gap-1"><Film className="size-3.5 shrink-0"/>Scene previews are available; this is not an assembled master.</p>}
  <details className="rounded-lg border border-border/40 bg-background/30 p-2.5">
   <summary className="cursor-pointer text-[11px] font-semibold">Production settings and tasks</summary>
   <dl className="grid grid-cols-2 gap-2 pt-2 text-[11px]">
    <div><dt className="text-muted-foreground">Duration</dt><dd>{view.settings.duration!=null?`${view.settings.duration}s`:"Unavailable"}</dd></div>
    <div><dt className="text-muted-foreground">Aspect</dt><dd>{view.settings.aspect||"Unavailable"}</dd></div>
    <div><dt className="text-muted-foreground">Mode</dt><dd>{view.settings.mode||"Unavailable"}</dd></div>
    <div><dt className="text-muted-foreground">Clip engine</dt><dd>{view.settings.engine||"Unavailable"}</dd></div>
   </dl>
   {view.tasks.length>0?<ul className="mt-2 space-y-1 max-h-44 overflow-y-auto">{view.tasks.map((task,i)=><li key={`${task.id}-${i}`} className="flex gap-2 justify-between text-[10px] border-t border-border/30 pt-1"><span className="break-all">{task.kind||task.id}</span><span className="text-muted-foreground shrink-0">{task.status}</span></li>)}</ul>:<p className="mt-2 text-[10px] text-muted-foreground">No task checkpoint has been saved.</p>}
  </details>
 </div>;
}
