import type { IProviderPayloadTranslator,ProviderPayloadCompilationRequest,CompiledMediaInput,NormalizedGenerationParameters } from "../types";
export class MuseImagePayloadTranslator implements IProviderPayloadTranslator{
 providerId="muse";
 supports(modelId:string){return modelId==="muse-image-2.0"}
 translate(request:ProviderPayloadCompilationRequest,p:{prompt:string;negativePrompt?:string;mediaInputs:CompiledMediaInput[];normalizedParams:NormalizedGenerationParameters}){
  const errors:string[]=[];
  const ratio=p.normalizedParams.aspectRatio||"1:1";
  const aspectSize=ratio==="16:9"?"1280x720":ratio==="9:16"?"720x1280":"1024x1024";
  const res=p.normalizedParams.resolution||"";
  const size=/^\d{3,4}x\d{3,4}$/.test(res)?res:res==="1080p"?(ratio==="16:9"?"1920x1080":ratio==="9:16"?"1080x1920":"1536x1536"):aspectSize;
  if(!["1:1","16:9","9:16"].includes(ratio))errors.push("MUSE_UNSUPPORTED_ASPECT");
  if(!this.supports(request.modelId)||!p.prompt.trim()||p.prompt.length>8000||p.mediaInputs.length>10)errors.push("MUSE_INVALID_REQUEST");
  if(p.mediaInputs.some(i=>!i.url||["last_frame","source_video","audio","mask"].includes(String(i.role))))errors.push("MUSE_UNSUPPORTED_REFERENCE");
  if(res&&res!=="720p"&&res!=="1080p"&&!/^\d{3,4}x\d{3,4}$/.test(res))errors.push("MUSE_UNSUPPORTED_RESOLUTION");
  const operation=p.mediaInputs.length?"image_to_image":"text_to_image";
  const rawPayload={model:request.modelId,prompt:p.prompt,n:1,size,response_format:"b64_json",output_format:"png"};
  // Reference bytes are resolved from owned private storage at the server boundary, never embedded as arbitrary external URLs.
  return {operation,rawPayload,parameters:{size,aspectRatio:ratio,resolution:size},validation:{valid:errors.length===0,errors,warnings:[],degradedFeatures:[]}};
 }
}
