import {test} from "node:test";
import assert from "node:assert/strict";
import {getStoredTheme,THEME_OPTIONS,THEME_KEY,THEME_RELEASE_KEY} from "../../theme";
import {readFileSync} from "node:fs";
test("approved release defaults to Spark Chat once; deliberate legacy choices survive",()=>{
 const map=new Map<string,string>();
 const prevWindow=Object.getOwnPropertyDescriptor(globalThis,"window");
 const prevStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
 Object.defineProperty(globalThis,"window",{configurable:true,value:{}});
 Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:(key:string)=>map.get(key)||null,setItem:(key:string,v:string)=>map.set(key,v)}});
 try{
  assert.equal(getStoredTheme(),"spark_chat");
  map.set(THEME_KEY,"violet");assert.equal(getStoredTheme(),"spark_chat");
  map.set(THEME_RELEASE_KEY,"1");
  for(const theme of ["violet","slate","light","spark_media","spark_chat"]){map.set(THEME_KEY,theme);assert.equal(getStoredTheme(),theme);assert.ok(THEME_OPTIONS.some(t=>t.id===theme));}
 }finally{if(prevWindow)Object.defineProperty(globalThis,"window",prevWindow);else delete (globalThis as any).window;if(prevStorage)Object.defineProperty(globalThis,"localStorage",prevStorage);else delete (globalThis as any).localStorage;}
});
test("v16 welcome uses cache-only source and existing legal gate remains ahead of workspace controls",()=>{
 const app=readFileSync("src/app/App.tsx","utf8"),genesis=readFileSync("src/app/components/onboarding/BrandGenesisFlow.tsx","utf8"),voice=readFileSync("src/app/services/onboarding/onboardDirectorVoiceService.ts","utf8");
 assert.ok(app.indexOf("A1. Admin standalone")<app.indexOf("New default presentation"));
 assert.ok(app.indexOf("AccessGateFreeze",app.indexOf("Non-admin user"))<app.indexOf("New default presentation"));
 assert.match(app,/if\(showWelcome\)return <ProtectedRoute><SparkChatWelcome/);assert.match(app,/return <ProtectedRoute><AIChatModal key=\{firstScope!\}/);
 const entry=genesis.slice(genesis.indexOf("export function SparkChatWelcome"),genesis.indexOf("function FrameConnect"));
 assert.match(entry,/getExistingWelcomeAudio/);assert.doesNotMatch(entry,/\.speak\(|\.preload\(|generateElevenLabsVoice/);
 assert.match(voice,/getExistingWelcomeAudio\(\)[\s\S]*?return this\.getCachedStorageAudio\("welcome_super_spark"\)/);
});

test("Muse v16 explicitly excludes a separate review tab and legacy UI",()=>{const n=readFileSync("src/app/components/muse/SparkV16Navigation.tsx","utf8"),a=readFileSync("src/app/App.tsx","utf8");assert.doesNotMatch(n,/label:"Review"/);assert.match(n,/V16_ROUTES = \["\/home","\/studio","\/chat","\/library"\]/);const block=a.slice(a.indexOf("New default presentation"),a.indexOf("E. Returning user"));assert.doesNotMatch(block,/MobileHome|MobileMySpark|renderDesktopPage|SparkV16Settings/);});

test("approved first question retains its inline choices after greeting persistence, without legacy setup panel",()=>{
 const src=readFileSync("src/app/components/AIChatModal.tsx","utf8");
 assert.match(src,/const V16_SETUP_QUESTION = "So… what are we making first\?/);
 assert.match(src,/\["A short film","I want to make a short film"\]/);
 assert.match(src,/\["Just exploring — skip setup","Skip setup"\]/);
 assert.match(src,/idx===messages\.length-1&&msg\.text===V16_SETUP_QUESTION&&<div className="v16-setup-chips"/);
 assert.match(src,/if\(needsConsent\)\{setInputText\(prompt\);setLegalOpen\(true\);\}else void executeNaturalLanguageCommand\(prompt\)/);
 assert.match(src,/\(\(!v16Root&&setupVisible\)\|\|needsConsent/);
});
