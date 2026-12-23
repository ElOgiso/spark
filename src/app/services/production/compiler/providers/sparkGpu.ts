import type { IProviderPayloadTranslator, ProviderPayloadCompilationRequest, CompiledMediaInput, NormalizedGenerationParameters } from "../types";
export class SparkGpuPayloadTranslator implements IProviderPayloadTranslator {
 providerId="spark_gpu";
 supports(modelId:string){return modelId==="ltx-2.3-experimental"}
 translate(request:ProviderPayloadCompilationRequest, p:{prompt:string;negativePrompt?:string;mediaInputs:CompiledMediaInput[];normalizedParams:NormalizedGenerationParameters}){
  const errors:string[]=[];
  if(!this.supports(request.modelId))errors.push("GPU_UNSUPPORTED_MODEL");
  if(request.shot.durationSec!==5||request.shot.aspectRatio!=="16:9"||request.shot.resolution!=="512x288")errors.push("GPU_REQUIRES_EXACT_5S_512X288_16_9");
  if(p.normalizedParams.durationSec!==5||p.normalizedParams.aspectRatio!=="16:9"||p.normalizedParams.resolution!=="512x288")errors.push("GPU_OUTPUT_CONSTRAINT_MISMATCH");
  if(p.mediaInputs.length!==1||p.mediaInputs[0].role!=="first_frame")errors.push("GPU_REQUIRES_ONE_FIRST_FRAME");
  if(!p.prompt.trim()||p.prompt.length>8000||(p.negativePrompt||"").length>8000)errors.push("GPU_PROMPT_LENGTH_INVALID");
  const rawPayload={model:request.modelId,prompt:p.prompt,negative_prompt:p.negativePrompt,first_frame_url:p.mediaInputs[0]?.url,duration:5,aspect_ratio:"16:9",resolution:"512x288",generate_audio:true};
  return {operation:"image_to_video",rawPayload,parameters:{duration:5,aspect_ratio:"16:9",resolution:"512x288"},validation:{valid:errors.length===0,errors,warnings:[],degradedFeatures:[]}};
 }
}
