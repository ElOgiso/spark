import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link2, Check, X, RotateCcw, Unlink } from "lucide-react";
import {
  connectPlatformLabel, connectReceipt, connectUnavailableReceipt,
  disconnectReceipt, isConnectable, isConnectedStatus, notConnectedReceipt,
  storedAccountFor, CONNECT_CANCELLED_RECEIPT, CONNECTABLE_PLATFORMS,
  type ConnectAccount, type ConnectCardPayload,
} from "../../services/chat/connectChat";

/** Normalised platform key -> provider name the real connector expects. */
const PROVIDER_BY_PLATFORM: Record<string, string> = {
  youtube: "YouTube Shorts",
  x: "Twitter/X",
};

/** Only the platforms' own authorisation hosts may be opened. */
const AUTH_HOSTS: Record<string, string> = {
  youtube: "https://accounts.google.com/",
  x: "https://twitter.com/",
};

async function readStoredAccounts(
  brandId?: string, userId?: string,
): Promise<ConnectAccount[]> {
  const { getStoredAccountTokens, normalizePlatformKey } = await import(
    "../../services/socialIntegrationService");
  return Object.values(getStoredAccountTokens(brandId, userId)).map((t: any) => ({
    platform: normalizePlatformKey(String(t.platform || "")),
    handle: t.handle || "",
    displayName: t.displayName || "",
    status: String(t.status || ""),
  }));
}

/**
 * Inline connect-accounts gate. Connect opens the platform's own secure
 * OAuth authorisation (getOAuthAuthorizationUrl, the same authority the
 * settings screens use) in a new tab so this chat stays open; returning
 * here, the card re-reads the real stored accounts and only claims
 * "connected" when one is actually there, collapsing to a receipt.
 * Disconnect confirms first, runs the real disconnectConnectedAccount,
 * and verifies the account is gone. Platforms without a real OAuth
 * exchange yet are stated plainly. Nothing is faked.
 */
