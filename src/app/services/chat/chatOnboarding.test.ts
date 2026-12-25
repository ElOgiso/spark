import assert from "node:assert/strict";
import test from "node:test";
import {parseChatSetupRequest} from "./chatOnboarding";
import {readFileSync} from "node:fs";
test("workspace setup saves explicit intent not arbitrary questions or negation",()=>{
  assert.deepEqual(parseChatSetupRequest("call my workspace Studio"),{kind:"name",name:"Studio"});
  assert.equal(parseChatSetupRequest("I make short films").kind,"purpose");
  assert.equal(parseChatSetupRequest("I want to create Drama Series").kind,"purpose");
  assert.equal(parseChatSetupRequest("How do I make a film?").kind,"unknown");
  assert.equal(parseChatSetupRequest("I don't want to make films").kind,"unknown");
  assert.equal(parseChatSetupRequest("call my workspace "+ "a".repeat(101)).kind,"invalid_name");
});
test("workspace name sheds sentence dressing but keeps quoted punctuation",()=>{
  assert.deepEqual(parseChatSetupRequest("Call it Spark Studios."),{kind:"name",name:"Spark Studios"});
  assert.deepEqual(parseChatSetupRequest("Name my workspace 'Spark Studios'"),{kind:"name",name:"Spark Studios"});
  assert.deepEqual(parseChatSetupRequest('call it "Spark!"'),{kind:"name",name:"Spark!"});
  assert.deepEqual(parseChatSetupRequest("workspace name is Spark."),{kind:"name",name:"Spark"});
  assert.deepEqual(parseChatSetupRequest("call it Spark Studios please."),{kind:"name",name:"Spark Studios"});
  assert.equal(parseChatSetupRequest("call it ...").kind,"invalid_name");
  assert.equal(parseChatSetupRequest("call it ''").kind,"invalid_name");
});
test("natural setup phrasings save inline, negation still blocks purpose",()=>{
  assert.deepEqual(parseChatSetupRequest("please call it Spark Studios"),{kind:"name",name:"Spark Studios"});
  assert.deepEqual(parseChatSetupRequest("Please call my workspace Spark Studios."),{kind:"name",name:"Spark Studios"});
  assert.deepEqual(parseChatSetupRequest("can you call it Spark Studios?"),{kind:"name",name:"Spark Studios"});
  assert.deepEqual(parseChatSetupRequest("call it Spark Studios, please"),{kind:"name",name:"Spark Studios"});
  assert.deepEqual(parseChatSetupRequest("set my workspace name to Spark, please"),{kind:"name",name:"Spark"});
  assert.equal(parseChatSetupRequest("I'd like to make short films").kind,"purpose");
  assert.equal(parseChatSetupRequest("I’d like to make short films").kind,"purpose");
  assert.equal(parseChatSetupRequest("We make short films").kind,"purpose");
  assert.equal(parseChatSetupRequest("Short Movies.").kind,"purpose");
  assert.equal(parseChatSetupRequest("Drama Series please").kind,"purpose");
  assert.equal(parseChatSetupRequest("I want to make short films, not drama").kind,"unknown");
  assert.equal(parseChatSetupRequest("We don't make short films").kind,"unknown");
});
test("first-entry uses existing chat and existing legal screens, with legal receipt before optional completion",()=>{
  const app=readFileSync("src/app/App.tsx","utf8"),chat=readFileSync("src/app/components/AIChatModal.tsx","utf8"),session=readFileSync("src/app/backend/sessionService.ts","utf8");
  assert.match(app,/<AIChatModal[^>]+onboardingEntry/);
  assert.match(app,/appOwnsRouting=\{auth\.isAuthenticated\}/);
  assert.match(chat,/chat_legal_accepted_at:acceptedAt/);
  assert.match(chat,/if\(request.kind==="unknown"\)return false/);
  assert.match(chat,/if\(needsConsent \|\| !setupReady/);
  assert.match(chat,/await auth\.markOnboardingComplete\(setupBrandId,true\)/);
  assert.match(session,/if \(isDraftFlag\) return false/);
});
