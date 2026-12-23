export type HealthStatus = 'healthy' | 'degraded' | 'error' | 'disabled' | 'unknown';

export interface HealthMetrics {
  status: HealthStatus;
  latencyMs?: number;
  errorRate?: number;
  lastCheck?: string;
}

export class ServiceHealthMonitor {
  private static instance: ServiceHealthMonitor;
  private metricsMap: Map<string, HealthMetrics> = new Map();
  private observedIds = new Set<string>();
  private sampleCounts = new Map<string, number>();

  static getInstance(): ServiceHealthMonitor {
    if (!ServiceHealthMonitor.instance) {
      ServiceHealthMonitor.instance = new ServiceHealthMonitor();
    }
    return ServiceHealthMonitor.instance;
  }

  /** True only after a real execution outcome or an explicit setMetrics call. */
  hasObservation(id: string): boolean {
    return this.getMetrics(id).status === "disabled" || (this.observedIds.has(id) && this.getMetrics(id).status !== "unknown");
  }

  getMetrics(id: string): HealthMetrics {
    const metrics = this.metricsMap.get(id);
    if (metrics?.status === "disabled") return { status: "disabled" };
    const checked = metrics?.lastCheck ? Date.parse(metrics.lastCheck) : NaN;
    if (!metrics || !Number.isFinite(checked) || checked > Date.now() || Date.now() - checked > 15 * 60_000) {
      return { status: "unknown" };
    }
    return { ...metrics };
  }

  clearObservation(id: string): void {
    this.metricsMap.delete(id);
    this.observedIds.delete(id);
    this.sampleCounts.delete(id);
  }

  setEnabled(id: string, enabled: boolean): void {
    this.clearObservation(id);
    if (!enabled) this.metricsMap.set(id, { status: "disabled" });
  }

  setMetrics(id: string, metrics: HealthMetrics): void {
    this.metricsMap.set(id, metrics);
    this.observedIds.add(id);
  }

  /**
   * Fold one finished provider attempt into the snapshot the canonical router reads.
   * A single failure degrades. Error requires a repeated failure rate, so one timeout
   * does not hard-reject the provider.
   */
  recordOutcome(id: string, outcome: { ok: boolean; latencyMs: number }): void {
    if (this.getMetrics(id).status === "disabled") return;
    const prev = this.hasObservation(id) ? this.getMetrics(id) : undefined;
    if (!prev) this.sampleCounts.delete(id);
    const samples = (this.sampleCounts.get(id) || 0) + 1;
    this.sampleCounts.set(id, samples);
    const prevErrors = prev ? (prev.errorRate ?? 0) * (samples - 1) : 0;
    const errorRate = (prevErrors + (outcome.ok ? 0 : 1)) / samples;
    const latencyMs = prev
      ? Math.round((prev.latencyMs ?? outcome.latencyMs) * 0.7 + Math.max(0, outcome.latencyMs) * 0.3)
      : Math.max(0, Math.round(outcome.latencyMs));
    let status: HealthStatus = "healthy";
    if (!outcome.ok && samples < 2) status = "degraded";
    else if (errorRate >= 0.5) status = "error";
    else if (errorRate >= 0.25) status = "degraded";
    this.setMetrics(id, {
      status,
      latencyMs,
      errorRate,
      lastCheck: new Date().toISOString(),
    });
  }
}
