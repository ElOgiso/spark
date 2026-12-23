import {inferSparkUseCase, SPARK_USE_CASES} from "../../domain/sparkExperience";

/** Optional setup edits are restricted to explicit positive first-person intent. */
export function parseChatSetupRequest(text:string) {
  const clean=text.trim();
  const name=clean.match(/^(?:call (?:it|my workspace)|name (?:it|my workspace)|(?:set |change )?(?:my )?(?:workspace|brand) name (?:to|is))\s+(.+)$/i)?.[1]?.trim();
  if(name) return name.length<=100&&!name.includes("\n") ? {kind:"name" as const,name} : {kind:"invalid_name" as const};
  const selected=SPARK_USE_CASES.find(item=>item.label.toLowerCase()===clean.toLowerCase());
  const positive=/^(?:I (?:want to|would like to|make|create|produce|am creating|plan to)|My (?:purpose|goal) is)/i.test(clean)&&!/\b(?:not|don.t|never|instead of)\b/i.test(clean);
  const useCase=selected?.id||(positive?inferSparkUseCase(clean):undefined);
  return useCase ? {kind:"purpose" as const,useCase,purpose:clean} : {kind:"unknown" as const};
}
