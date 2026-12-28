import type { Production, PublishJob, ReviewItem } from "../../../domain/types";
import { publishedSparkPosts, normalizeSocialPlatform } from "../../../domain/sparkExperience";

/**
 * Awaiting-review source of truth: a production counts only when it is
 * not still being made. Generating/Drafting (or actively generating
 * assets) work is in progress even if a stale "Pending Review" review
 * row exists for it, so it never counts as awaiting review.
 */
export function isProductionAwaitingReview(p: { status?: string; isGeneratingAssets?: boolean }): boolean {
  return !p.isGeneratingAssets && !["drafting", "generating"].includes(String(p.status).toLowerCase());
}

/** Read-only operational projection. Never transitions jobs or invents performance. */
export function projectSparkHome(input: {
  brandId?: string;
  productions: Production[];
  reviews: ReviewItem[];
  jobs: PublishJob[];
}) {
  const productions = input.productions.filter(p => !input.brandId || !p.brandId || p.brandId === input.brandId);
  const ids = new Set(productions.map(p => p.id));
  const jobs = input.jobs.filter(j => ids.has(j.productionId));
  const reviewIds = new Set(input.reviews.filter(r => ids.has(r.productionId) && r.status === "Pending Review").map(r => r.productionId));
  const needsReview = productions.filter(p => isProductionAwaitingReview(p) && (reviewIds.has(p.id) || String(p.status).toLowerCase() === "ready for review"));
  const needsAttention = productions.filter(p => ["failed", "needs edit"].includes(String(p.status).toLowerCase()) || Boolean(p.lastError));
  const inProgress = productions.filter(p => p.isGeneratingAssets || ["drafting", "generating"].includes(String(p.status).toLowerCase()));
  const scheduled = jobs.filter(j => j.status === "Scheduled" && Number.isFinite(Date.parse(j.scheduledTime)));
  const failedJobs = jobs.filter(j => j.status === "Failed" || j.status === "Needs Review");
  const destinations = new Map<string, { channelId: string; platform: string }>();
  for (const j of jobs) {
    if (j.accountId) destinations.set(`${normalizeSocialPlatform(j.platform)}:${j.accountId}`, { channelId: j.accountId, platform: j.platform });
  }
  const receipts = [...destinations.values()].flatMap(account => publishedSparkPosts(productions, jobs, input.brandId, account));
  const verifiedPosts = receipts.length;
  const verifiedProductionIds = [...new Set(receipts.map(r => r.production.id))];
  const latest = [...productions].sort((a,b) => (Date.parse(b.dateCreated) || 0) - (Date.parse(a.dateCreated) || 0)).slice(0,6);
  return { productions, needsReview, needsAttention, inProgress, scheduled, failedJobs, verifiedPosts, verifiedProductionIds, latest };
}
