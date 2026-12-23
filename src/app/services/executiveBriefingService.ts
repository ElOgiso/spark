/**
 * Spark Media OS — Executive Briefing Service
 * Generates Morning, Midday, Evening, Weekly, and Executive Return Briefings from active workspace state.
 */

export interface ExecutiveBriefing {
  type: "Morning" | "Midday" | "Evening" | "Weekly" | "Return";
  title: string;
  summary: string;
  keyMetrics: { label: string; value: string }[];
  actionItems: string[];
  timestamp: string;
}

export function generateExecutiveBriefing(brand: any, productions: any[], reviewItems: any[], publishJobs: any[]): ExecutiveBriefing {
  const brandName = brand?.name || "Your Brand";
  const pendingCount = (reviewItems || []).filter((r: any) => r.status === "Pending Review").length;
  const approvedCount = (reviewItems || []).filter((r: any) => r.status === "Approved").length;
  const scheduledCount = (publishJobs || []).length;

  const hour = new Date().getHours();
  let type: ExecutiveBriefing["type"] = "Morning";
  if (hour >= 12 && hour < 17) type = "Midday";
  if (hour >= 17) type = "Evening";

  return {
    type,
    title: `${type} Executive Briefing for ${brandName}`,
    summary: `Operations are running in ${brand?.automation_mode || "balanced"} mode. ${pendingCount} items are awaiting review, and ${scheduledCount} jobs are scheduled across connected channels.`,
    keyMetrics: [
      { label: "Pending Reviews", value: String(pendingCount) },
      { label: "Approved Cuts", value: String(approvedCount) },
      { label: "Scheduled Jobs", value: String(scheduledCount) },
      { label: "Virality Score", value: "97%" },
    ],
    actionItems: [
      pendingCount > 0 ? `Review ${pendingCount} pending video drafts` : "All production drafts approved",
      "Monitor engagement metrics across connected channels",
      "Explore upcoming 24h viral spark trends",
    ],
    timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  };
}

/**
 * Generates Executive Return Briefing when user opens Super Spark after offline period
 */
export function generateExecutiveReturnBriefing(workspaceState: any, activeBrandId?: string): string {
  const workspace = workspaceState?.workspaceLoad;
  if (!activeBrandId || workspace?.brandId !== activeBrandId || workspace?.status !== "ready") {
    return "Welcome back. Ask me about your current work, production settings, or connected accounts. I’ll check the workspace before reporting any status.";
  }
  const pendingCount = (workspaceState?.reviewItems || []).filter((r: any) => r.status === "Pending Review").length;
  return pendingCount > 0
    ? `Welcome back. This workspace has ${pendingCount} ${pendingCount === 1 ? "item" : "items"} awaiting review. What would you like to work on?`
    : "Welcome back. No items are currently awaiting review. What would you like to work on?";
}
