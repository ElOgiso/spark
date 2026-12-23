import { runtimeFetch } from "../../backend/runtimeFetch";
/**
 * Server-side provider availability probe & cache.
 * Avoids treating server-only keyed providers (like Higgsfield) as unavailable in the browser.
 */

import { mergeLiveModelsIntoCatalog } from "./modelCatalog";

let serverProviderCache: Record<string, boolean> = {};
let catalogObservedAt = 0;
let catalogConfiguration: Record<string, boolean> = {};
let probePromise: Promise<Record<string, boolean>> | null = null;

export function isServerProviderAvailable(providerId: string): boolean {
  if (typeof serverProviderCache[providerId] === "boolean") {
    return serverProviderCache[providerId];
  }
  return false;
}

export function setServerProviderAvailable(providerId: string, available: boolean): void {
  serverProviderCache[providerId] = available;
}

export function clearServerProviderCache(): void {
  serverProviderCache = {};
  probePromise = null;
  catalogObservedAt = 0;
  catalogConfiguration = {};
}

export function getServerProviderCache(): Record<string, boolean> {
  return { ...serverProviderCache };
}

export async function probeServerProviders(): Promise<Record<string, boolean>> {
  if (probePromise) return probePromise;
  if (typeof window === "undefined" || typeof fetch === "undefined") {
    return serverProviderCache;
  }

  probePromise = (async () => {
    try {
      const res = await runtimeFetch("/api/runtime/execute", { method: "GET" });
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data.providers === "object") {
          serverProviderCache = { ...serverProviderCache, ...data.providers };
          catalogConfiguration = { ...data.providers };
          catalogObservedAt = typeof data.fetchedAt === "number" ? data.fetchedAt : 0;
        }
        if (data && typeof data.modelsByProvider === "object") {
          mergeLiveModelsIntoCatalog(data.modelsByProvider);
        }
      }
    } catch (err) {
      // Non-fatal probe failure (e.g. offline / mock test)
      console.warn("[serverProviderProbe] notice:", err);
    }
    return serverProviderCache;
  })();

  return probePromise;
}

// Automatically probe on browser startup
if (typeof window !== "undefined") {
  probeServerProviders().catch(() => {});
}


// Owner eligibility is never cached in localStorage and is checked separately
// from the public model catalog. Actual submit checks owner + units on server.
export async function probeGpuProviderEligibility(): Promise<boolean> {
  try {
    const res = await runtimeFetch("/api/runtime/video", {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({action:"gpu_provider_eligibility"}),
    });
    const result = res.ok ? await res.json() : null;
    const eligible = result?.eligible === true && result?.model === "ltx-2.3-experimental" && result?.maxSeconds === 5 && result?.width === 512 && result?.height === 288;
    return eligible;
  } catch {
    return false;
  }
}

/** Public catalog only proves server configuration, never owner authorization or tool access. */
export function readProviderConfigurationEvidence(providerId: string, now = Date.now()): "configured" | "not_configured" | "unverified" {
  if (!Number.isFinite(catalogObservedAt) || catalogObservedAt <= 0 || catalogObservedAt > now || now - catalogObservedAt > 15 * 60_000) return "unverified";
  const configured = catalogConfiguration[providerId];
  return configured === true ? "configured" : configured === false ? "not_configured" : "unverified";
}