export function SparkConnectInlineCard({ payload, brandId, userId, onCollapse }: {
  payload: ConnectCardPayload;
  brandId?: string;
  userId?: string;
  onCollapse: (receipt: string) => void;
}) {
  const [platform, setPlatform] = useState<string | null>(payload.platform);
  const [accounts, setAccounts] = useState<ConnectAccount[]>(payload.accounts);
  const [stage, setStage] = useState<
    "gate" | "waiting" | "checking" | "disconnecting" | "failed">("gate");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const running = useRef(false);

  const existing = storedAccountFor(accounts, platform);
  const alreadyConnected = existing !== null && isConnectedStatus(existing.status);
  const label = connectPlatformLabel(platform);

  const checkConnection = useCallback(async (quiet = false) => {
    if (!platform) return;
    if (!quiet) { setStage("checking"); setNotice(null); }
    try {
      const fresh = await readStoredAccounts(brandId, userId);
      setAccounts(fresh);
      const found = storedAccountFor(fresh, platform);
      if (found && isConnectedStatus(found.status)) {
        onCollapse(connectReceipt(found));
        return;
      }
      setStage("waiting");
      if (!quiet) {
        setNotice(
          `${label} is not connected yet. Finish authorisation in the other tab, then check again.`);
      }
    } catch {
      setStage("waiting");
      if (!quiet) setNotice("Could not check connection status just now. Try again.");
    }
  }, [platform, brandId, userId, label, onCollapse]);

  // Returning to this tab after authorising re-checks the real accounts;
  // the connector also announces a completed connection in this tab.
  useEffect(() => {
    if (stage !== "waiting") return;
    const onFocus = () => { void checkConnection(true); };
    const onConnected = () => { void checkConnection(true); };
    window.addEventListener("focus", onFocus);
    window.addEventListener("spark-account-connected", onConnected);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("spark-account-connected", onConnected);
    };
  }, [stage, checkConnection]);

  const openAuthorisation = async () => {
    if (running.current || !platform || !isConnectable(platform)) return;
    running.current = true;
    setError(null);
    try {
      const { getOAuthAuthorizationUrl } = await import(
        "../../services/socialIntegrationService");
      const url = getOAuthAuthorizationUrl(platform, brandId, userId);
      if (!url || !url.startsWith(AUTH_HOSTS[platform])) {
        setError(`${label} authorisation is not configured for this workspace yet. Nothing was connected.`);
        setStage("failed");
        return;
      }
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (!opened) {
        setError(`Your browser blocked the ${label} authorisation tab. Allow pop-ups for Spark, then retry. Nothing was connected.`);
        setStage("failed");
        return;
      }
      setNotice(null);
      setStage("waiting");
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not open ${label} authorisation.`);
      setStage("failed");
    } finally {
      running.current = false;
    }
  };

  const disconnect = async () => {
    if (running.current || !platform) return;
    running.current = true;
    setError(null);
    setStage("disconnecting");
    try {
      const { disconnectConnectedAccount } = await import(
        "../../services/socialIntegrationService");
      await disconnectConnectedAccount(PROVIDER_BY_PLATFORM[platform] || platform);
      const fresh = await readStoredAccounts(brandId, userId);
      setAccounts(fresh);
      if (storedAccountFor(fresh, platform)) {
        setError(`${label} still shows as stored in this workspace, so the disconnect could not be verified.`);
        setStage("failed");
        return;
      }
      onCollapse(disconnectReceipt(platform));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Disconnect did not complete.");
      setStage("failed");
    } finally {
      running.current = false;
    }
  };

  return (
    <section className="v16-inline-insight spark-connect-card" aria-label="Connect account">
      <header>
        <span className="v16-inline-icon"><Link2 size={18} /></span>
        <div>
          <b>{`${payload.action === "disconnect" ? "Disconnect" : "Connect"} ${label}`}</b>
          <small>{payload.ask}</small>
        </div>
      </header>

      {stage === "gate" && payload.action === "connect" && !platform && (
        <div className="spark-settings-confirm" role="alert">
          <p>Which account do you want to connect? Authorisation happens on the platform's own secure page; Spark never sees your password.</p>
          <div className="v16-inline-actions" role="radiogroup" aria-label="Choose platform">
            {CONNECTABLE_PLATFORMS.map((p) => (
              <button key={p} role="radio" aria-checked={platform === p}
                onClick={() => setPlatform(p)}>
                {connectPlatformLabel(p)}
              </button>
            ))}
            <button onClick={() => onCollapse(CONNECT_CANCELLED_RECEIPT)}>
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}

      {stage === "gate" && payload.action === "connect" && platform && !isConnectable(platform) && (
        <div className="spark-settings-confirm" role="alert">
          <p>{`${label} connection is not available in Spark yet, so there is nothing to authorise. YouTube and X can be connected now.`}</p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card"
              onClick={() => onCollapse(connectUnavailableReceipt(platform))}>
              <Check size={14} /> Got it
            </button>
          </div>
        </div>
      )}

      {stage === "gate" && payload.action === "connect" && platform && isConnectable(platform) && alreadyConnected && existing && (
        <div className="spark-settings-confirm" role="alert">
          <p>{label} is already connected{existing.handle || existing.displayName ? ` (${existing.handle || existing.displayName})` : ""} in this workspace.</p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card"
              onClick={() => onCollapse(connectReceipt(existing))}>
              <Check size={14} /> Done
            </button>
            <button onClick={() => void openAuthorisation()}>
              <RotateCcw size={14} /> Reconnect
            </button>
          </div>
        </div>
      )}

      {stage === "gate" && payload.action === "connect" && platform && isConnectable(platform) && !alreadyConnected && (
        <div className="spark-settings-confirm" role="alert">
          <p>
            Connect {label} to this workspace? You will authorise on {label}'s
            own secure page in a new tab, then come back here — this chat stays
            open and nothing is connected until you approve there.
          </p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card" onClick={() => void openAuthorisation()}>
              <Link2 size={14} /> Connect {label}
            </button>
            <button onClick={() => onCollapse(CONNECT_CANCELLED_RECEIPT)}>
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}

      {stage === "gate" && payload.action === "disconnect" && !existing && (
        <div className="spark-settings-confirm" role="alert">
          <p>{`No ${label} account is connected in this workspace, so there is nothing to disconnect. Nothing changed.`}</p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card"
              onClick={() => onCollapse(notConnectedReceipt(platform))}>
              <Check size={14} /> Got it
            </button>
          </div>
        </div>
      )}

      {stage === "gate" && payload.action === "disconnect" && existing && (
        <div className="spark-settings-confirm" role="alert">
          <p>
            Disconnect {label}{existing.handle || existing.displayName ? ` (${existing.handle || existing.displayName})` : ""} from
            this workspace? Spark will no longer be able to publish to it or read
            its analytics until you reconnect.
          </p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card" onClick={() => void disconnect()}>
              <Unlink size={14} /> Confirm disconnect
            </button>
            <button onClick={() => onCollapse(CONNECT_CANCELLED_RECEIPT)}>
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}

      {(stage === "waiting" || stage === "checking") && (
        <div className="spark-settings-confirm" role="status">
          <p>
            Complete {label} authorisation in the other tab, then return here.
            No connection is confirmed until {label} shows in this workspace.
          </p>
          {notice && <p>{notice}</p>}
          <div className="v16-inline-actions">
            <button className="v16-primary-card" disabled={stage === "checking"}
              onClick={() => void checkConnection()}>
              <Check size={14} /> {stage === "checking" ? "Checking…" : "Check connection"}
            </button>
            <button onClick={() => onCollapse(CONNECT_CANCELLED_RECEIPT)}>
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}

      {stage === "disconnecting" && (
        <p role="status">{`Disconnecting ${label}…`}</p>
      )}

      {stage === "failed" && (
        <div role="alert">
          <p>{error}</p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card"
              onClick={() => payload.action === "disconnect"
                ? void disconnect() : void openAuthorisation()}>
              <RotateCcw size={14} /> Retry
            </button>
            <button onClick={() => onCollapse(CONNECT_CANCELLED_RECEIPT)}>
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
