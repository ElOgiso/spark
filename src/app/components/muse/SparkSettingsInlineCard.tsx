import React, { useState } from "react";
import { SlidersHorizontal, Check, X } from "lucide-react";
import {
  SETTING_DEFS, SETTING_SECTIONS, settingDef,
  type SettingsCardPayload,
} from "../../services/chat/settingsChat";

/**
 * The inline setting tab. Shows every section, current values, and option
 * chips; tapping an option sends the same explicit command a user would
 * type, so it auto-applies (or asks to confirm when gated). Done collapses
 * the card to a one-line receipt via onCollapse — chat stays uncramped.
 */
export function SparkSettingsInlineCard({ payload, onPrompt, onCollapse }: {
  payload: SettingsCardPayload;
  onPrompt: (prompt: string) => void;
  onCollapse: (receipt: string) => void;
}) {
  const [section, setSection] = useState(payload.section || SETTING_SECTIONS[0]);
  const [focusKey, setFocusKey] = useState<string | undefined>(payload.focusKey);
  const rows = SETTING_DEFS.filter((d) => d.section === section);
  const focus = focusKey ? settingDef(focusKey) : undefined;

  return (
    <section className="v16-inline-insight spark-settings-card" aria-label="Spark settings">
      <header>
        <span className="v16-inline-icon"><SlidersHorizontal size={18} /></span>
        <div><b>Settings</b><small>Tap a value to change it here — no page needed</small></div>
      </header>

      {payload.pendingLabel && (
        <div className="spark-settings-confirm" role="alert">
          <p>{payload.pendingLabel}</p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card" onClick={() => onPrompt("Confirm")}><Check size={14} /> Confirm</button>
            <button onClick={() => onPrompt("Cancel")}><X size={14} /> Cancel</button>
          </div>
        </div>
      )}

      <div className="spark-settings-sections" role="tablist" aria-label="Setting sections">
        {SETTING_SECTIONS.map((s) => (
          <button key={s} role="tab" aria-selected={s === section}
            className={s === section ? "is-active" : ""}
            onClick={() => { setSection(s); setFocusKey(undefined); }}>{s}</button>
        ))}
        <button role="tab" aria-selected={section === "Channels"}
          className={section === "Channels" ? "is-active" : ""}
          onClick={() => { setSection("Channels"); setFocusKey(undefined); }}>Channels</button>
      </div>

      {section === "Channels" ? (
        <div>
          {(payload.accounts || []).length === 0
            ? <p>No connected accounts verified yet.</p>
            : (payload.accounts || []).map((a, i) => (
              <article className="v16-insight-row" key={i}>
                <b>{a.platform}{a.username ? " · " + a.username : ""}</b>
                <p>{a.connected ? "Connected" : "Not connected"}</p>
              </article>))}
          <p>Connecting uses the platform's secure sign-in. Ask me to connect YouTube or X and I will open it.</p>
          {typeof payload.creditBalance === "number" && <p>{payload.creditBalance.toLocaleString()} credits available. Ask “show my credits” for plans and refill.</p>}
        </div>
      ) : (
        <div>
          {rows.map((def) => (
            <article className="v16-insight-row spark-settings-row" key={def.key}>
              <button className="spark-settings-rowhead" aria-expanded={focusKey === def.key}
                onClick={() => setFocusKey(focusKey === def.key ? undefined : def.key)}>
                <b>{def.label}</b>
                <span>{payload.values[def.key] || "Not set"}</span>
              </button>
              {focusKey === def.key && (
                def.options ? (
                  <div className="spark-settings-options">
                    {def.options.map((o) => (
                      <button key={o.value}
                        className={payload.values[def.key] === o.label ? "is-active" : ""}
                        onClick={() => onPrompt(`Set ${def.aliases[0]} to ${o.label}`)}>{o.label}</button>
                    ))}
                  </div>
                ) : (
                  <p>Say “set {def.aliases[0]} to …” and I will update it here.</p>
                )
              )}
            </article>
          ))}
          {focus && focus.section !== section && <p>Showing {focus.label} options above.</p>}
        </div>
      )}

      <div className="v16-inline-actions">
        <button className="v16-primary-card" onClick={() => onCollapse("Settings closed. Ask me to show settings or set anything, any time.")}>Done</button>
      </div>
    </section>
  );
}
