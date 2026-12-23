import type { GenerationExecution } from "./types";
import type { GenerationTask } from "../specification/generationTask";
import { SPARK_GPU_PROVIDER, SPARK_GPU_MODEL } from "./adapters/sparkGpuAdapter";
import { executionNeedsReconciliation } from "./idempotency";

/** This predicate never enables the provider; it is only used to preserve known pending work. */
export function isPendingGpuTask(task:GenerationTask):boolean {
 return task.selectedProvider===SPARK_GPU_PROVIDER&&task.selectedModel===SPARK_GPU_MODEL&&task.kind==="video"&&task.status==="running"&&task.reconciliationRequired===true;
}
export function isPendingGpuExecution(execution:GenerationExecution):boolean {
 return execution.provider===SPARK_GPU_PROVIDER&&execution.model===SPARK_GPU_MODEL&&executionNeedsReconciliation(execution);
}
/** A pending outcome is nonterminal, even after a lost connection or client refresh. */
export const GPU_PENDING_MESSAGE="GPU candidate is queued or rendering. Its existing job will be checked before any new submission.";

/** Internal control signal: the execution is persisted and needs another status check, not another render. */
export class GpuRenderPending extends Error {
 constructor(public readonly taskId: string) { super(GPU_PENDING_MESSAGE); this.name = "GpuRenderPending"; }
}
