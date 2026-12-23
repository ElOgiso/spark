import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {awaitScopedReceipt} from "./actionReceipt";
import {resolveScopedChatCommand} from "./scopedChatCommand";
import {resolveChatProductionCard} from "../production/ui/chatProductionCard";
const id="11111111-1111-4111-8111-111111111111";
test("only a genuine database UUID returned to the same scope may be an action receipt",async()=>{
 assert.equal(await awaitScopedReceipt(()=>true,async()=>null),null);
 assert.equal(await awaitScopedReceipt(()=>true,async()=>{throw new Error("rejected");}),null);
 assert.equal(await awaitScopedReceipt(()=>true,async()=>({id:"mem-123"})),null);
 assert.deepEqual(await awaitScopedReceipt(()=>true,async()=>({id,text:"actual saved rule"})),{id,text:"actual saved rule"});
 let calls=0;
 assert.equal(await awaitScopedReceipt(()=>false,async()=>{calls++;return {id};}),null);
 assert.equal(calls,0);
 let scope=true;
 assert.equal(await awaitScopedReceipt(()=>scope,async()=>{scope=false;return{id};}),null);
});
test("research requires scope-bound confirmation, not a broad research question",()=>{
 const proposal=resolveScopedChatCommand("research this https://www.youtube.com/watch?v=abcdefghi","owner-a|brand-a|thread-a",null,123);
 assert.equal(proposal.kind,"confirm");
 assert.equal(resolveScopedChatCommand("yes","owner-a|brand-b|thread-b",proposal.kind==="confirm"?proposal.pending:null,124).kind,"unbound_confirmation");
 const confirmed=resolveScopedChatCommand("yes","owner-a|brand-a|thread-a",proposal.kind==="confirm"?proposal.pending:null,124);
 assert.equal(confirmed.kind,"execute");
 assert.equal(resolveScopedChatCommand("What is research useful for?","scope",null).kind,"execute");
});
test("no approval on generating even with saved old master and review record",()=>{
 const production:any={id,brandId:id,title:"Test",status:"Generating",isGeneratingAssets:true,videoUrl:"https://example.invalid/master.mp4",reasoning:{lifecycle:{deliverableReady:true}},assemblyStatus:"assembly_complete"};
 const review:any={id:"22222222-2222-4222-8222-222222222222",productionId:id,status:"Pending Review"};
 assert.equal(resolveChatProductionCard({type:"video",id:review.id},[production],[review],{brandId:id,loadedBrandId:id,status:"ready"})?.canApprove,false);
});
test("existing chat path awaits receipts, uses saved IDs, and avoids sample fallback",()=>{
 const context=readFileSync("src/app/state/SparkContext.tsx","utf8");
 assert.match(context,/await addMemoryItem\(ruleText, "rule", "Strategy", true\)/);
 assert.match(context,/await addResearchSource\(urlMatch\[0\], true\)/);
 assert.match(context,/type:"research_source",id:saved.id/);
 assert.match(context,/type:"memory_saved",id:saved.id/);
 assert.doesNotMatch(context,/sample-prod-\$\{Date\.now\(\)\}/);
 assert.match(context,/await awaitScopedReceipt\(\(\) => sameScope\(\) && eligible\(\), \(\) => persistReviewApprove\(reviewId\)\)/);
});
