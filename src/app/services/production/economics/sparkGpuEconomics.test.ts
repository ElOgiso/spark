import test from "node:test";
import assert from "node:assert/strict";
import { CostEngine } from "./costEngine";

const config = { providerId:"spark_gpu",modelId:"ltx-2.3-experimental",modality:"video" as const, durationSeconds:5 };
test("included compute units are not a zero-dollar quote",()=>{
  const estimate=CostEngine.estimateCost(config);
  assert.equal(estimate.amount,null);
  assert.equal(estimate.status,"UNKNOWN");
  assert.equal(CostEngine.evaluateBudget(estimate,0).approved,false);
});
test("GPU success and failure preserve unknown USD even with CU evidence",()=>{
  for(const submissionState of ["succeeded","failed","timeout","unknown"] as const){
    const result=CostEngine.calculateActualCost({...config,submissionState,usage:{computeUnits:1.2,durationSeconds:5}});
    assert.equal(result.amount,null);
    assert.equal(result.status,"UNKNOWN");
    assert.equal(result.usage?.computeUnits,1.2);
  }
  const unreported=CostEngine.calculateActualCost({...config,submissionState:"failed"});
  assert.equal(unreported.amount,null);
});
