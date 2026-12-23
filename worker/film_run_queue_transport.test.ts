import test from "node:test";
import assert from "node:assert/strict";
import {createFilmRunQueueTransport} from "./film_run_queue_transport";
test("host sends only fixed private HTTPS origin, worker credential stays in header",async()=>{
 const fake=async(input:RequestInfo|URL,init?:RequestInit)=>{
  assert.equal(String(input),"https://spark.invalid/api/runtime/execute");
  assert.equal(init?.redirect,"error");
  assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer test-only-worker-token-123456789");
  assert.equal(init?.body,JSON.stringify({action:"film_run_worker_claim"}));
  return new Response(JSON.stringify({run:null}));
 };
 const queue=createFilmRunQueueTransport("https://spark.invalid","test-only-worker-token-123456789",fake as typeof fetch);
 assert.equal(await queue.claim(),null);
 for(const bad of ["http://spark.invalid","https://spark.invalid/path","https://user@spark.invalid","https://spark.invalid?q=1"])
  assert.throws(()=>createFilmRunQueueTransport(bad,"test-only-worker-token-123456789"));
});
