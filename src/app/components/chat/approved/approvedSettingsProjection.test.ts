import assert from "node:assert/strict";
import test from "node:test";
import {hubWorkspaceReady,projectHubProduction} from "./approvedSettingsProjection";
import {APPROVED_HUB_GROUPS} from "./approvedSettingsDesign";
const owner="11111111-1111-4111-8111-111111111111",brand="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333",id="44444444-4444-4444-8444-444444444444";
const verified={ownerId:owner,brandId:brand,brandOwnerId:owner,loadedBrandId:brand,status:"ready",access:"active",authenticated:true};
test("owner, brand, access and hydration must all match",()=>{
 assert.equal(hubWorkspaceReady(verified),true);
 for(const patch of [{brandOwnerId:other},{loadedBrandId:other},{access:"banned"},{status:"loading"},{authenticated:false},{brandId:"fixture"}])assert.equal(hubWorkspaceReady({...verified,...patch}),false);
});
test("production and publication cards never expose a foreign or unavailable workspace; published status is not a receipt",()=>{
 const p={id,brandId:brand,title:"Saved film",status:"Published",scenes:[],mode:"deep"} as any;
 const q={...p,id:other,brandId:other,title:"Foreign film"};
 const j={id:"j",productionId:id,status:"Published",platform:"youtube",accountId:"a",scheduledTime:"2026-12-23T00:00:00Z"};
 assert.equal(projectHubProduction(brand,false,[p,q],[],[j as any]).cards.length,0);
 const scoped=projectHubProduction(brand,true,[p,q],[],[j as any]);
 assert.deepEqual(scoped.owned.map(x=>x.title),["Saved film"]);
 assert.equal(scoped.receipts.length,0);
 assert.equal(projectHubProduction(brand,true,[p],[],[{...j,platformPostId:"actual",postUrl:"https://youtube.com/watch?v=actual"} as any]).receipts.length,1);
});
test("Muse nested settings labels and order preserved",()=>{
 assert.deepEqual(APPROVED_HUB_GROUPS.map(g=>g.title),["Your work","Release","Project & people","You"]);
 assert.deepEqual(APPROVED_HUB_GROUPS.flatMap(g=>g.rows.map(r=>r.label)),["Production & review","Library & memory","Screenplay & shots","Research & sources","Channels & publishing","Analytics","Project & workspace","People & roles","Credits & quality","Account & privacy","Accessibility","Support & legal","First-run welcome"]);
});
