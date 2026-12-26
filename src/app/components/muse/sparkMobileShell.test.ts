import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("side menu disc on every vision page is a real button opening the drawer",()=>{
 const v=readFileSync("src/app/components/muse/SparkVisionScreens.tsx","utf8");
 const a=readFileSync("src/app/components/AIChatModal.tsx","utf8");
 assert.match(v,/<button type="button" className="vision-disc" aria-label="Open side menu"[^>]*onClick=\{onOpenMenu\}>/);
 assert.doesNotMatch(v,/<span className="vision-disc"/);
 assert.match(a,/onOpenMenu=\{\(\)=>setIsMobileDrawerOpen\(true\)\}/);
});
test("iPhone shell fits fixed parent and composer sits tight above keyboard",()=>{
 const css=readFileSync("src/app/components/muse/spark-v16.css","utf8");
 const shell=readFileSync("src/app/components/muse/spark-muse-shell.css","utf8");
 const integ=readFileSync("src/app/components/muse/muse-chat-integration.css","utf8");
 assert.doesNotMatch(css,/height:100lvh/);
 assert.match(css,/\.spark-v16-chat \.spark-muse-shell\{height:100%/);
 assert.match(css,/data-keyboard-open=true\] \.spark-muse-composer\{padding-bottom:8px!important\}/);
 assert.doesNotMatch(shell+integ,/data-keyboard-open[^}]*calc\(8px \+ var\(--sab\)\)/);
});
test("mobile footer uses old-theme fixed bottom placement, not in-flow shell height",()=>{
 const css=readFileSync("src/app/components/muse/spark-v16.css","utf8");
 assert.match(css,/\.spark-v16-chat \.spark-muse-nav\{position:fixed;left:0;right:0;bottom:0;z-index:50;padding:8px max\(18px,var\(--sar\)\) max\(8px,var\(--sab\)\)/);
 assert.match(css,/\.spark-v16-workspace \.spark-v16-nav\{position:fixed;left:0;right:0;bottom:0/);
 assert.match(css,/data-keyboard-open=true\]\{padding-bottom:0\}/);
});
