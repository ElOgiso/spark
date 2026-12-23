import test from "node:test";
import assert from "node:assert/strict";
import {createMuseImageAdapter} from "./museImageAdapter";
import {createDefaultAdapterRegistry} from "./registry";
import { listProviderModelCandidates } from "../../capability/registry";
import { CostEngine } from "../../economics/costEngine";
const brand="54ee57a4-0b4d-47dd-a5ab-de9422e42fec",prod="a453f223-701c-4c02-b7b8-e223aa903690",jobId="cf53f223-701c-4c02-b7b8-e223aa903690";
const storagePath=`brands/${brand}/${prod}/image/muse-${jobId}.png`;
const url=(path:string)=>"https://storage.example/storage/v1/object/sign/Spark/"+path+"?token=fixture";
const request={providerId:"muse",model:"muse-image-2.0",modality:"text_to_image",prompt:"Scene",brandId:brand,productionId:prod,taskId:"task_1",executionId:"exec_1",inputs:[] as any[]};
test("Muse opt-in never changes ordinary candidate set or adapters",()=>{
 assert.equal(createDefaultAdapterRegistry().has("keyframe:muse"),false);
 assert.equal(createDefaultAdapterRegistry({enableMuseImage:true}).has("keyframe:muse"),true);
 assert.equal(listProviderModelCandidates().some(c=>c.providerId==="muse"),false);
 assert.equal(listProviderModelCandidates({providerIds:["muse"],enableMuseImage:true,requireAdapter:true}).length,1);
});
test("Muse adapter uses only scoped existing image route and recovers same durable output by status",async()=>{
 const calls:any[]=[];
 const send=async(action:string,payload:Record<string,unknown>)=>{calls.push({action,payload});return {image:{providerJobId:jobId,imageUrl:url(storagePath),storagePath,width:1280,height:720,costUsd:0.01}}};
 const adapter=createMuseImageAdapter(send);
 const job=await adapter.submit({...request,inputs:[{role:"reference",url:url(`brands/${brand}/${prod}/image/first.png`)}]});
 assert.equal(job.status,"succeeded");assert.equal(calls[0].payload.referenceStoragePaths.length,1);
 const recovered=await createMuseImageAdapter(send).getStatus(job.providerJobId);
 assert.equal(recovered.outputUrl,url(storagePath));assert.equal(calls[1].action,"muse_image_status");
 assert.equal((await adapter.normalizeOutput(recovered)).metadata.resultStoragePath,storagePath);
});
test("Muse never sends arbitrary external references or unsupported input counts",async()=>{
 let called=0;const adapter=createMuseImageAdapter(async()=>{called++;throw Error("unexpected")});
 await assert.rejects(()=>adapter.submit({...request,inputs:[{role:"reference",url:"https://localhost/file.png"}]}),(error:any)=>/private/.test(error?.message));
 await assert.rejects(()=>adapter.submit({...request,inputs:Array.from({length:11},(_,i)=>({role:"reference",url:url(storagePath.replace(".png",i+".png"))}))}),(error:any)=>/ten|count/.test(error?.message));
 assert.equal(called,0);
});
test("official Muse per returned image price is explicit, not free",()=>{
 const est=CostEngine.estimateCost({providerId:"muse",modelId:"muse-image-2.0",modality:"image",imageCount:1});
 assert.equal(est.amount,0.01);assert.equal(est.status,"EXACT");
});
