import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canStartAssetGeneration } from '../production/characterSheetGate';
import { parseIntentDeterministically } from '../production/intent/productionIntentInterpreter';
import { domainViralSparkToInsert, viralSparkRowToDomain } from '../../backend/mappers/workspaceMappers';
import { readFileSync } from 'node:fs';

test('original film planning gate blocks every format before any generator, even with a valid sheet', () => {
  for (const contentFormat of ['host','story','anime','faceless']) {
    const res = canStartAssetGeneration({ brief:{originalFilmMediaReady:false}, formatSettings:{contentFormat}, character:{characterSheetUrl:'https://example.test/approved.png'} });
    assert.equal(res.allowed,false);
    assert.match(res.reason||'', /screenplay approval/i);
  }
});
test('new horror movie with dark scene does not mutate an unrelated active scene', () => {
  const result = parseIntentDeterministically('Create a horror film with a dark scene at a lighthouse');
  assert.equal(result.intentType, 'create_standalone');
  assert.equal(result.requiresConfirmation, true);
});
test('film request metadata roundtrips in existing viral evidence JSON (no new table)', () => {
  const originalFilm = {genre:'romance',premise:'Two people meet in a library.',kind:'fiction' as const,medium:'live_action' as const};
  const row = domainViralSparkToInsert('brand',{id:'spark',title:'Original film: Library',originalFilm} as any);
  const restored = viralSparkRowToDomain({...row,id:'spark'} as any);
  assert.deepEqual(restored.originalFilm,originalFilm);
});
test('original film draft return precedes legacy compiler and auto asset dispatch', () => {
  const service=readFileSync('src/app/services/productionService.ts','utf8');
  const context=readFileSync('src/app/state/SparkContext.tsx','utf8');
  assert.ok(service.indexOf('if (params.spark.originalFilm)')<service.indexOf('const plan = createProductionPlan('));
  assert.ok(context.indexOf('if (stableEnrichedProd.brief?.originalFilmMediaReady === false || !genStillOn') < context.indexOf('// Chain asset generation automatically'));
  assert.ok(context.includes('isGeneratingAssets: genStillOn && enrichedBrief.originalFilmMediaReady !== false'));
});
