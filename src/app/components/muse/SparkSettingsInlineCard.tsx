import React, { useEffect, useRef, useState } from "react";
import { SlidersHorizontal, Check, X, ChevronRight } from "lucide-react";
import {
  SETTING_DEFS, SETTING_SECTIONS, settingsCardLayout, settingsCardViewState,
  SETTINGS_CARD_CLOSED_RECEIPT,
  type SettingDef, type SettingsCardPayload,
} from "../../services/chat/settingsChat";

/**
 * Focused inline settings (Sparkly 2026-12-26): show exactly what was
 * asked for, alone. A named setting is one row with its options; a named
 * section is only that section (AI models: the four main models, the rest
 * behind "More models"); bare "show settings" is the section index only.
 * All rows and tabs together appear only on "show all settings" or an
 * explicit "All settings" tap. Done collapses to a one-line receipt
 * with Show to reopen the same focused card, like credits/plans.
 * Tapping an option sends the same explicit command a user would type, so
 * it auto-applies (or asks to confirm when gated).
 */
export function SparkSettingsInlineCard({ payload, onPrompt, onCollapse, onExpand }: {
  payload: SettingsCardPayload;
  onPrompt: (prompt: string) => void;
  onCollapse: (receipt: string) => void;
  onExpand: () => void;
}) {
  const layout = settingsCardLayout(payload);
  const initial = settingsCardViewState(payload);
  const [showAll, setShowAll] = useState(initial.showAll);
  const [section, setSection] = useState<string | undefined>(initial.section);
  const [focusKey, setFocusKey] = useState<string | undefined>(initial.focusKey);
  const [moreOpen, setMoreOpen] = useState(initial.moreOpen);
  // The modal reuses this one card message for the next settings command,
  // so a new payload must reset the view; otherwise "show all settings"
  // after "show settings" kept the index and looked unanswered.
  const payloadSig = [payload.section || "", payload.focusKey || "", payload.pendingLabel || ""].join("|");
  const lastSig = useRef(payloadSig);
  useEffect(() => {
    if (lastSig.current === payloadSig) return;
    lastSig.current = payloadSig;
    const next = settingsCardViewState(payload);
    setShowAll(next.showAll); setSection(next.section);
    setFocusKey(next.focusKey); setMoreOpen(next.moreOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payloadSig]);

  const title = layout.mode === "single" && !showAll ? layout.rows[0].label
    : section && !showAll ? section : "Settings";

  const renderRow = (def: SettingDef, alwaysOpen = false) => (
    <article className="v16-insight-row spark-settings-row" key={def.key}>
      <button className="spark-settings-rowhead" aria-expanded={alwaysOpen || focusKey === def.key}
        style={{ minHeight: 44 }}
        onClick={() => setFocusKey(focusKey === def.key ? undefined : def.key)}>
        <b>{def.label}</b>
        <span>{payload.values[def.key] || "Not set"}</span>
      </button>
      {(alwaysOpen || focusKey === def.key) && (
        def.options ? (
          <div className="spark-settings-options">
            {def.options.map((o) => (
              <button key={o.value} style={{ minHeight: 44 }}
                className={payload.values[def.key] === o.label ? "is-active" : ""}
                onClick={() => onPrompt(`Set ${def.aliases[0]} to ${o.label}`)}>{o.label}</button>
            ))}
          </div>
        ) : (
          <p>Say “set {def.aliases[0]} to …” and I will update it here.</p>
        )
      )}
    </article>
  );

  const channels = (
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
  );

  const notifications = (
    <div>
      <p>Finished tasks report back in chat and in Super Spark's activity.</p>
      <p>Push notifications are not available yet, so there is nothing to switch here.</p>
    </div>
  );

  // Honest billing (signed-in QC 2026-12-30): no subscription, payment
  // method, invoice or usage history exists in Spark yet, and checkout
  // is unavailable, so this card states that plainly with the real
  // balance instead of inventing a plan or deflecting in plain text.
  const balanceLine = typeof payload.creditBalance === "number"
    ? <p>{payload.creditBalance.toLocaleString()} credits available. That is your account balance, not a subscription allowance.</p>
    : <p>Ask “show my credits” for your account balance, plans and refill.</p>;
  const billing = (
    <div>
      {balanceLine}
      <p>No payment method or billing history is set up in Spark yet, so there is no bill to show.</p>
      <p>Checkout is unavailable in Spark right now: nothing can be bought here and nothing will be charged.</p>
    </div>
  );
  const subscription = (
    <div>
      {balanceLine}
      <p>No subscription is set up in Spark yet, so there is no plan, renewal or expiry to show.</p>
      <p>Checkout is unavailable in Spark right now: nothing can be bought here and nothing will be charged.</p>
    </div>
  );
  const usage = (
    <div>
      {balanceLine}
      <p>No usage history is recorded in Spark yet, so there is no usage total to show.</p>
      <p>Ask “show my credits” any time for the balance itself.</p>
    </div>
  );

  // Honest team (signed-in QC 2026-12-30): the chat payload carries
  // no member list, so this card says so plainly instead of inventing
  // members, roles or invites, or deflecting in plain text.
  const team = (
    <div>
      <p>Your team members are not shown in chat yet, so there is no member list to show here.</p>
      <p>Nothing was invited or changed by asking.</p>
    </div>
  );

  // Honest privacy/data (signed-in QC 2026-12-30): asking used to
  // print the raw settings payload as JSON in chat. No privacy
  // controls or data inventory are carried in the chat payload, so
  // each card says so plainly and invents nothing.
  const privacy = (
    <div>
      <p>Your privacy settings are not shown in chat yet, so there are no privacy controls to show here.</p>
      <p>Nothing was changed by asking.</p>
    </div>
  );
  const data = (
    <div>
      <p>Your data is not listed in chat yet, so there is no data inventory to show here.</p>
      <p>Nothing was exported, deleted or changed by asking.</p>
    </div>
  );

  // Honest security/help (signed-in QC 2026-12-30): asking fell
  // through to plain-text deflections. No security controls or help
  // guides are carried in the chat payload, so each card says so
  // plainly and invents nothing.
  const security = (
    <div>
      <p>Your security settings are not shown in chat yet, so there are no security controls to show here.</p>
      <p>Nothing was changed by asking.</p>
    </div>
  );
  const help = (
    <div>
      <p>Help guides are not shown in chat yet, so there is no guide list to show here.</p>
      <p>Ask Spark here what you are trying to do and it will help in this chat.</p>
    </div>
  );

  // Honest agreements/approvals/calendar/insights (signed-in QC
  // 2026-12-30): asking fell through to plain text, and approvals
  // claimed nothing was waiting, which chat cannot prove. None of
  // these are carried in the chat payload, so each card says so
  // plainly and invents no counts, entries or figures.
  const agreements = (
    <div>
      <p>Your agreements are not shown in chat yet, so there is no agreement list to show here.</p>
      <p>Nothing was signed or changed by asking.</p>
    </div>
  );
  const approvals = (
    <div>
      <p>Items waiting for your approval are not shown in chat yet, so I cannot confirm here whether anything is waiting.</p>
      <p>Nothing was approved or changed by asking.</p>
    </div>
  );
  const calendar = (
    <div>
      <p>Your calendar is not shown in chat yet, so there are no calendar entries to show here.</p>
      <p>Nothing was scheduled or changed by asking.</p>
    </div>
  );
  const insights = (
    <div>
      <p>Your insights are not shown in chat yet, so there are no performance figures to show here.</p>
      <p>Nothing was changed by asking.</p>
    </div>
  );

  // Honest projects/followers/revenue (signed-in QC 2026-12-30):
  // asking fell through to plain text. No project list, follower
  // count or revenue figure is carried in the chat payload, so each
  // card says so plainly and invents nothing.
  const projects = (
    <div>
      <p>Your projects are not shown in chat yet, so there is no project list to show here.</p>
      <p>Nothing was created or changed by asking.</p>
    </div>
  );
  const followers = (
    <div>
      <p>Your followers are not shown in chat yet, so there is no follower count to show here.</p>
      <p>Nothing was changed by asking.</p>
    </div>
  );
  const revenue = (
    <div>
      <p>Your revenue is not shown in chat yet, so there are no revenue figures to show here.</p>
      <p>Nothing was changed by asking.</p>
    </div>
  );

  // Honest assets/ideas/scripts (signed-in QC 2026-12-30): asking
  // fell through to plain text. No asset, idea or script list is
  // carried in the chat payload, so each card says so plainly and
  // invents nothing.
  const assets = (
    <div>
      <p>Your assets are not shown in chat yet, so there is no asset list to show here.</p>
      <p>Nothing was created or changed by asking.</p>
    </div>
  );
  const ideas = (
    <div>
      <p>Your ideas are not shown in chat yet, so there is no idea list to show here.</p>
      <p>Nothing was created or changed by asking.</p>
    </div>
  );
  const scripts = (
    <div>
      <p>Your scripts are not shown in chat yet, so there is no script list to show here.</p>
      <p>Nothing was created or changed by asking.</p>
    </div>
  );

  // Honest drafts/library/queue (signed-in QC 2026-12-30): asking
  // fell through to plain text. No draft, library or queue list is
  // carried in the chat payload, so each card says so plainly and
  // invents nothing.
  const drafts = (
    <div>
      <p>Your drafts are not shown in chat yet, so there is no draft list to show here.</p>
      <p>Nothing was created or changed by asking.</p>
    </div>
  );
  const library = (
    <div>
      <p>Your library is not shown in chat yet, so there is no library list to show here.</p>
      <p>Nothing was created or changed by asking.</p>
    </div>
  );
  const queue = (
    <div>
      <p>Your queue is not shown in chat yet, so there is no queue list to show here.</p>
      <p>Nothing was created or changed by asking.</p>
    </div>
  );

  // Honest posts/videos/publishing (signed-in QC 2026-12-30):
  // asking fell through to plain text. No post, video or
  // publishing list is carried in the chat payload, so each card
  // says so plainly and invents nothing; asking publishes nothing.
  const posts = (
    <div>
      <p>Your posts are not shown in chat yet, so there is no post list to show here.</p>
      <p>Nothing was published or changed by asking.</p>
    </div>
  );
  const videos = (
    <div>
      <p>Your videos are not shown in chat yet, so there is no video list to show here.</p>
      <p>Nothing was created or changed by asking.</p>
    </div>
  );
  const publishing = (
    <div>
      <p>Your publishing is not shown in chat yet, so there is no publishing list to show here.</p>
      <p>Nothing was published or changed by asking.</p>
    </div>
  );

  const sectionBody = (name: string) => {
    if (name === "Channels") return channels;
    if (name === "Notifications") return notifications;
    if (name === "Billing") return billing;
    if (name === "Subscription") return subscription;
    if (name === "Usage") return usage;
    if (name === "Team") return team;
    if (name === "Privacy") return privacy;
    if (name === "Data") return data;
    if (name === "Security") return security;
    if (name === "Help") return help;
    if (name === "Agreements") return agreements;
    if (name === "Approvals") return approvals;
    if (name === "Calendar") return calendar;
    if (name === "Insights") return insights;
    if (name === "Projects") return projects;
    if (name === "Followers") return followers;
    if (name === "Revenue") return revenue;
    if (name === "Assets") return assets;
    if (name === "Ideas") return ideas;
    if (name === "Scripts") return scripts;
    if (name === "Drafts") return drafts;
    if (name === "Library") return library;
    if (name === "Queue") return queue;
    if (name === "Posts") return posts;
    if (name === "Videos") return videos;
    if (name === "Publishing") return publishing;
    const l = settingsCardLayout({ section: name });
    if (l.mode !== "section") return null;
    return (
      <div>
        {l.rows.map((d) => renderRow(d))}
        {l.moreRows.length > 0 && !moreOpen && (
          <button className="spark-settings-rowhead" style={{ minHeight: 44, width: "100%" }}
            aria-expanded={false} onClick={() => setMoreOpen(true)}>
            <b>More models</b><span>{l.moreRows.length} more</span>
          </button>
        )}
        {moreOpen && l.moreRows.map((d) => renderRow(d))}
      </div>
    );
  };

  if (payload.collapsed) {
    return (
      <section className="v16-inline-insight spark-settings-card" aria-label="Spark settings">
        <header>
          <span className="v16-inline-icon"><SlidersHorizontal size={18} /></span>
          <div><b>Settings</b><small>{payload.receipt || SETTINGS_CARD_CLOSED_RECEIPT}</small></div>
        </header>
        <div className="v16-inline-actions">
          <button style={{ minHeight: 44 }} onClick={onExpand}>Show</button>
        </div>
      </section>
    );
  }

  return (
    <section className="v16-inline-insight spark-settings-card" aria-label="Spark settings">
      <header>
        <span className="v16-inline-icon"><SlidersHorizontal size={18} /></span>
        <div><b>{title}</b><small>Tap a value to change it here — no page needed</small></div>
      </header>

      {payload.pendingLabel ? (
        <div className="spark-settings-confirm" role="alert">
          <p>{payload.pendingLabel}</p>
          <div className="v16-inline-actions">
            <button className="v16-primary-card" style={{ minHeight: 44 }} onClick={() => onPrompt("Confirm")}><Check size={14} /> Confirm</button>
            <button style={{ minHeight: 44 }} onClick={() => onPrompt("Cancel")}><X size={14} /> Cancel</button>
            <button style={{ minHeight: 44 }}
              onClick={() => onCollapse(SETTINGS_CARD_CLOSED_RECEIPT)}>Done</button>
          </div>
        </div>
      ) : showAll ? (
        <div>
          <div className="spark-settings-sections" role="tablist" aria-label="Setting sections">
            {[...SETTING_SECTIONS, "Channels", "Notifications", "Billing"].map((s) => (
              <button key={s} role="tab" aria-selected={s === (section || SETTING_SECTIONS[0])}
                className={s === (section || SETTING_SECTIONS[0]) ? "is-active" : ""}
                onClick={() => { setSection(s); setFocusKey(undefined); setMoreOpen(true); }}>{s}</button>
            ))}
          </div>
          {sectionBody(section || SETTING_SECTIONS[0])}
        </div>
      ) : layout.mode === "single" ? (
        <div>{renderRow(layout.rows[0], true)}</div>
      ) : section ? (
        sectionBody(section)
      ) : (
        <div>
          {[...SETTING_SECTIONS, "Channels", "Notifications", "Billing"].map((s) => (
            <button key={s} className="spark-settings-rowhead" style={{ minHeight: 44, width: "100%" }}
              onClick={() => { setSection(s); setMoreOpen(false); }}>
              <b>{s}</b>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap", flexShrink: 0 }}>{s === "Channels" || s === "Notifications" || s === "Billing" ? "" : (() => { const n = SETTING_DEFS.filter((d) => d.section === s).length; return n + (n === 1 ? " setting" : " settings"); })()}<ChevronRight size={14} aria-hidden /></span>
            </button>
          ))}
        </div>
      )}

      {!payload.pendingLabel && (
        <div className="v16-inline-actions">
          <button className="v16-primary-card" style={{ minHeight: 44 }}
            onClick={() => onCollapse(SETTINGS_CARD_CLOSED_RECEIPT)}>Done</button>
          {!showAll && (
            <button style={{ minHeight: 44 }} onClick={() => { setShowAll(true); setMoreOpen(true); }}>All settings</button>
          )}
        </div>
      )}
    </section>
  );
}
