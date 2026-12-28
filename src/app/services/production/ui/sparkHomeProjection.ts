import type { Production, PublishJob, ReviewItem } from "../../../domain/types";
import { publishedSparkPosts, normalizeSocialPlatform } from "../../../domain/sparkExperience";

/**
 * Awaiting-review source of truth (Production.status contract):
 * Drafting | Generating | Ready for Review | Approved | Needs Edit |
 * Published | Failed | Cancelled. Only "Ready for Review" awaits a
 * review decision. Drafting/Generating is still being made, Needs Edit
 * was already reviewed (needsAttention), and Approved/Published/Failed/
 * Cancelled are terminal for review, so a stale "Pending Review"
 * ReviewItem row never makes any of them count. A Ready for Review
 * production counts with or without a review row.
 */
export function isProductionAwaitingReview(p: { status?: string; isGeneratingAssets?: boolean }): boolean {
  return !p.isGeneratingAssets && String(p.status).toLowerCase() === "ready for review";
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
  const needsReview = productions.filter(p => isProductionAwaitingReview(p)); // deduped by production; stale review rows ignored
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
