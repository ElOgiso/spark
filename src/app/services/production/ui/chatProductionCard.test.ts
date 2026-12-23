import {test} from "node:test";
import assert from "node:assert/strict";
import {resolveChatProductionCard,safeChatMediaUrl} from "./chatProductionCard";
import type {Production,ReviewItem} from "../../../domain/types";
const brandId="brand-a";
const scope={brandId,loadedBrandId:brandId,status:"ready"};
const master="https://private.example/storage/v1/object/sign/Spark/brands/brand-a/prod-a/video/master.mp4";
const still="https://private.example/storage/v1/object/sign/Spark/brands/brand-a/prod-a/stills/a.png";
const clip="https://private.example/storage/v1/object/sign/Spark/brands/brand-a/prod-a/video/shot-1.mp4";
function prod(overrides:Partial<Production>={}):Production{
 return {id:"prod-a",brandId,title:"Film A",status:"Generating",mode:"deep",dateCreated:"",aspectRatio:"16:9",formats:[],scenes:[],...overrides};
}
const review={id:"review-a",productionId:"prod-a",status:"Pending Review"} as ReviewItem;
test("chat cards resolve only exact current workspace targets; never latest production fallback",()=>{
 assert.equal(resolveChatProductionCard({type:"production_status",id:"missing"},[prod()],[],scope),null);
 assert.equal(resolveChatProductionCard({type:"video",id:"review-a"},[prod()],[review],{...scope,loadedBrandId:"brand-b"}),null);
 assert.equal(resolveChatProductionCard({type:"video",id:"review-a"},[prod({brandId:"brand-b"})],[review],scope),null);
 const other=prod({id:"prod-b"});
 assert.equal(resolveChatProductionCard({type:"video",id:"review-a",productionId:"prod-b"},[prod(),other],[review],scope),null);
 assert.equal(resolveChatProductionCard({type:"video",id:"review-a"},[other,prod()],[review],scope)?.production.id,"prod-a");
});
test("unknown progress stays unavailable and unresolved GPU candidate cannot regenerate or approve",()=>{
 const view=resolveChatProductionCard({type:"production_status",id:"prod-a"},[prod({reasoning:{productionSpec:{productionTasks:[{reconciliationRequired:true}]}}})],[review],scope)!;
 assert.equal(view.progress,null);assert.equal(view.pending,true);assert.equal(view.canApprove,false);assert.equal(view.canRegenerate,false);
 assert.equal(view.videoUrl,undefined);
});
test("actual candidate scene previews remain distinct from master; approval requires actual lifecycle QC evidence",()=>{
 const candidate=prod({productionScenes:[{scene:1,duration:"5s",image:still,videoUrl:clip,visualDescription:"First shot"} as any,{scene:2,duration:"5s",visualDescription:"Second shot"} as any]});
 const view=resolveChatProductionCard({type:"storyboard",id:"prod-a"},[candidate],[review],scope)!;
 assert.equal(view.scenes[0].videoUrl,clip);
 assert.equal(view.videoUrl,undefined);
 assert.equal(view.scenes[1].videoUrl,undefined);
 assert.equal(view.canApprove,false);
 const ready=prod({status:"Ready for Review",videoUrl:master,reasoning:{lifecycle:{deliverableReady:true}},assemblyStatus:"assembly_complete"});
 const readyView=resolveChatProductionCard({type:"video",id:"review-a"},[ready],[review],scope)!;
 assert.equal(readyView.videoUrl,master);assert.equal(readyView.canApprove,true);
 assert.equal(resolveChatProductionCard({type:"video",id:"review-a"},[{...ready,reasoning:{}}],[review],scope)?.canApprove,false);
 assert.equal(resolveChatProductionCard({type:"video",id:"review-a"},[ready],[review],{...scope,status:"local"})?.canApprove,false);
});
test("media URL guard rejects unsafe schemes and permits typed image data",()=>{
 assert.equal(safeChatMediaUrl("javascript:alert(1)","video"),undefined);
 assert.equal(safeChatMediaUrl("data:text/html;base64,AAA","image"),undefined);
 assert.equal(safeChatMediaUrl("data:image/png;base64,AAAA","image"),"data:image/png;base64,AAAA");
 assert.equal(safeChatMediaUrl(clip,"video"),clip);
});

