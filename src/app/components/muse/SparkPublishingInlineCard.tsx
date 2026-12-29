import React, { useRef, useState } from "react";
import { Send, Check, X, RotateCcw } from "lucide-react";
import {
  eligibleAccounts, noAccountPhrase, platformLabel, publishingBlockedReceipt,
  publishingReceipt, PUBLISHING_CANCELLED_RECEIPT,
  type PublishingAccount, type PublishingCardPayload,
} from "../../services/chat/publishingChat";

/** Normalised platform key -> provider name the real publisher expects. */
const PROVIDER_BY_PLATFORM: Record<string, string> = {
  youtube: "YouTube Shorts",
  x: "Twitter/X",
  tiktok: "TikTok",
  instagram: "Instagram",
  facebook: "Facebook",
  linkedin: "LinkedIn",
};

/**
 * Inline publishing gate. Shows the real connected accounts for the
 * target platform and the latest production, and confirms before
 * anything is sent. Confirm runs the real publisher
 * (socialConnectorFramework.publish) and reports exactly what it
 * returned — a verified link, or its own error with Retry. With no
 * connected account it says so plainly and publishes nothing.
 * Done/cancel collapses to a one-line receipt via onCollapse.
 */
export function SparkPublishingInlineCard({ payload, onCollapse }: {
  payload: PublishingCardPayload;
  onCollapse: (receipt: string) => void;
}) {
  const accounts = eligibleAccounts(payload);
  const [chosen, setChosen] = useState<PublishingAccount | null>(
    accounts.length === 1 ? accounts[0] : null);
  const [stage, setStage] = useState<"gate" | "publishing" | "done" | "failed">("gate");
  const [postUrl, setPostUrl] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  const run = async () => {
    if (running.current || !chosen) return;
    running.current = true;
    setError(null);
    setStage("publishing");
    try {
      const { socialConnectorFramework } = await import(
        "../../services/socialIntegrationService");
      const provider = PROVIDER_BY_PLATFORM[chosen.platform] || chosen.platform;
      const accessToken = await socialConnectorFramework
        .getValidAccessToken(chosen.platform).catch(() => "");
      const result = await socialConnectorFramework.publish(
        provider as never, accessToken,
        { title: payload.latestProduction?.title, ask: payload.ask });
      if (result.success) {
        setPostUrl(result.postUrl);
        setStage("done");
      } else {
        setError(result.error || "Publishing did not complete.");
        setStage("failed");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Publishing did not complete.");
      setStage("failed");
    } finally {
      running.current = false;
    }
  };

  return (
    <section className="v16-inline-insight spark-publishing-card" aria-label="Publish">
      <header>
        <span className="v16-inline-icon"><Send size={18} /></span>
        <div>
          <b>Publish to {platformLabel(payload.platform)}</b>
          <small>
            {payload.latestProduction
              ? `${payload.latestProduction.title} · ${payload.latestProduction.status}`
              : payload.ask}
          </small>
        </div>
      </header>

      {accounts.length === 0 && stage === "gate" && (
        <div className="spark-settings-confirm" role="alert">
          <p>
            No {noAccountPhrase(payload.platform)} is connected in this
            workspace yet, so there is nowhere to publish to. Nothing was uploaded.
            Connect the account first, then ask again.
          </p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card"
              onClick={() => onCollapse(publishingBlockedReceipt(payload))}>
              <Check size={14} /> Got it
            </button>
          </div>
        </div>
      )}

      {accounts.length > 0 && stage === "gate" && (
        <div className="spark-settings-confirm" role="alert">
          <p>
            Publish{payload.latestProduction ? ` “${payload.latestProduction.title}”` : " this"}
            {" "}to {platformLabel(payload.platform)}? Nothing is uploaded until you confirm.
          </p>
          {accounts.length > 1 && (
            <div className="v16-inline-actions" role="radiogroup" aria-label="Choose account">
              {accounts.map((account) => (
                <button key={`${account.platform}:${account.handle}`}
                  role="radio" aria-checked={chosen === account}
                  className={chosen === account ? "v16-primary-card" : undefined}
                  onClick={() => setChosen(account)}>
                  {platformLabel(account.platform)} · {account.handle || account.displayName}
                </button>
              ))}
            </div>
          )}
          {accounts.length === 1 && (
            <p>Account: {accounts[0].handle || accounts[0].displayName}</p>
          )}
          <div className="v16-inline-actions">
            <button className="v16-primary-card" disabled={!chosen}
              onClick={() => void run()}>
              <Check size={14} /> Confirm publish
            </button>
            <button onClick={() => onCollapse(PUBLISHING_CANCELLED_RECEIPT)}>
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}

      {stage === "publishing" && (
        <p role="status">Publishing to {platformLabel(chosen?.platform ?? payload.platform)}…</p>
      )}

      {stage === "done" && chosen && (
        <div>
          <p>{publishingReceipt(payload, chosen, postUrl)}</p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card"
              onClick={() => onCollapse(publishingReceipt(payload, chosen, postUrl))}>
              <Check size={14} /> Done
            </button>
          </div>
        </div>
      )}

      {stage === "failed" && (
        <div role="alert">
          <p>That did not publish: {error} Nothing was uploaded.</p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card" onClick={() => void run()}>
              <RotateCcw size={14} /> Retry
            </button>
            <button onClick={() => onCollapse(PUBLISHING_CANCELLED_RECEIPT)}>
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
