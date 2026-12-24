import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerAssistantWorkspaceRead, projectAssistantWorkspace, looksLikeUnverifiedAssistantCompletion } from './workspaceEvidence';
import { PromptContextBuilder } from '../promptContextBuilder';
import { generateSuperSparkResponse } from '../geminiService';
import { ModelRouter } from '../runtime/modelRouter';

function context():any {
  return {
    activeBrandId:'brand-a', workspaceLoad:{brandId:'brand-a',status:'ready'},
    brand:{id:'brand-a',name:'Real Studio',niche:'Independent film',settings:{cadence:{longFormPerWeek:1,shortsPerDay:0,timezone:'Africa/Lagos'}}},
    character:{brandId:'brand-a',name:'Not the user',style:'Lead',traits:['reserved'],imageUrl:'https://private.invalid/ref?token=SECRET'},
    formatSettings:{aspectMode:'landscape',targetDurationSec:60,contentFormat:'story',visualGenre:'cinematic'},
    productions:[
      {id:'a',brandId:'brand-a',title:'The Choice',status:'Generating',isGeneratingAssets:true,generationProgress:{stage:'Frames',percent:20}},
      {id:'b',brandId:'brand-a',title:'Screenplay only',status:'Drafting',brief:{originalFilmScreenplay:{readyForMedia:false},originalFilmMediaReady:false}},
      {id:'c',brandId:'brand-b',title:'Another workspace private title',status:'Generating'},
    ],
    reviewItems:[{productionId:'a',status:'Pending Review'}],
    publishJobs:[
      {productionId:'a',status:'Scheduled',title:'Local plan',platform:'YouTube',scheduledTime:'2027-02-01T10:00:00Z'},
      {productionId:'a',status:'Published',title:'False posted status',platform:'YouTube'},
    ],
    accounts:[{brand_id:'brand-a',platform:'YouTube Shorts',handle:'@real',status:'connected',access_token:'SECRET-ACCOUNT'},{brand_id:'brand-b',platform:'YouTube',handle:'@another',status:'connected'}],
    aiSettings:{customApiKeys:{gemini:'SECRET-PROVIDER'}},
  };
}
test('natural read uses recorded progress, no fake ready or publication, and excludes another workspace',()=>{
  const e=projectAssistantWorkspace(context(),true);
  const s=answerAssistantWorkspaceRead("What’s happening now?",e)!;
  assert.match(s,/The Choice/);assert.match(s,/Frames/);assert.match(s,/not a live renderer check/);
  assert.doesNotMatch(s,/Another workspace/);
  assert.match(answerAssistantWorkspaceRead('how many posts have we published?',e)!,/^0 posts/);
  assert.match(answerAssistantWorkspaceRead('is YouTube connected?',e)!,/@real/);
  assert.doesNotMatch(answerAssistantWorkspaceRead('is YouTube connected?',e)!,/@another/);
  assert.match(answerAssistantWorkspaceRead("show me my current settings",e)!,/60 seconds/);
  assert.match(answerAssistantWorkspaceRead("what's our schedule",e)!,/1 long-form\/week/);
  assert.match(answerAssistantWorkspaceRead("what's our schedule",e)!,/doesn’t verify a remote post/);
});
test('no invented status when missing/switching workspace, settings asks do not mutate, creative asks not rigidly intercepted',()=>{
  const c=context();
  c.workspaceLoad={brandId:'brand-b',status:'loading'};
  const e=projectAssistantWorkspace(c);
  assert.equal(e.available,false);
  assert.match(answerAssistantWorkspaceRead('status',e)!,/can’t see the current workspace/);
  const ready=projectAssistantWorkspace(context(),false);
  assert.match(answerAssistantWorkspaceRead('is production disabled?',ready)!,/We can still talk and plan/);
  for(const prompt of ['Set video duration to 30 seconds','Should I turn production off?','Can we make this horror scene more engaging?','What about that one?']) {
    assert.equal(answerAssistantWorkspaceRead(prompt,ready),undefined,prompt);
  }
  assert.match(answerAssistantWorkspaceRead('What have we learned?',ready)!,/no measured retention policy/i);
});
test('bounded context contains real workspace evidence and follow-up; excludes secrets and raw private URLs',()=>{
  const {fullPrompt,systemInstruction}=PromptContextBuilder.buildContext({prompt:'What about that one?',workspaceState:context(),history:[{sender:'user',text:'I mean The Choice, not the other movie.'}]});
  assert.match(fullPrompt,/The Choice/);assert.match(fullPrompt,/I mean The Choice/);
  assert.doesNotMatch(fullPrompt,/SECRET-|token=SECRET|Another workspace|@another|private\.invalid/);
  assert.match(systemInstruction,/typed action and approval controls execute mutations/);
});
test('read response bypasses live model, gives one coherent chunk',async t=>{
  const m=t.mock.method(ModelRouter,'executeCategoryRequest',async()=>{throw Error('Must not call model for known read');});
  const chunks:string[]=[];
  const reply=await generateSuperSparkResponse('What are you doing now?',[],context(),chunk=>chunks.push(chunk));
  assert.match(reply,/The Choice/);assert.equal(m.mock.calls.length,0);assert.deepEqual(chunks,[reply]);
});
test('follow-up and creative proposal go to existing model with sanitized context, no forced confirmation, provisional streaming only',async t=>{
  const m=t.mock.method(ModelRouter,'executeCategoryRequest',async(_category:string,opts:any)=>{
    assert.match(opts.prompt,/The Choice/);assert.match(opts.prompt,/What about that one/);
    assert.equal(opts.context,undefined);assert.equal(opts.history,undefined);assert.equal(typeof opts.onChunk,'function');
    assert.match(opts.systemInstruction,/Harmless creative discussion may proceed/);
    return 'I would hold on the doorway until the decision reads. Then cut on her first step.';
  });
  const chunks:string[]=[];
  const answer=await generateSuperSparkResponse('What about that one?', [{sender:'user',text:'Let’s discuss The Choice'}], context(), x=>chunks.push(x));
  assert.match(answer,/first step/);assert.equal(m.mock.calls.length,1);assert.deepEqual(chunks,[answer]);
});
test('reasoning failure and fabricated completion are honest; proposal remains conversational',async t=>{
  const m=t.mock.method(ModelRouter,'executeCategoryRequest',async()=>{throw Error('offline');});
  const fallback=await generateSuperSparkResponse('Could you create the next movie?',[],context());
  assert.match(fallback,/couldn’t complete/);assert.match(fallback,/don’t have a verified action result/);
  m.mock.mockImplementation(async()=>"I've published your movie.");
  const guarded=await generateSuperSparkResponse('Do the next thing',[],context());
  assert.match(guarded,/No.*confirmed|Nothing new is confirmed/i);
  assert.doesNotMatch(guarded,/published your movie/);
  assert.equal(looksLikeUnverifiedAssistantCompletion("I’d write an outline around the door."),false);
  assert.equal(looksLikeUnverifiedAssistantCompletion("I've generated your video."),true);
  assert.equal(looksLikeUnverifiedAssistantCompletion("Your account has been connected."),true);
  assert.equal(looksLikeUnverifiedAssistantCompletion("I've drafted a short opening scene below."),false);
});
