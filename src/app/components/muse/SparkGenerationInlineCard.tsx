import React, { useRef, useState } from "react";
import { Image as ImageIcon, Video as VideoIcon, Mic as MicIcon, Check, X, RotateCcw } from "lucide-react";
import {
  generationReceipt, GENERATION_CANCELLED_RECEIPT, withGenerationState,
  type GenerationCardPayload,
} from "../../services/chat/generationChat";
import { useAuth } from "../../state/AuthContext";

/**
 * Inline generation cost gate (image, still-first video, voice). Shows the
 * exact credit quote from the metered pipeline before anything is
 * reserved; Confirm runs that same pipeline (reserve -> provider ->
 * settle, release on failure) with real stage progress, then the
 * viewable/playable result and a receipt. Video quotes its first-frame
 * still and the motion step separately and as one total; a retry after
 * the still exists reuses that still instead of charging for it again.
 * Cancel at the gate spends nothing. Done collapses to the receipt line
 * via onCollapse. Run state is written back into the card payload via
 * onUpdate, so a reload restores done/failed instead of resurrecting
 * the cost gate over a paid run; a card found still "running" after a
 * reload offers no Confirm/Retry, since it may already have settled.
 */
export function SparkGenerationInlineCard({ payload, userId, onCollapse, onUpdate }: {
  payload: GenerationCardPayload;
  userId?: string | null;
  onCollapse: (receipt: string) => void;
  onUpdate?: (payload: GenerationCardPayload) => void;
}) {
  const isVideo = payload.kind === "video";
  const isVoice = payload.kind === "voice";
  const [stage, setStage] = useState<
    "gate" | "still" | "reserved" | "generating" | "done" | "failed" | "interrupted"
  >(payload.state === "done" ? "done"
    : payload.state === "failed" ? "failed"
    : payload.state === "running" ? "interrupted" : "gate");
  const [resultUrl, setResultUrl] = useState<string | null>(payload.resultUrl ?? null);
  const [librarySaved, setLibrarySaved] = useState<boolean | null>(
    payload.librarySaved ?? null);
  const auth = useAuth();
  const [error, setError] = useState<string | null>(payload.error ?? null);
  const running = useRef(false);
  const stillUrl = useRef<string | null>(payload.stillUrl ?? null);
  const current = useRef(payload);
  const persist = (patch: Partial<GenerationCardPayload>) => {
    current.current = withGenerationState(current.current, patch);
    onUpdate?.(current.current);
  };
  const insufficient = payload.balance !== null && payload.balance < payload.credits;

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setError(null);
    persist({ state: "running", error: undefined });
    try {
      if (isVoice) {
        setStage("reserved");
        const { submitMeteredVoice } = await import(
          "../../services/production/studioVoiceSubmit");
        const url = await submitMeteredVoice({
          text: payload.prompt,
          userId,
          tag: "chat_voice",
          providerId: payload.providerId,
          modelId: payload.modelId,
          onStage: (s) => setStage(s),
        });
        setResultUrl(url);
        setStage("done");
        persist({ state: "done", resultUrl: url });
        // Persist to Library (Voices): the data URL dies with this card.
        // Save failure never fails the paid result; the receipt says so.
        const { persistStudioVoiceToLibrary } = await import(
          "../../services/production/studioVoiceLibrary");
        const saved = await persistStudioVoiceToLibrary({
          audioUrl: url,
          brandId: auth.brand?.id,
          script: payload.prompt,
          providerId: payload.providerId,
          modelId: payload.modelId,
        });
        setLibrarySaved(Boolean(saved));
        persist({ librarySaved: Boolean(saved) });
        return;
      }
      if (!isVideo) {
        setStage("reserved");
        const { submitMeteredStoryboardImage } = await import(
          "../../services/production/studioImageSubmit");
        const url = await submitMeteredStoryboardImage({
          prompt: payload.prompt,
          userId,
          tag: "chat_image",
          onStage: (s) => setStage(s),
        });
        setResultUrl(url);
        setStage("done");
        persist({ state: "done", resultUrl: url });
        return;
      }
      if (!stillUrl.current) {
        setStage("still");
        const { submitMeteredStoryboardImage } = await import(
          "../../services/production/studioImageSubmit");
        stillUrl.current = await submitMeteredStoryboardImage({
          prompt: payload.prompt,
          userId,
          tag: "chat_video_still",
          aspectRatio: "9:16",
          onStage: () => setStage("still"),
        });
        persist({ stillUrl: stillUrl.current });
      }
      setStage("reserved");
      const { submitMeteredVideo } = await import(
        "../../services/production/studioVideoSubmit");
      const url = await submitMeteredVideo({
        prompt: payload.prompt,
        firstFrameUrl: stillUrl.current,
        userId,
        tag: "chat_video",
        durationSec: payload.durationSec,
        providerId: payload.providerId,
        modelId: payload.modelId,
        onStage: (s) => setStage(s),
      });
      setResultUrl(url);
      setStage("done");
      persist({ state: "done", resultUrl: url });
    } catch (err) {
      const message = err instanceof Error ? err.message : `${isVideo ? "Video" : isVoice ? "Voice" : "Image"} generation failed.`;
      setError(message);
      setStage("failed");
      persist({ state: "failed", error: message,
        stillUrl: stillUrl.current ?? undefined });
    } finally {
      running.current = false;
    }
  };

  return (
    <section className="v16-inline-insight spark-generation-card"
      aria-label={isVideo ? "Generate video" : isVoice ? "Generate voiceover" : "Generate image"}>
      <header>
        <span className="v16-inline-icon">
          {isVideo ? <VideoIcon size={18} /> : isVoice ? <MicIcon size={18} /> : <ImageIcon size={18} />}
        </span>
        <div>
          <b>{isVideo ? "Generate video" : isVoice ? "Generate voiceover" : "Generate image"}</b>
          <small>{payload.prompt}</small>
        </div>
      </header>

      {stage === "gate" && (
        <div className="spark-settings-confirm" role="alert">
          <p>
            This will cost {payload.credits} credit{payload.credits === 1 ? "" : "s"}
            {isVideo && payload.stillCredits !== undefined && payload.videoCredits !== undefined
              ? ` in total: ${payload.stillCredits} for the first-frame still (${payload.stillProviderId} · ${payload.stillModelId}) and ${payload.videoCredits} for ${payload.durationSec ?? 5} seconds of motion (${payload.providerId} · ${payload.modelId})`
              : isVoice && payload.characterCount !== undefined
                ? ` for ${payload.characterCount} characters (${payload.providerId} · ${payload.modelId})`
                : ` (${payload.providerId} · ${payload.modelId})`}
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

      {(stage === "still" || stage === "reserved" || stage === "generating") && (
        <p role="status">
          {stage === "still"
            ? `Generating the first-frame still (${payload.stillProviderId} · ${payload.stillModelId})…`
            : stage === "reserved"
              ? `Reserving ${isVideo ? payload.videoCredits ?? payload.credits : payload.credits} credits…`
              : `Generating your ${isVideo ? "video" : isVoice ? "voiceover" : "image"} (${payload.providerId} · ${payload.modelId})…`}
        </p>
      )}

      {stage === "done" && !resultUrl && (
        <div>
          <p>{generationReceipt(payload, "")}
            {isVoice && librarySaved === true && " Saved to your Library under Voices."}
            {isVoice && librarySaved !== true && " Check your Library under Voices for the audio."}
          </p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card"
              onClick={() => onCollapse(generationReceipt(payload, "")
                + (isVoice && librarySaved ? " Saved to your Library under Voices." : ""))}>
              <Check size={14} /> Done
            </button>
          </div>
        </div>
      )}

      {stage === "interrupted" && (
        <div role="alert">
          <p>
            This generation was already confirmed and may have finished
            before the page reloaded, so there is no Confirm or Retry
            here — running it again could charge you twice. Check your
            Library and credits; ask again if nothing arrived.
          </p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card"
              onClick={() => onCollapse(
                "Generation interrupted by a reload — check your Library and credits before asking again.")}>
              <Check size={14} /> Done
            </button>
          </div>
        </div>
      )}

      {stage === "done" && resultUrl && (
        <div>
          {isVideo ? (
            <video src={resultUrl} controls playsInline
              style={{ width: "100%", borderRadius: 12, display: "block" }} />
          ) : isVoice ? (
            <audio src={resultUrl} controls
              style={{ width: "100%", display: "block" }} />
          ) : (
            <img src={resultUrl} alt={payload.prompt}
              style={{ width: "100%", borderRadius: 12, display: "block" }} />
          )}
          <p>{generationReceipt(payload, "")}
            {isVoice && librarySaved === true && " Saved to your Library under Voices."}
            {isVoice && librarySaved === false && " It could not be saved to your Library, so keep this card open to listen."}
          </p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card"
              onClick={() => onCollapse(
                generationReceipt(payload, isVoice ? "" : resultUrl)
                + (isVoice && librarySaved ? " Saved to your Library under Voices." : ""))}>
              <Check size={14} /> Done
            </button>
          </div>
        </div>
      )}

      {stage === "failed" && (
        <div role="alert">
          <p>
            That did not finish: {error}{" "}
            {isVideo && stillUrl.current
              ? `The first-frame still was generated (${payload.stillCredits} credits); any reserved video credits were released, and Retry reuses that still.`
              : "Any reserved credits were released."}
          </p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card" onClick={() => void run()}>
              <RotateCcw size={14} /> Retry — {isVideo && stillUrl.current
                ? payload.videoCredits ?? payload.credits
                : payload.credits} credits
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
