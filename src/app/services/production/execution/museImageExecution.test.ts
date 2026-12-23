import test from "node:test";
import assert from "node:assert/strict";
import { GenerationExecutionEngine } from "./executionEngine";
import { CreditService } from "../credits/creditService";
import { InMemoryCreditRepository } from "../credits/creditRepository";
import { createMemoryIdempotencyStore } from "./idempotency";
import { makeExecutionError } from "./errors";
import type { MediaProviderAdapter } from "./adapters/types";
import type { GenerationTask } from "../specification/generationTask";

test("Muse ambiguous submission keeps canonical reservation and never retries or falls back",async()=>{
 const repo=new InMemoryCreditRepository();await repo.setBalance("owner",100);
 const credits=new CreditService(repo);
 let submits=0,fallbacks=0,lookups=0;
 const adapter:MediaProviderAdapter={
  providerId:"muse",capabilities:()=>({providerId:"muse",mediaTypes:["image"],strategies:["text_to_image"],capabilities:["text_to_image"],requiresCredentials:[],statusMechanism:"sync",knownLimitations:[]}),
  async submit(){submits++;throw makeExecutionError("unknown_submission","Muse request lost after dispatch",{retryable:false,retryability:"RECONCILE_FIRST"})},
  async getStatus(id){return {providerJobId:id,status:"failed"};},async normalizeOutput(){throw Error("not verified")}
 };
 const fb={...adapter,providerId:"openai",async submit(){fallbacks++;throw Error("fallback must not run");}};
 const state=createMemoryIdempotencyStore();
 const engine=new GenerationExecutionEngine({adapters:new Map([["keyframe:muse",adapter],["keyframe:openai",fb]]),
  ports:{enableMuseImage:true},userId:"owner",brandId:"brand",creditService:credits,requireCredits:true,idempotencyStore:state,
  lookupFn:async()=>{lookups++;return null},sleep:async()=>{}});
 const spec:any={version:1,project:{id:"prod_muse",brandId:"brand",title:"Still",status:"draft",aspectRatio:"16:9",targetDurationSec:5},
  creative:{intent:"An African landscape"},routing:{defaultProvider:"muse",shotDecisions:[]},characters:[],scenes:[]};
 const task:any={id:"task_muse_1",kind:"keyframe",productionId:"prod_muse",strategy:{modality:"text_to_image",strategy:"text_to_image"},requiredCapabilities:["text_to_image"],
  dependsOn:[],status:"planned",selectedProvider:"muse",selectedModel:"muse-image-2.0",fallbackProviders:["openai"],maxRetries:4,outputRequirements:{aspectRatio:"16:9"}};
 const result=await engine.executeTask({spec,task,priorOutputs:{}});
 assert.equal(result.execution.status,"unknown_submission");
 assert.equal(submits,1);assert.equal(fallbacks,0);assert.equal(lookups,0);
 const ledger=await credits.getLedger("owner");
 assert.ok(ledger.some(t=>t.type==="PENDING_UNKNOWN"));
 assert.ok(!ledger.some(t=>t.type==="RELEASE"));
 const resumed=new GenerationExecutionEngine({adapters:new Map([["keyframe:muse",adapter],["keyframe:openai",fb]]),
  ports:{enableMuseImage:true},userId:"owner",brandId:"brand",creditService:credits,requireCredits:true,idempotencyStore:state,sleep:async()=>{}});
 await assert.rejects(()=>resumed.executeTask({spec,task,priorOutputs:{}}),/reconciliation/);
 assert.equal(submits,1);
});
