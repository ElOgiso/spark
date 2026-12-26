import React, { useRef, useState } from "react";
import { Image as ImageIcon, Check, X, RotateCcw } from "lucide-react";
import {
  generationReceipt, GENERATION_CANCELLED_RECEIPT,
  type GenerationCardPayload,
} from "../../services/chat/generationChat";

/**
 * Inline image generation cost gate. Shows the exact credit quote from the
 * metered pipeline before anything is reserved; Confirm runs that same
 * pipeline (reserve -> provider -> settle, release on failure) with real
 * stage progress, then the viewable result and a receipt. Cancel at the
 * gate spends nothing. Done collapses to the receipt line via onCollapse.
 */
export function SparkGenerationInlineCard({ payload, userId, onCollapse }: {
  payload: GenerationCardPayload;
  userId?: string | null;
  onCollapse: (receipt: string) => void;
}) {
  const [stage, setStage] = useState<"gate" | "reserved" | "generating" | "done" | "failed">("gate");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const insufficient = payload.balance !== null && payload.balance < payload.credits;

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setError(null);
    setStage("reserved");
    try {
      const { submitMeteredStoryboardImage } = await import(
        "../../services/production/studioImageSubmit");
      const url = await submitMeteredStoryboardImage({
        prompt: payload.prompt,
        userId,
        tag: "chat_image",
        onStage: (s) => setStage(s),
      });
      setImageUrl(url);
      setStage("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Image generation failed.");
      setStage("failed");
    } finally {
      running.current = false;
    }
  };

  return (
    <section className="v16-inline-insight spark-generation-card" aria-label="Generate image">
      <header>
        <span className="v16-inline-icon"><ImageIcon size={18} /></span>
        <div>
          <b>Generate image</b>
          <small>{payload.prompt}</small>
        </div>
      </header>

      {stage === "gate" && (
        <div className="spark-settings-confirm" role="alert">
          <p>
            This will cost {payload.credits} credit{payload.credits === 1 ? "" : "s"}
            {" "}({payload.providerId} · {payload.modelId})
            {payload.balance !== null
              ? ` — you have ${payload.balance.toLocaleString()} credits.`
              : "."}
            {" "}Nothing is generated or charged until you confirm.
          </p>
          {insufficient && (
            <p>Your balance does not cover this. Ask “show my credits” for refill options.</p>
          )}
          <div className="v16-inline-actions">
            <button className="v16-primary-card" disabled={insufficient || !userId}
              onClick={() => void run()}>
              <Check size={14} /> Confirm — {payload.credits} credits
            </button>
            <button onClick={() => onCollapse(GENERATION_CANCELLED_RECEIPT)}>
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}

      {(stage === "reserved" || stage === "generating") && (
        <p role="status">
          {stage === "reserved"
            ? `Reserving ${payload.credits} credits…`
            : `Generating your image (${payload.providerId} · ${payload.modelId})…`}
        </p>
      )}

      {stage === "done" && imageUrl && (
        <div>
          <img src={imageUrl} alt={payload.prompt}
            style={{ width: "100%", borderRadius: 12, display: "block" }} />
          <p>{generationReceipt(payload, "")}</p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card"
              onClick={() => onCollapse(generationReceipt(payload, imageUrl))}>
              <Check size={14} /> Done
            </button>
          </div>
        </div>
      )}

      {stage === "failed" && (
        <div role="alert">
          <p>That did not finish: {error} Any reserved credits were released.</p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card" onClick={() => void run()}>
              <RotateCcw size={14} /> Retry — {payload.credits} credits
            </button>
            <button onClick={() => onCollapse(GENERATION_CANCELLED_RECEIPT)}>
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
