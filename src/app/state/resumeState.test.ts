import test from "node:test";import assert from "node:assert/strict";
// @ts-ignore node test env
globalThis.localStorage={m:new Map(),get length(){return this.m.size},key(i:number){return [...this.m.keys()][i]||null},getItem(k:string){return this.m.get(k)??null},setItem(k:string,v:string){this.m.set(k,v)},removeItem(k:string){this.m.delete(k)}};
const {loadResume,saveResume,hasStoredSupabaseSession}=await import("./resumeState.ts");
test("resume persists draft surface scroll session",()=>{saveResume("u:b",{surface:"studio",draft:"hi",scrollTop:42,atBottom:false,sessionId:"s1"});const r=loadResume("u:b");assert.equal(r?.draft,"hi");assert.equal(r?.surface,"studio");assert.equal(r?.scrollTop,42);assert.equal(r?.sessionId,"s1");});
test("supabase session detection",()=>{assert.equal(hasStoredSupabaseSession(),false);localStorage.setItem("sb-x-auth-token","{}");assert.equal(hasStoredSupabaseSession(),true);});
