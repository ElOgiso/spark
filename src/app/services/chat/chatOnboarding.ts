import {inferSparkUseCase, SPARK_USE_CASES} from "../../domain/sparkExperience";

/** A spoken/typed name arrives wrapped in sentence dressing: surrounding
 * quotes, a trailing full stop or "please". Strip that dressing so the
 * workspace is not literally named "Spark Studios." or "'Spark'".
 * Punctuation inside quotes is part of the name and stays. */
function cleanWorkspaceName(raw:string):string {
  let name=raw.trim().replace(/(['"”’])[.!?…]+$/,"$1");
  const quoted=name.match(/^(['"“‘])(.+)(['"”’])$/s);
  const pairs:Record<string,string>={"'":"'",'"':'"',"“":"”","‘":"’"};
  if(quoted&&pairs[quoted[1]]===quoted[3]) return quoted[2].trim();
  for(let i=0;i<3;i++) {
    const next=name.replace(/,?\s+please$/i,"").replace(/[.!?…]+$/,"").trim();
    if(next===name) break;
    name=next;
  }
  return name;
}

/** Optional setup edits are restricted to explicit positive first-person intent.
 * Natural dressing ("please call it…", "can you call it…?", "I'd like to…",
 * a chosen label typed with a full stop) is the same intent, not a model
 * question: without it setup silently fell through to a slow reply and the
 * name/purpose was never saved. Negation still blocks purpose inference. */
export function parseChatSetupRequest(text:string) {
  const clean=text.trim();
  const rawName=clean.match(/^(?:please[,\s]+|(?:can|could|would) you (?:please )?)?(?:call (?:it|my workspace)|name (?:it|my workspace)|(?:set |change )?(?:my )?(?:workspace|brand) name (?:to|is))\s+(.+)$/i)?.[1]?.trim();
  if(rawName) {
    const name=cleanWorkspaceName(rawName);
    return name.length>=1&&name.length<=100&&!name.includes("\n")&&/[\p{L}\p{N}]/u.test(name) ? {kind:"name" as const,name} : {kind:"invalid_name" as const};
  }
  const label=clean.replace(/,?\s+please$/i,"").replace(/[.!?…]+$/,"").trim();
  const selected=SPARK_USE_CASES.find(item=>item.label.toLowerCase()===label.toLowerCase());
  const positive=/^(?:I (?:want to|would like to|make|create|produce|am creating|plan to)|I['’]d like to|We (?:want to|would like to|make|create|produce|are creating|plan to)|(?:My|Our) (?:purpose|goal) is)/i.test(clean)&&!/\b(?:not|don.t|never|instead of)\b/i.test(clean);
  const useCase=selected?.id||(positive?inferSparkUseCase(clean):undefined);
  return useCase ? {kind:"purpose" as const,useCase,purpose:clean} : {kind:"unknown" as const};
}
