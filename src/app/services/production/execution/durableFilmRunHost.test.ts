import test from "node:test";
import assert from "node:assert/strict";
import {runOneDurableFilmLease,type FilmRunRecord,type FilmRunQueuePort,type FilmTransition,type CanonicalFilmPort} from "./durableFilmRunHost";
const owner="54ee57a4-0b4d-47dd-a5ab-de9422e42fec",brand="a453f223-701c-4c02-b7b8-e223aa903690",production="cf53f223-701c-4c02-b7b8-e223aa903690";
const id="11111111-1111-4111-a111-111111111111",request="22222222-2222-4222-a222-222222222222",lease1="33333333-3333-4333-a333-333333333333",lease2="44444444-4444-4444-a444-444444444444",event1="55555555-5555-4555-a555-555555555555",event2="66666666-6666-4666-a666-666666666666";
const defaults={expectedOwnerId:owner,heartbeatMs:30_000,maxRuntimeMs:1000};
function record(overrides:Partial<FilmRunRecord>={}):FilmRunRecord{
 return {ownerId:owner,brand_id:brand,production_id:production,id,request_id:request,state:"leased",lease_mode:"execute",leaseId:lease1,leaseUntil:new Date(Date.now()+180_000).toISOString(),includedComputeOnly:true,noPaidFallback:true,maySubmitNewWork:true,...overrides};
}
function mockQueue(initial:FilmRunRecord|null){
 let current=initial;const actions:FilmTransition[]=[];
 const queue:FilmRunQueuePort={
  async claim(){return current;},
  async update(row,action,checkpointEventId){
   actions.push(action);assert.equal(row.leaseId,current?.leaseId);
   if(action==="renew"){current={...row,checkpoint_event_id:checkpointEventId,leaseUntil:new Date(Date.now()+180_000).toISOString()};return current;}
   current={...row,checkpoint_event_id:checkpointEventId,leaseId:null,leaseUntil:null,maySubmitNewWork:false,
    state:action==="resume"?"queued":action==="review"?"awaiting_review":action==="fail"?"failed":action==="cancelled"?"cancelled":"reconciliation_required"};
   return current;
  }
 };
 return {queue,actions,get state(){return current}};
}
test("closed-client host does no work when no due lease exists",async()=>{
 const q=mockQueue(null);let steps=0;
 const canonical:CanonicalFilmPort={async executeStep(){steps++;throw Error()},async reconcileStep(){steps++;throw Error()}};
 assert.deepEqual(await runOneDurableFilmLease(q.queue,canonical,defaults),{status:"empty"});
 assert.equal(steps,0);assert.equal(q.actions.length,0);
});
test("one owner lease runs canonical checkpoints in order and actual review is a distinct transition",async()=>{
 const q=mockQueue(record());let calls=0;
 const canonical:CanonicalFilmPort={async executeStep(ctx){
   assert.equal(ctx.ownerId,owner);assert.equal(ctx.includedComputeOnly,true);assert.equal(ctx.noPaidFallback,true);
   await ctx.beforeSubmit();calls++;
   if(calls===1){assert.equal(ctx.checkpointEventId,undefined);return {kind:"continue",checkpointEventId:event1};}
   assert.equal(ctx.checkpointEventId,event1);return {kind:"review",checkpointEventId:event2};
  },async reconcileStep(){throw Error("wrong mode")}};
 const result=await runOneDurableFilmLease(q.queue,canonical,defaults);
 assert.equal(result.status,"awaiting_review");assert.equal(calls,2);assert.equal(q.state?.checkpoint_event_id,event2);
 assert.equal(q.actions[q.actions.length-1],"review");
});
test("interrupted execution releases to reconciliation; restart does not invoke generation and only a fresh lease may resume",async()=>{
 let submissions=0;
 const initial=mockQueue(record());
 const uncertain:CanonicalFilmPort={async executeStep(ctx){await ctx.beforeSubmit();submissions++;throw Error("lost worker after submit");},async reconcileStep(){throw Error("wrong mode")}};
 const first=await runOneDurableFilmLease(initial.queue,uncertain,defaults);
 assert.equal(first.status,"reconciliation_required");assert.equal(submissions,1);
 const recovered=mockQueue(record({lease_mode:"reconcile_only",maySubmitNewWork:false,leaseId:lease2,checkpoint_event_id:event1}));
 const reconcile:CanonicalFilmPort={async executeStep(){submissions++;throw Error("duplicate submit");},async reconcileStep(ctx){
   assert.equal("beforeSubmit" in ctx,false);assert.equal(ctx.checkpointEventId,event1);
   return {kind:"resume",checkpointEventId:event2};
 }};
 const next=await runOneDurableFilmLease(recovered.queue,reconcile,defaults);
 assert.equal(next.status,"queued_resume");assert.equal(submissions,1);assert.equal(recovered.actions[recovered.actions.length-1],"resume");
});
test("revoked lease aborts work, cannot continue or claim a misleading terminal state",async()=>{
 const owned=record();let renews=0,submissions=0,aborted=false;
 const queue:FilmRunQueuePort={async claim(){return owned},async update(row,action){
  if(action==="renew"&&++renews===1)return row;
  throw Error("lease revoked after owner cancellation");
 }};
 const canonical:CanonicalFilmPort={async executeStep(ctx){
  ctx.signal.addEventListener("abort",()=>{aborted=true});
  await ctx.beforeSubmit();submissions++;return {kind:"review",checkpointEventId:event1};
 },async reconcileStep(){throw Error("wrong mode")}};
 const result=await runOneDurableFilmLease(queue,canonical,defaults);
 assert.equal(result.status,"lease_lost");assert.equal(submissions,0);assert.equal(aborted,true);
});
test("cancellation recovery uses only canonical reconcile port with cancellation evidence",async()=>{
 const q=mockQueue(record({lease_mode:"reconcile_only",maySubmitNewWork:false,cancel_requested_at:new Date().toISOString()}));
 const canonical:CanonicalFilmPort={async executeStep(){throw Error("no new work")},async reconcileStep(scope){assert.equal(scope.cancelRequested,true);return {kind:"cancelled",checkpointEventId:event1}}};
 const result=await runOneDurableFilmLease(q.queue,canonical,defaults);
 assert.equal(result.status,"cancelled");assert.equal(q.actions[q.actions.length-1],"cancelled");
});
test("no progress or wall-time budget never become fake failure or review",async()=>{
 const q=mockQueue(record({checkpoint_event_id:event1}));
 const repeated:CanonicalFilmPort={async executeStep(){return {kind:"continue",checkpointEventId:event1}},async reconcileStep(){throw Error()}};
 assert.equal((await runOneDurableFilmLease(q.queue,repeated,defaults)).status,"reconciliation_required");
 const q2=mockQueue(record());let signal:AbortSignal|undefined;
 const hung:CanonicalFilmPort={async executeStep(ctx){signal=ctx.signal;return new Promise(()=>{})},async reconcileStep(){throw Error()}};
 assert.equal((await runOneDurableFilmLease(q2.queue,hung,{...defaults,maxRuntimeMs:20,heartbeatMs:5})).status,"reconciliation_required");
 assert.equal(signal?.aborted,true);
});
test("wrong owner lease is rejected before canonical work",async()=>{
 const q=mockQueue(record({ownerId:brand}));let calls=0;
 const canonical:CanonicalFilmPort={async executeStep(){calls++;throw Error()},async reconcileStep(){calls++;throw Error()}};
 await assert.rejects(()=>runOneDurableFilmLease(q.queue,canonical,defaults),/Invalid or expired/);
 assert.equal(calls,0);
});
