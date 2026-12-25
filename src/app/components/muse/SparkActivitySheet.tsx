import React, { useEffect, useRef } from "react";
import type { ActivityRow, ActivitySheetData } from "./sparkActivityData";

/** Tap-Super-Spark sheet: current work, past tasks, plan receipts and
 * recent conversations, all from real workspace data. Reuses the
 * approved settings-sheet look; animation packs keep playing in the
 * header behind it. */
function Rows({ rows, empty }: { rows: ActivityRow[]; empty: string }) {
  if (!rows.length) return <p className="sub">{empty}</p>;
  return <>{rows.map((r) => (
    <div className="set-row" key={r.id}>
      <div className="grow"><b>{r.title}</b>{r.detail && <span>{r.detail}</span>}</div>
      <span aria-label={`Status: ${r.status}`}>{r.status}</span>
    </div>
  ))}</>;
}

export function SparkActivitySheet({ data, onClose, onOpenChat }: {
  data: ActivitySheetData;
  onClose: () => void;
  onOpenChat?: (sessionId: string) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="spark-muse-settings-overlay" role="dialog" aria-modal="true" aria-label="Super Spark activity">
      <div className="spark-muse-settings-sheet">
        <div className="sheet-head">
          <h2>Super Spark activity</h2>
          <button ref={closeRef} type="button" className="icon-btn" aria-label="Close activity" onClick={onClose}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <p className="sub" role="status">{data.now.label} · {data.now.detail}{data.now.credits ? ` · ${data.now.credits}` : ""}</p>
        <h3>Work in this workspace</h3>
        <Rows rows={data.work} empty={data.workEmpty} />
        <h3>{data.planTitle ? `Task plan · ${data.planTitle}` : "Task plan"}</h3>
        <Rows rows={data.planRows} empty={data.planEmpty} />
        <h3>Recent conversations</h3>
        {data.chats.length ? data.chats.map((r) => (
          <div className="set-row" key={r.id}>
            <div className="grow"><b>{r.title}</b>{r.detail && <span>{r.detail}</span>}</div>
            {onOpenChat && r.status !== "current"
              ? <button type="button" onClick={() => onOpenChat(r.id)}>Open</button>
              : <span>{r.status}</span>}
          </div>
        )) : <p className="sub">{data.chatsEmpty}</p>}
      </div>
    </div>
  );
}