test("shared chat renderer shows native video controls, unknown progress, and honest blocked state",async()=>{
 const React=(await import("react")).default;
 const {renderToStaticMarkup}=await import("react-dom/server");
 const {ChatProductionMedia}=await import("../../../components/ChatProductionMedia");
 const view=resolveChatProductionCard({type:"production_status",id:"prod-a"},[prod({productionScenes:[{scene:1,duration:"5s",videoUrl:clip,visualDescription:"A real candidate"} as any,{scene:2,duration:"5s",image:still,visualDescription:"Still"} as any]})],[review],scope)!;
 const html=renderToStaticMarkup(React.createElement(ChatProductionMedia,{view}));
 assert.match(html,/<video[^>]+controls/);
 assert.match(html,/playsinline/i);
 assert.match(html,/not a master/);
 assert.match(html,/Undetermined/);
 assert.match(html,/Production settings and tasks/);
 assert.doesNotMatch(html,/30%|10%/);
 const blocked=renderToStaticMarkup(React.createElement(ChatProductionMedia,{view:null}));
 assert.match(blocked,/could not be verified/);
 assert.doesNotMatch(blocked,/<video/);
});

test("active chat entry sends raw confirmation to the scoped router and awaits settings save",async()=>{
 const {readFileSync}=await import("node:fs");
 const source=readFileSync("src/app/components/AIChatModal.tsx","utf8");
 assert.match(source,/sendMessage\(commandText,/);
 assert.match(source,/await sparkState\.updateCreditSettings/);
 assert.doesNotMatch(source,/lower\s*===\s*["']yes["']/);
 assert.doesNotMatch(source,/toggleProductionGeneration\(true\)/);
 assert.doesNotMatch(source,/Executive Mission Accepted|Synthesizing multi-scene assets in background\.\.\./);
});

test("return greeting never fabricates workspace activity or retention performance", async () => {
  const {generateExecutiveReturnBriefing}=await import("../../executiveBriefingService");
  const unavailable=generateExecutiveReturnBriefing({workspaceLoad:{status:"loading",brandId:"test"}, reviewItems:[{status:"Pending Review"}]},"test");
  assert.match(unavailable,/check the workspace/);
  assert.doesNotMatch(unavailable,/34%|rejected|found|awaiting review/);
  const ready={workspaceLoad:{status:"ready",brandId:"test"},reviewItems:[{status:"Pending Review"}]};
  assert.match(generateExecutiveReturnBriefing(ready,"test"),/1 item awaiting review/);
  assert.match(generateExecutiveReturnBriefing({...ready,reviewItems:[]},"test"),/No items/);
  assert.doesNotMatch(generateExecutiveReturnBriefing(ready,"other"),/1 item/);
});

test("unapproved original screenplay remains a readable draft even with stale media or approved review state", async () => {
 const screenplayDraft=prod({status:"Ready for Review",videoUrl:master,assemblyStatus:"assembly_complete",reasoning:{lifecycle:{deliverableReady:true}},brief:{originalFilmMediaReady:false,scriptOutline:"Scene 1: Ada opens the door.\nADA: <Don't move>."} as any,productionScenes:[{scene:1,image:still,videoUrl:clip} as any]});
 const view=resolveChatProductionCard({type:"production_status",id:"prod-a"},[screenplayDraft],[review],scope)!;
 assert.equal(view.status,"Screenplay Draft");assert.equal(view.videoUrl,undefined);assert.deepEqual(view.scenes,[]);
 assert.equal(view.canApprove,false);assert.equal(view.canRegenerate,false);assert.equal(view.canCancel,false);
 const draft=resolveChatProductionCard({type:"storyboard",id:"prod-a"},[{...screenplayDraft,status:"Drafting"}],[review],scope)!;
 assert.equal(draft.canRegenerate,false);
 const React=(await import("react")).default;
 const {renderToStaticMarkup}=await import("react-dom/server");
 const {ChatProductionMedia}=await import("../../../components/ChatProductionMedia");
 const html=renderToStaticMarkup(React.createElement(ChatProductionMedia,{view}));
 assert.match(html,/Screenplay draft · no media authorized/);
 assert.match(html,/Ada opens the door/);
 assert.match(html,/&lt;Don&#x27;t move&gt;/);
 assert.doesNotMatch(html,/<video|<img/);
});
