import {test} from "node:test";
import assert from "node:assert/strict";
import {cacheableChatMessages,conversationArtifactRefs,conversationScopeKey,mergeFinalizedConversation,restoreLocalConversation} from "./conversationHydration";
const id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const productionId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const draft={id,sender:"spark" as const,text:"Draft screenplay",timestamp:new Date(1000),persistenceStatus:"pending" as const};
test("scope includes owner, workspace and actual session",()=>{
 const one={ownerId:"a",brandId:"b",sessionId:"s"};
 assert.notEqual(conversationScopeKey(one),conversationScopeKey({...one,ownerId:"other"}));
 assert.notEqual(conversationScopeKey(one),conversationScopeKey({...one,brandId:"other"}));
 assert.notEqual(conversationScopeKey(one),conversationScopeKey({...one,sessionId:"other"}));
});
test("cache retains final text only; excludes streaming placeholders and expiring URLs",()=>{
 const rows=cacheableChatMessages([
  {...draft,media:{url:"https://example.invalid/a?token=fake",audioUrl:"blob:fake",apiKey:"fake"}},
  {...draft,id:"stream",text:"Thinking…",isStreaming:true},
  {...draft,id:"key",text:"api_key: syntheticfakekey"}
 ]);
 assert.equal(rows.length,1);
 assert.equal(rows[0].media,undefined);
 assert.equal(restoreLocalConversation(rows)[0].persistenceStatus,"local_only");
});
test("verified remote rows reconcile by stable ID, preserve unversioned and local-only history",()=>{
 const remote=[{...draft,artifactRefs:[{kind:"production" as const,productionId}]}];
 const legacy=restoreLocalConversation([{sender:"user",text:"older local",timestamp:new Date(0)}]);
 const merged=mergeFinalizedConversation(remote,[...legacy,{...draft,artifactRefs:remote[0].artifactRefs},{...draft,id:"other",text:"not saved",persistenceStatus:"local_only"}]);
 assert.equal(merged.length,3);
 assert.equal(merged[0].persistenceStatus,"legacy");
 assert.equal(merged.find(m=>m.id===id)?.persistenceStatus,"saved");
 assert.equal(merged.find(m=>m.id==="other")?.persistenceStatus,"local_only");
 assert.equal(merged.find(m=>m.id===id)?.media.productionId,productionId);
});
test("a corrupt cached timestamp cannot scramble merged history order",()=>{
 const remote=[{id:"r1",sender:"spark" as const,text:"remote",timestamp:new Date(2000)}];
 const local=[
  {id:"l1",sender:"user" as const,text:"first",timestamp:new Date(1000)},
  {id:"bad",sender:"user" as const,text:"corrupt cache",timestamp:"not-a-date"},
  {id:"l2",sender:"user" as const,text:"last",timestamp:new Date(3000)},
 ];
 assert.deepEqual(mergeFinalizedConversation(remote,local).map(m=>m.id),["l1","r1","l2","bad"]);
});
test("repeated local conflicts never share a row id",()=>{
 const remote=[{id:"r1",sender:"spark" as const,text:"saved",timestamp:new Date(1000)}];
 const local=[
  {id:"r1",sender:"spark" as const,text:"conflict one",timestamp:new Date(1000)},
  {id:"r1",sender:"spark" as const,text:"conflict two",timestamp:new Date(1000)},
  {id:"r1-local-conflict",sender:"user" as const,text:"already here",timestamp:new Date(1000)},
 ];
 const merged=mergeFinalizedConversation(remote,local);
 assert.equal(new Set(merged.map(m=>m.id)).size,merged.length);
 assert.equal(merged.filter(m=>m.persistenceStatus==="local_only").length,2);
});
test("only workspace-matched production references survive; unrelated card or source URL never stored",()=>{
 const m={...draft,media:{type:"video",productionId,id:"review",url:"https://example.invalid/private?token=fake"}};
 assert.deepEqual(conversationArtifactRefs(m,[productionId]),[{kind:"production",productionId}]);
 assert.deepEqual(conversationArtifactRefs(m,[]),[]);
 assert.deepEqual(conversationArtifactRefs({...m,media:{type:"research_source",id:productionId}},[productionId]),[]);
});
