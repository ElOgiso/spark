import test from "node:test";
import assert from "node:assert/strict";
import {resolveActiveVideoProvider,resolveAllowedDurationsSec,resolveMaxNativeClipSec} from "./providerCapabilities";
import {buildPreferredVideoAiPreferenceUpdate} from "./preferredVideoAiPreference";
import {getModelsForProviderAndCapability,MODEL_CATALOG} from "./modelCatalog";
import {AIProviderOrchestrator} from "./AIProviderOrchestrator";

test("an explicitly pinned GPU provider never silently falls back to a paid model", () => {
  const p = resolveActiveVideoProvider({preferredVideoProvider:"spark_gpu",customKeys:{gemini:"not-a-real-key"}});
  assert.equal(p.providerId,"spark_gpu");
  assert.deepEqual(p.allowedDurationsSec,[5]);
  assert.equal(p.supportsNativeAudio,true);
  assert.equal(p.videoCapability.maxMultimodalReferences,1);
  assert.deepEqual(resolveAllowedDurationsSec("spark_gpu"),[5]);
  assert.equal(resolveMaxNativeClipSec("spark_gpu"),5);
  assert.notEqual(resolveActiveVideoProvider({preferredVideoProvider:"auto",customKeys:{gemini:"not-a-real-key"}}).providerId,"spark_gpu");
});
test("GPU selection uses the existing model preference but is not publicly enumerated", () => {
  const p=buildPreferredVideoAiPreferenceUpdate({providerId:"spark_gpu"});
  assert.equal(p.formatPatch.preferredVideoProvider,"spark_gpu");
  assert.equal(p.formatPatch.preferredVideoModel,"ltx-2.3-experimental");
  assert.equal(p.aiSettings.routing.videoGeneration,"spark_gpu");
  assert.equal(getModelsForProviderAndCapability("spark_gpu","Image Generation").length,0);
  assert.equal(MODEL_CATALOG.some((p)=>p.provider==="spark_gpu"),false);
});
test("generic provider orchestration must not fall back for explicit GPU", async () => {
  await assert.rejects(AIProviderOrchestrator.execute({prompt:"test",preferredProvider:"spark_gpu",capability:"Video Generation"}),/no fallback/i);
});
