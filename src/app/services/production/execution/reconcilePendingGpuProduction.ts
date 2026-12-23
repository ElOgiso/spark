/**
 * Status-only reopening reconciliation. It never invokes the production lifecycle,
 * plans new work, submits a render, generates dependent media, or publishes.
 * The existing candidate becomes available to the normal production review path.
 */
import type { Production } from "../../../domain/types";
import type { ProductionSpec } from "../specification/productionSpec";
import { attachGenerationTasksToSpec } from "../generation/generationPlanner";
import { GenerationExecutionEngine } from "./executionEngine";
import { createDurableIdempotencyStore } from "./durableIdempotency";
import { isPendingGpuTask } from "./sparkGpuPending";
import type { ExecutionEngineOptions } from "./executionEngine";

type Scope = {userId:string;brandId:string};
/** Read existing checkpoints only. Never synthesize a task during app reopen. */
function attachedTasks(spec:ProductionSpec) {
 const tasks=[...(spec.productionTasks||[]),...spec.scenes.flatMap(s=>s.shots.flatMap(sh=>(sh.generationTasks||[]).filter(t=>t.shotId===sh.id&&t.sceneId===s.id)))];
 const ids=new Set<string>();
 return tasks.filter(t=>t.productionId===spec.project.id&&!ids.has(t.id)&&Boolean(ids.add(t.id)));
}

export function hasPendingGpuProduction(production:Production,brandId:string):boolean {
 const spec=production.reasoning?.productionSpec as ProductionSpec|undefined;
 if(!spec||spec.project.id!==production.id||spec.project.brandId!==brandId||(production.brandId&&production.brandId!==brandId)||production.status==="Cancelled"||production.status==="Published")return false;
 try{return attachedTasks(spec).some(isPendingGpuTask)}catch{return false}
}
export async function reconcilePendingGpuProduction(production:Production,scope:Scope,engineOverrides?:Pick<ExecutionEngineOptions,"adapters"|"idempotencyStore">):Promise<Production|null>{
 if(!hasPendingGpuProduction(production,scope.brandId))return null;
 // Isolate persisted production state from engine's in-place task update.
 const spec:ProductionSpec=JSON.parse(JSON.stringify(production.reasoning.productionSpec));
 const tasks=attachedTasks(spec);
 const task=tasks.find(isPendingGpuTask);
 if(!task)return null;
 const engine=new GenerationExecutionEngine({
   brandId:scope.brandId,userId:scope.userId,ports:{enableExperimentalGpu:true},requireCredits:true,
   idempotencyStore:createDurableIdempotencyStore({userId:scope.userId,brandId:scope.brandId}),
   ...engineOverrides,
 });
 const priorOutputs:Record<string,string>={};
 for(const t of tasks){
  if(t.status!=="succeeded"||!t.completedOutput?.asset.publicUrl)continue;
  priorOutputs[t.id]=t.completedOutput.asset.publicUrl;
  if(t.completedOutput.lastFrameUrl)priorOutputs[t.id+"__last_frame"]=t.completedOutput.lastFrameUrl;
 }
 // executeTask sees reconciliationRequired=true. The durable engine refuses to submit if its exact checkpoint cannot be restored.
 let result:Awaited<ReturnType<GenerationExecutionEngine["executeTask"]>>;
 try{result=await engine.executeTask({spec,task,priorOutputs})}catch{return null}
 if(result.task.status==="running")return null; // persisted checkpoint already updated; do not rewrite workspace on every poll
 const verified=result.execution.status==="succeeded"&&Boolean(result.asset?.publicUrl);
 const matched=result.task.shotId;
 if(!matched)return null;
 const revisedTasks=tasks.map(t=>t.id===result.task.id?result.task:t);
 const updatedSpec=attachGenerationTasksToSpec({...spec,scenes:spec.scenes.map(scene=>({...scene,shots:scene.shots.map(shot=>shot.id===matched&&verified?{...shot,mediaUrl:result.asset!.publicUrl,videoAssetId:result.asset!.id}:shot)}))},revisedTasks);
 const updatePanel=(panel:any)=>panel?.shotId===matched&&verified?{...panel,videoUrl:result.asset!.publicUrl,videoAssetId:result.asset!.id}:panel;
 const note=verified?"GPU candidate recovered. Normal production checks and assembly are still pending.":result.execution.error?.message||"GPU job ended without a verified candidate.";
 return {...production,status:verified?"Generating":result.execution.status==="cancelled"?"Cancelled":"Failed",isGeneratingAssets:false,
   lastError:verified?undefined:note,
   generationProgress:production.generationProgress?{...production.generationProgress,stage:verified?"Video":result.execution.status==="cancelled"?"Cancelled":"Failed",message:note,updatedAt:new Date().toISOString()}:production.generationProgress,
   brief:production.brief?{...production.brief,lastError:verified?undefined:note,storyboard:production.brief.storyboard?.map(updatePanel)}:undefined,
   productionScenes:production.productionScenes?.map(updatePanel),
   scenes:production.scenes?.map((scene,index)=>{
     const source=production.productionScenes?.[index]||production.brief?.storyboard?.[index];
     return source?.shotId===matched&&verified?{...scene,videoUrl:result.asset!.publicUrl}:scene;
   })||[],
   reasoning:{...production.reasoning,productionSpec:updatedSpec,gpuReconciliation:{taskId:task.id,executionId:result.execution.id,verified,at:new Date().toISOString()}},
 };
}
