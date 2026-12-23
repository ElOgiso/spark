import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOriginalFilmScreenplayPrompt, compileOriginalFilmScreenplay, originalFilmBrief, validateOriginalFilmScreenplay, type FilmScreenplayInput } from './originalFilmScreenplay';
import { ProductionBriefService } from './productionBriefService';
import { ModelRouter } from '../runtime/modelRouter';
import { ProductionGenerationGuard } from './ProductionGenerationGuard';

const character:any={id:'ada-lock',name:'Adesuwa',style:'cowhide wardrobe and body paint',traits:['courageous'],imageUrl:'https://example.invalid/reference',voice:{language:'Nigerian English',tone:'warm'}};
const input=(genre='suspense',kind:'fiction'|'documentary'='fiction'):FilmScreenplayInput=>{
  const request={genre,premise:'A lantern keeper must decide whether to open the lighthouse door.',kind,medium:'live_action' as const};
  return {request,spark:{id:'film-spark',title:'The lantern',hook:'An original film',platformFit:'YouTube Long-form',brandFitScore:80,originalFilm:request} as any,brand:{id:'film-brand',name:'Existing studio',contentFormat:'host',formatSettings:{targetDurationSec:60}} as any,character,characters:[character],targetDurationSec:60,productionMode:'cinematic'};
};
const data=(i:FilmScreenplayInput,withDialogue=false)=>{
  const firstEnd='The keeper lifts her hand to the door latch as the shadow passes.';
  return {
    title:'The lantern',logline:'A lone keeper must respond to a light across the inlet.',
    openingQuestion:'Who needs help outside the locked door?',payoff:'The keeper commits to opening the door.',
    targetDurationSec:i.targetDurationSec,genre:i.request.genre,
    cast:[{id:character.id,name:character.name,appearance:'Preserve the existing cowhide wardrobe, short hair, paint and facial features.',performance:'Voice low and controlled; fear held in a steady jaw.',referenceStatus:'existing_reference'}],
    locations:[{id:'light',name:'Lighthouse',layout:'Door on west wall, window towards sea, latch at waist height.',lighting:'Lantern light from the table, moon light through the eastern window.',continuityLocks:['Lantern stays on eastern table','Door opens inward from left hinge']}],
    scenes:[
      {id:'one',title:'The signal',durationSec:17,locationId:'light',castIds:[character.id],transition:'start',transitionReason:'Introduce the unanswered signal.',startState:'The keeper closes the lantern cover and faces a sealed door.',stimulus:'Three distant knocks echo from beyond the wall.',choice:'She leaves the table to investigate the latch.',action:'She sets down the lantern cover and walks toward the west wall.',reaction:'A shadow crosses the narrow gap underneath the door.',consequence:'She recognizes that someone is waiting outside.',endState:firstEnd,dialogue:[],sound:'Distant surf, dry knocks, floorboards.'},
      {id:'two',title:'The response',durationSec:43,locationId:'light',castIds:[character.id],transition:'continuous',transitionReason:'Carry her unresolved gesture into the decision.',startState:firstEnd,stimulus:'A second, weaker knock interrupts the keeper’s hesitation.',choice:'She chooses to trust the signal rather than abandon the visitor.',action:'She lowers the latch, braces the door, and opens a hand-width gap.',reaction:'She sees a silhouette and steps back, extending the lantern toward it.',consequence:'Light reaches the visitor; the danger of her choice is now visible.',endState:'The door stands open, her lantern hand extended.',dialogue:withDialogue?[{speakerId:character.id,line:'Who is there?',delivery:'in_world'}]:[],sound:'Metal latch scraping, inhalation, wind through the opened doorway.'},
    ],
    documentaryClaims:i.request.kind==='documentary'?[{claim:'Lighthouse operational context needs verification.',verification:'pending',researchNeed:'Obtain primary archival record before factual script.'}]:[],
    researchNeeds:i.request.kind==='documentary'?['Verify operational period in primary record.']:[],
  };
};

