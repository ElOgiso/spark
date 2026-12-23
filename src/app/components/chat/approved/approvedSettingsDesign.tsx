import React from "react";
export const APPROVED_HUB_GROUPS = [
  {title:'Your work',rows:[
    {page:'production',label:'Production & review',subtitle:'Tasks, progress, approvals',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>},
    {page:'library',label:'Library & memory',subtitle:'Cast, voices, sets, story, saved media',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L6 21"/></svg>},
    {page:'screenplay',label:'Screenplay & shots',subtitle:'Draft v4 · opening scene',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>},
    {page:'research',label:'Research & sources',subtitle:'References Super Spark can cite',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg>},
  ]},
  {title:'Release',rows:[
    {page:'channels',label:'Channels & publishing',subtitle:'Connections, schedule, receipts',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="m10 8.5 6 3.5-6 3.5Z"/></svg>},
    {page:'analytics',label:'Analytics',subtitle:'How releases are doing',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/></svg>},
  ]},
  {title:'Project & people',rows:[
    {page:'workspace',label:'Project & workspace',subtitle:'CHUWBAKA · Spark AI Films',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M8 4v16M16 4v16"/></svg>},
    {page:'roles',label:'People & roles',subtitle:'Who can view, edit, approve',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5M16 5.2a3.5 3.5 0 0 1 0 5.9M18.5 15.4c1.7.7 2.7 2.2 3.1 4.6"/></svg>},
  ]},
  {title:'You',rows:[
    {page:'credits',label:'Credits & quality',subtitle:'Balance, spend approval, quality',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1c.9 6.8 4.2 10.1 11 11-6.8.9-10.1 4.2-11 11-.9-6.8-4.2-10.1-11-11C7.8 11.1 11.1 7.8 12 1Z"/></svg>},
    {page:'account',label:'Account & privacy',subtitle:'Sign-in, your data, legal',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.2-6 8-6s7 2 8 6"/></svg>},
    {page:'access',label:'Accessibility',subtitle:'Text, motion, captions, read-aloud',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="5" r="2"/><path d="M4 9.5c2.7.8 5.3 1.2 8 1.2s5.3-.4 8-1.2M12 11v4l-3 6M12 15l3 6"/></svg>},
    {page:'support',label:'Support & legal',subtitle:'Help, terms, privacy policy',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.3A2.6 2.6 0 0 1 12 7.5c1.5 0 2.6 1 2.6 2.3 0 1.8-2.4 2-2.4 3.7"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/></svg>},
    {page:'welcome',label:'First-run welcome',subtitle:'Signup goes straight into chat',icon:<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>},
  ]},
] as const;
export type ApprovedSettingsPage=typeof APPROVED_HUB_GROUPS[number]["rows"][number]["page"];
