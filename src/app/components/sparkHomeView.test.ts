import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, existsSync } from "node:fs";
import { SparkHomeView } from "./SparkHomeView";
import { projectSparkHome } from "../services/production/ui/sparkHomeProjection";
const empty=projectSparkHome({productions:[],reviews:[],jobs:[]});
function render(status: "loading"|"ready"|"error"|"local", model=empty) {
  return renderToStaticMarkup(createElement(SparkHomeView,{brandName:"Test Spark",purpose:"Native stories",useCase:"Films",model,status,onNavigate:()=>{},onChat:()=>{},onRefresh:()=>{}}));
}
test("Home loading is not a fabricated empty workspace", () => {
  const html=render("loading");
  assert.match(html,/Loading your current work/);
  assert.doesNotMatch(html,/Make your first production|Verified posts/);
});
test("Home has honest empty/error/local states and actionable retry", () => {
  assert.match(render("ready"),/Make your first production/);
  assert.match(render("error"),/Workspace refresh failed|Retry refresh/);
  assert.doesNotMatch(render("error"),/Make your first production/);
  assert.match(render("local"),/not cloud-verified/);
});
test("Home renders actual work without invented performance or readiness", () => {
  const model=projectSparkHome({productions:[{id:"p1",title:"Actual film",status:"Generating",dateCreated:"2026-10-12",scenes:[]}] as any,reviews:[],jobs:[]});
  const html=render("ready",model);
  assert.match(html,/Actual film/);
  assert.match(html,/Generating/);
  assert.doesNotMatch(html,/Monthly Views|Revenue|120 views|Ready for Review/);
});
test("mobile and desktop mount the same Home controller; theme presentations cannot duplicate feature state", () => {
  assert.match(readFileSync("src/app/components/mobile/MobileHome.tsx","utf8"),/<SparkHome compactChrome/);
  assert.equal(existsSync("src/app/components/DesktopSparkMediaHome.tsx"),false);
  assert.equal(existsSync("src/app/components/mobile/DonorSparkMediaHome.tsx"),false);
  for(const f of ["OriginalSparkClassicDesktop.tsx","OriginalSparkMediaDesktop.tsx","mobile/OriginalSparkClassicMobile.tsx","mobile/OriginalSparkMediaMobile.tsx"]){const source=readFileSync("src/app/components/"+f,"utf8");assert.doesNotMatch(source,/useSpark\(|useAuth\(|<AIChatModal|<VideoFullscreenModal/);}
  const css=readFileSync("src/styles/spark-home.css","utf8");
  assert.match(css,/@media\(max-width:767px\)/);
  assert.match(css,/focus-visible/);
  assert.match(css,/prefers-reduced-motion/);
});

import { OriginalSparkMediaDesktop } from "./OriginalSparkMediaDesktop";
import { OriginalSparkClassicDesktop } from "./OriginalSparkClassicDesktop";
import { OriginalSparkMediaMobile } from "./mobile/OriginalSparkMediaMobile";
import { OriginalSparkClassicMobile } from "./mobile/OriginalSparkClassicMobile";
import { homeMediaCards, homeSignals, type OriginalHomeProps } from "./OriginalSparkHomeData";
const originalProps:OriginalHomeProps={brandName:"Test Spark",userDisplayName:"Test Director",purpose:"Original cinema",useCase:"Films",brandId:"b",model:empty,status:"ready",onNavigate:()=>{},onChat:()=>{},onRefresh:()=>{},onPlay:()=>{},accounts:[],viralSparks:[],memoryItems:[],researchSourceCount:0,reviews:[]};
test("original approved Spark Media and classic desktop/mobile visual shells remain available",()=>{
  const desktopMedia=renderToStaticMarkup(createElement(OriginalSparkMediaDesktop,originalProps));
  const desktopClassic=renderToStaticMarkup(createElement(OriginalSparkClassicDesktop,originalProps));
  const mobileMedia=renderToStaticMarkup(createElement(OriginalSparkMediaMobile,originalProps));
  const mobileClassic=renderToStaticMarkup(createElement(OriginalSparkClassicMobile,originalProps));
  assert.match(desktopMedia,/Talk to Super Spark/);
  assert.match(desktopMedia,/Live Pipeline Execution/);
  assert.match(desktopMedia,/Production &amp; Media/);
  assert.match(desktopClassic,/Executive Strategic Briefing/);
  assert.match(desktopClassic,/Production Status/);
  assert.match(mobileMedia,/Super Spark/);
  assert.match(mobileMedia,/Needs you/);
  assert.match(mobileClassic,/All caught up|No active tasks/);
  assert.match(mobileClassic,/Unavailable/);
  assert.doesNotMatch(mobileClassic,/120 views|\$0/);
});
test("original presentation uses one shared evidence projection and excludes synthetic and unverified states",()=>{
  const productions=[{id:"p7",brandId:"b",title:"In progress",status:"generating",scenes:[],dateCreated:"2026-10-12"},{id:"published",brandId:"b",title:"Without receipt",status:"Published",scenes:[]},{id:"foreign",brandId:"other",title:"Foreign asset",status:"Generating",scenes:[]}] as any;
  const model=projectSparkHome({brandId:"b",productions,reviews:[],jobs:[]});
  const props={...originalProps,model,viralSparks:[{id:"vs-init-1",title:"Synthetic trend"}] as any};
  const signals=homeSignals(props);const cards=homeMediaCards(props);
  assert.equal(signals.inProd,1);assert.equal(signals.publishedCount,0);assert.equal(signals.scheduledCount,0);
  assert.equal(signals.viralSparks.length,0);assert.equal(cards.length,2);
  assert.equal(cards.find(c=>c.id==="published")?.sub,"Publication unverified");
  assert.ok(cards.every(c=>c.title!=="Foreign asset"));
  const html=renderToStaticMarkup(createElement(OriginalSparkMediaDesktop,props));
  assert.match(html,/In progress/);assert.match(html,/Publication unverified/);assert.doesNotMatch(html,/Foreign asset|Synthetic trend/);
});
test("active render is never presented as ready merely because a pending review row exists",()=>{
  const production={id:"active",brandId:"b",title:"Working",status:"Generating",isGeneratingAssets:true,scenes:[]} as any;
  const model=projectSparkHome({brandId:"b",productions:[production],reviews:[{id:"r",productionId:"active",status:"Pending Review"}] as any,jobs:[]});
  const props={...originalProps,model};
  assert.equal(homeSignals(props).pendingReviews.length,0);
  assert.equal(model.needsReview.length,0);
  for (const st of ["Drafting","Approved","Published","Failed","Cancelled","Needs Edit"]) {
    const m=projectSparkHome({brandId:"b",productions:[{id:"x",brandId:"b",title:"X",status:st,scenes:[]}] as any,reviews:[{id:"rx",productionId:"x",status:"Pending Review"}] as any,jobs:[]});
    assert.equal(m.needsReview.length,0,st);
  }
  const readyNoRow=projectSparkHome({brandId:"b",productions:[{id:"ok",brandId:"b",title:"Ready",status:"Ready for Review",scenes:[]}] as any,reviews:[] as any,jobs:[]});
  assert.equal(readyNoRow.needsReview.length,1);
  const dup=projectSparkHome({brandId:"b",productions:[{id:"ok",brandId:"b",title:"Ready",status:"Ready for Review",scenes:[]}] as any,reviews:[{id:"r1",productionId:"ok",status:"Pending Review"},{id:"r2",productionId:"ok",status:"Pending Review"}] as any,jobs:[]});
  assert.equal(dup.needsReview.length,1);
  assert.equal(homeMediaCards(props)[0].sub,"In Production");
  assert.equal(homeMediaCards(props)[0].isGenerating,true);
});