test('silent film earns nonuniform duration, no mandatory dialogue, CTA or host copy; remains draft', async()=>{
  const i=input('silent contemplative drama');
  const d=data(i);
  let writes=0;
  const screenplay=await compileOriginalFilmScreenplay(i,async prompt=>{
    writes++;assert.match(prompt,/No compulsory narrator, spoken-word floor/);assert.match(prompt,/silent contemplative drama/);return JSON.stringify(d);
  });
  const brief=originalFilmBrief(i,screenplay);
  assert.equal(writes,1);
  assert.deepEqual(brief.beats?.map(b=>b.durationSec),[17,43]);
  assert.deepEqual(brief.beats?.map(b=>b.spokenLines),['','']);
  assert.equal(brief.spokenCta,'');
  assert.equal(brief.onScreenCta,'');
  assert.equal(brief.offerCta,undefined);
  assert.equal(brief.narrativeScript,undefined);
  assert.equal(brief.originalFilmMediaReady,false);
  assert.equal(brief.originalFilmScreenplay?.readyForMedia,false);
  assert.match(brief.scriptOutline,/lowers the latch/);
  assert.doesNotMatch(brief.scriptOutline,/like and subscribe|audience pain point/i);
});
test('sparse horror dialogue does not force narration; locked cast ID and exact response retained',()=>{
  const i=input('psychological horror');
  const s=validateOriginalFilmScreenplay(data(i,true),i);
  const b=originalFilmBrief(i,s);
  assert.equal(s.cast[0].referenceStatus,'existing_reference');
  assert.equal(s.scenes[1].dialogue[0].delivery,'in_world');
  assert.equal(b.beats?.[1].spokenLines,'Who is there?');
  assert.match(b.scriptOutline,/Adesuwa: Who is there\?/);
  assert.equal(b.originalFilmMediaReady,false);
});
test('multi-genre and animation use exact scoped request, not brand or host defaults',()=>{
  const i=input('romantic comedy mystery');
  i.request.medium='animation';
  const s=validateOriginalFilmScreenplay(data(i),i);
  assert.equal(s.request.genre,'romantic comedy mystery');assert.equal(s.request.medium,'animation');
  assert.match(buildOriginalFilmScreenplayPrompt(i),/romantic comedy mystery/);
  assert.throws(()=>validateOriginalFilmScreenplay({...data(i),genre:'marketing'},i),/genre or duration/);
});
test('documentary remains research-pending, never marks model claims verified',()=>{
  const i=input('natural history documentary','documentary');
  const d=data(i);
  assert.equal(validateOriginalFilmScreenplay(d,i).documentaryClaims[0].verification,'pending');
  assert.throws(()=>validateOriginalFilmScreenplay({...d,documentaryClaims:[{claim:'Invented record',verification:'verified',researchNeed:'none'}]},i),/verified/);
  assert.throws(()=>validateOriginalFilmScreenplay({...d,researchNeeds:[],documentaryClaims:[]},i),/verification work/);
});
test('rejects missing action, bad continuity, drifted identities, unknown in-world speakers, duration padding and extraneous CTA',()=>{
  const i=input();
  const d=data(i);
  for (const mutation of [
    (x:any)=>{delete x.scenes[0].stimulus;},
    (x:any)=>{x.scenes[1].startState='Discontinuous geography';},
    (x:any)=>{x.scenes[0].endState=x.scenes[0].startState;},
    (x:any)=>{x.cast[0].name='New character';},
    (x:any)=>{x.cast.push({id:'not-existing',name:'Proposed',appearance:'An actor',performance:'Moves',referenceStatus:'existing_reference'});},
    (x:any)=>{x.scenes[1].dialogue=[{speakerId:'other',line:'Hello',delivery:'in_world'}];},
    (x:any)=>{x.scenes[1].durationSec++;},
    (x:any)=>{x.cta='Shop now';},
  ]) {
    const copy=structuredClone(d); mutation(copy);
    assert.throws(()=>validateOriginalFilmScreenplay(copy,i),/validation failed/);
  }
});
test('provider outage, incomplete JSON and empty output fail closed after one text attempt',async()=>{
  const i=input();
  for(const write of [async()=>{throw Error('unavailable');},async()=>'{ "scenes": [',async()=>'']) {
    let attempts=0;
    await assert.rejects(()=>compileOriginalFilmScreenplay(i,async()=>{attempts++;return write();}),/screenplay/i);
    assert.equal(attempts,1);
  }
});
test('actual ProductionBriefService entry uses only explicit screenplay branch and makes no media call',async t=>{
  ProductionGenerationGuard.setEnabled(true);
  const i=input('silent thriller');
  let calls=0;
  t.mock.method(ModelRouter,'executeCategoryRequest',async (category:string,options:any)=>{
    calls++;assert.equal(category,'production');assert.match(options.prompt,/Write an original, screenplay-first film plan/);return JSON.stringify(data(i));
  });
  const b=await ProductionBriefService.generateBrief({spark:i.spark,brand:i.brand,character:i.character,targetDurationSec:60,productionMode:'cinematic'});
  assert.equal(calls,1);
  assert.equal(b.originalFilmScreenplay?.request.genre,'silent thriller');
  assert.equal(b.originalFilmMediaReady,false);
  assert.equal(b.narrativeScript,undefined);
  assert.equal(b.beats?.[0].spokenLines,'');
});
