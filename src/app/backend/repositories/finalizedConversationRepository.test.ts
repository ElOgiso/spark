import { test } from "node:test";
import assert from "node:assert/strict";
import { listFinalizedConversationMessages, persistFinalizedConversationMessage, normalizeConversationArtifactRefs, type ConversationScope, type ConversationRemote } from "./finalizedConversationRepository";
const a="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", b="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const brand="cccccccc-cccc-4ccc-8ccc-cccccccccccc", other="dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const messageId="eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const prod="ffffffff-ffff-4fff-8fff-ffffffffffff";
const scope:ConversationScope={ownerId:a,brandId:brand,sessionId:"session-a"};
const msg={id:messageId,sender:"spark" as const,text:"Your screenplay is a draft.",artifactRefs:[{kind:"production" as const,productionId:prod}]};
function db() {
  const rows = new Map<string, any>();
  const calls: string[]=[];
  const makeClient=(owner:string):ConversationRemote => ({
    async getUser(){return {data:{user:{id:owner}},error:null}},
    async rpc(name,args){
      calls.push(name);
      if (args.p_owner!==a || args.p_brand!==brand || args.p_session!=="session-a") return {data:null,error:"scope"};
      if (name==="spark_list_finalized_messages") return {data:[...rows.values()],error:null};
      const expected={id:args.p_id,brand_id:brand,session_id:"session-a",sender:args.p_sender,text:args.p_text,metadata:{chat_schema_version:1,artifact_refs:args.p_artifacts}};
      const saved=rows.get(String(args.p_id));
      if(saved) {
        const {created_at,...prior}=saved;
        return JSON.stringify(prior)===JSON.stringify(expected)?{data:[saved],error:null}:{data:null,error:"conflict"};
      }
      const row={...expected,created_at:"2026-12-23T00:00:00Z"};rows.set(String(args.p_id),row);
      return {data:[row],error:null};
    }
  });
  return {rows,calls,makeClient};
}
test("two clients see same finalized persisted item; stable ID retry returns one immutable row",async()=>{
  const {rows,makeClient}=db();
  const one=await persistFinalizedConversationMessage(scope,msg,makeClient(a));
  const retry=await persistFinalizedConversationMessage(scope,msg,makeClient(a));
  assert.deepEqual(one,retry);
  assert.equal(rows.size,1);
  assert.deepEqual(await listFinalizedConversationMessages(scope,makeClient(a)),[one]);
  await assert.rejects(()=>persistFinalizedConversationMessage(scope,{...msg,text:"Changed"},makeClient(a)),/not confirmed/);
});
test("cross owner short circuits and workspace/session mismatch is explicitly remote failure",async()=>{
  const {calls,makeClient}=db();
  await assert.rejects(()=>listFinalizedConversationMessages(scope,makeClient(b)),/scope changed/);
  assert.equal(calls.length,0);
  await assert.rejects(()=>listFinalizedConversationMessages({...scope,brandId:other},makeClient(a)),/history unavailable/);
  await assert.rejects(()=>persistFinalizedConversationMessage({...scope,sessionId:"session-b"},msg,makeClient(a)),/not confirmed/);
});
test("streaming placeholders and unsafe URLs, keys, and metadata do not reach write",async()=>{
  const {calls,makeClient}=db();
  await assert.rejects(()=>persistFinalizedConversationMessage(scope,{...msg,isStreaming:true},makeClient(a)),/finalized/);
  await assert.rejects(()=>persistFinalizedConversationMessage(scope,{...msg,text:""},makeClient(a)),/cannot be saved/);
  await assert.rejects(()=>persistFinalizedConversationMessage(scope,{...msg,text:"https://example.invalid/file?token=synthetic"},makeClient(a)),/credential/);
  await assert.rejects(()=>persistFinalizedConversationMessage(scope,{...msg,text:"api_key: syntheticfakekey"},makeClient(a)),/credential/);
  assert.throws(()=>normalizeConversationArtifactRefs([{kind:"production",productionId:prod,url:"https://example.invalid"}]),/typed durable/);
  assert.equal(calls.length,0);
});
test("remote outage is not empty chat success or saved acknowledgement",async()=>{
  const remote:ConversationRemote={async getUser(){return {data:{user:{id:a}},error:null}},async rpc(){return {data:null,error:"timeout"}}};
  await assert.rejects(()=>listFinalizedConversationMessages(scope,remote),/history unavailable/);
  await assert.rejects(()=>persistFinalizedConversationMessage(scope,msg,remote),/same message ID/);
});
test("cross-scope or false receipt rejected even if transport says success",async()=>{
  const remote:ConversationRemote={async getUser(){return {data:{user:{id:a}},error:null}},async rpc(){return {data:[{id:messageId,brand_id:other,session_id:scope.sessionId,sender:"director",text:msg.text,metadata:{chat_schema_version:1,artifact_refs:[]},created_at:"2026-12-23T00:00:00Z"}],error:null}}};
  await assert.rejects(()=>persistFinalizedConversationMessage(scope,msg,remote),/out-of-scope/);
  await assert.rejects(()=>listFinalizedConversationMessages(scope,remote),/out-of-scope/);
});
