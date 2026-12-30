import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSettingsCommand, encodeSettingsCard, decodeSettingsCard, SETTING_DEFS, settingsCardLayout, settingsCardViewState,
  supersededSettingsCardIds, SETTINGS_CARD_SUPERSEDED_RECEIPT,
  collapseSettingsCardPayload, expandSettingsCardPayload, SETTINGS_CARD_CLOSED_RECEIPT, applySettingsSetVerified, expandedSettingsCardId,
} from "./settingsChat";

test("explicit set auto-applies for ordinary settings", () => {
  assert.deepEqual(parseSettingsCommand("Set automation to balanced"),
    { type: "set", key: "automationMode", value: "balanced", label: "Automation mode", display: "Balanced", needsConfirm: false, reason: undefined });
  const genre = parseSettingsCommand("change visual genre to cyberpunk") as any;
  assert.equal(genre.key, "format.visualGenre"); assert.equal(genre.value, "cyberpunk");
  const aspect = parseSettingsCommand("Switch aspect ratio to 9:16") as any;
  assert.equal(aspect.value, "portrait");
  const model = parseSettingsCommand("set video generation model to Muse") as any;
  assert.equal(model.key, "ai.routing.videoGeneration"); assert.equal(model.value, "muse");
  const brand = parseSettingsCommand("set brand name to Discover Africa") as any;
  assert.equal(brand.value, "Discover Africa");
});

test("publish/spend gates need confirmation", () => {
  const auto = parseSettingsCommand("set automation to autonomous") as any;
  assert.equal(auto.needsConfirm, true);
  const gen = parseSettingsCommand("turn production generation on") as any;
  assert.equal(gen.needsConfirm, true);
  assert.equal((parseSettingsCommand("turn production generation off") as any).needsConfirm, false);
});

test("show / change-without-value opens the inline tab", () => {
  assert.deepEqual(parseSettingsCommand("show settings"), { type: "show", section: undefined });
  assert.deepEqual(parseSettingsCommand("show settings for models"), { type: "show", section: "AI models" });
  // Connected accounts named directly (signed-in QC 2026-12-28: the same
  // phrase opened the generic index or fell through to the model).
  assert.deepEqual(parseSettingsCommand("show my channels"), { type: "show", section: "Channels" });
  assert.deepEqual(parseSettingsCommand("show my connections"), { type: "show", section: "Channels" });
  assert.deepEqual(parseSettingsCommand("list my account connections"), { type: "show", section: "Channels" });
  assert.equal(parseSettingsCommand("show my connections in Lagos"), null);
  assert.equal(parseSettingsCommand("show my connected accounts"), null);
  assert.deepEqual(parseSettingsCommand("show my account"), { type: "show", section: "Channels" });
  assert.deepEqual(parseSettingsCommand("open my accounts please"), { type: "show", section: "Channels" });
  assert.deepEqual(parseSettingsCommand("show my channel settings"), { type: "show", section: "Channels" });
  // Not hijacked: balance belongs to credits, prose stays prose.
  assert.equal(parseSettingsCommand("show my account balance"), null);
  assert.equal(parseSettingsCommand("show my channel analytics"), null);
  assert.equal((settingsCardLayout({ section: "Account" }) as any).section, "Channels");
  // Notifications named directly (signed-in QC 2026-12-28: fell through
  // to the model, which denied having a notifications panel to show).
  assert.deepEqual(parseSettingsCommand("show my notifications"), { type: "show", section: "Notifications" });
  assert.deepEqual(parseSettingsCommand("show my notification settings"), { type: "show", section: "Notifications" });
  assert.equal(parseSettingsCommand("show my credits"), null);
  // Research named directly (signed-in QC 2026-12-28: "show my research"
  // fell through to the model with no card). One focused Research model
  // row, show and change; exact phrase only.
  assert.deepEqual(parseSettingsCommand("show my research"),
    { type: "show", section: "AI models", focusKey: "ai.routing.research" });
  assert.deepEqual(parseSettingsCommand("show my research model please"),
    { type: "show", section: "AI models", focusKey: "ai.routing.research" });
  assert.deepEqual(parseSettingsCommand("open the research settings"),
    { type: "show", section: "AI models", focusKey: "ai.routing.research" });
  const researchRow = settingsCardLayout({ section: "AI models", focusKey: "ai.routing.research" }) as any;
  assert.equal(researchRow.mode, "single"); assert.equal(researchRow.rows.length, 1);
  assert.equal(researchRow.rows[0].label, "Research model");
  // Not hijacked: internet research and prose stay themselves.
  assert.deepEqual(parseSettingsCommand("research trending formats"),
    { type: "research", query: "trending formats" });
  assert.equal(parseSettingsCommand("show my research on comedy"), null);
  assert.equal(parseSettingsCommand("show my research results"), null);
  // Models / voice named directly (signed-in QC 2026-12-29: "show my
  // models" returned truncated plain text, "show my voice" a text
  // summary, neither the focused card that already exists).
  assert.deepEqual(parseSettingsCommand("show my models"), { type: "show", section: "AI models" });
  assert.deepEqual(parseSettingsCommand("show my ai models please"), { type: "show", section: "AI models" });
  assert.deepEqual(parseSettingsCommand("open my providers"), { type: "show", section: "AI models" });
  const modelsLayout = settingsCardLayout({ section: "AI models" }) as any;
  assert.equal(modelsLayout.mode, "section"); assert.equal(modelsLayout.rows.length, 4);
  assert.deepEqual(parseSettingsCommand("show my voice"), { type: "show", section: "Character & voice" });
  assert.deepEqual(parseSettingsCommand("show my voice model"),
    { type: "show", section: "AI models", focusKey: "ai.routing.voice" });
  const voiceLayout = settingsCardLayout({ section: "Character & voice" }) as any;
  assert.equal(voiceLayout.mode, "section");
  assert.ok(voiceLayout.rows.some((r: any) => r.label === "Narrator voice"));
  // Not hijacked: prose naming a script or a market model stays prose.
  assert.equal(parseSettingsCommand("show my voiceover script"), null);
  assert.equal(parseSettingsCommand("show my model of the market"), null);
  // Remaining sections named directly (signed-in QC 2026-12-29: brand /
  // character / automation / format / theme / profile all returned
  // plain-text summaries, theme answering about genre, not the theme).
  assert.deepEqual(parseSettingsCommand("show my brand"), { type: "show", section: "Brand" });
  assert.deepEqual(parseSettingsCommand("show my brands please"), { type: "show", section: "Brand" });
  assert.deepEqual(parseSettingsCommand("show my profile"), { type: "show", section: "Brand" });
  // Workspace named directly (signed-in QC 2026-12-30: plain text, no
  // card) opens the same focused Brand card as brand/profile.
  assert.deepEqual(parseSettingsCommand("show my workspace"), { type: "show", section: "Brand" });
  assert.deepEqual(parseSettingsCommand("open my workspace please"), { type: "show", section: "Brand" });
  assert.equal(parseSettingsCommand("show my workspace ideas"), null);
  assert.deepEqual(parseSettingsCommand("show my character"), { type: "show", section: "Character & voice" });
  assert.deepEqual(parseSettingsCommand("open my automation"), { type: "show", section: "Automation" });
  assert.deepEqual(parseSettingsCommand("show my format"), { type: "show", section: "Format" });
  assert.deepEqual(parseSettingsCommand("show my theme"), { type: "show", section: "Appearance" });
  assert.deepEqual(parseSettingsCommand("show my appearance"), { type: "show", section: "Appearance" });
  assert.deepEqual(parseSettingsCommand("show my credit controls"), { type: "show", section: "Credit controls" });
  for (const section of ["Brand", "Character & voice", "Automation", "Format", "Appearance", "Credit controls"]) {
    const layout = settingsCardLayout({ section }) as any;
    assert.equal(layout.mode, "section"); assert.ok(layout.rows.length > 0);
  }
  // Billing named directly (signed-in QC 2026-12-30: billing,
  // subscription and usage all fell through to plain-text deflections
  // with no card). One focused honest Billing section; Credit controls
  // is not billing.
  assert.deepEqual(parseSettingsCommand("show my billing"), { type: "show", section: "Billing" });
  // Team named directly (signed-in QC 2026-12-30: plain-text stall,
  // no card). Exact phrase only; prose stays prose, and the layout is
  // its own focused section, never the generic index or an empty card.
  assert.deepEqual(parseSettingsCommand("show my team"), { type: "show", section: "Team" });
  assert.deepEqual(parseSettingsCommand("open our team please"), { type: "show", section: "Team" });
  assert.equal(parseSettingsCommand("show my team building ideas"), null);
  assert.deepEqual(settingsCardLayout({ section: "Team" }),
    { mode: "section", section: "Team", rows: [], moreRows: [] });
  // Privacy/data named directly (signed-in QC 2026-12-30: both fell
  // through to the model, which printed the raw settings payload as
  // JSON in chat, no card/receipt/Show). Each exact phrase opens its
  // own titled honest card; longer phrases stay prose.
  assert.deepEqual(parseSettingsCommand("show my privacy"), { type: "show", section: "Privacy" });
  assert.deepEqual(parseSettingsCommand("open my data please"), { type: "show", section: "Data" });
  assert.equal(parseSettingsCommand("show my privacy policy draft"), null);
  assert.equal(parseSettingsCommand("show my data analysis"), null);
  assert.deepEqual(settingsCardLayout({ section: "Privacy" }),
    { mode: "section", section: "Privacy", rows: [], moreRows: [] });
  assert.deepEqual(settingsCardLayout({ section: "Data" }),
    { mode: "section", section: "Data", rows: [], moreRows: [] });
  // Security/help named directly (signed-in QC 2026-12-30: both fell
  // through to plain-text deflections, no card/receipt/Show). Each
  // exact phrase opens its own titled honest card; longer phrases
  // stay prose.
  assert.deepEqual(parseSettingsCommand("show my security"), { type: "show", section: "Security" });
  assert.deepEqual(parseSettingsCommand("open my help please"), { type: "show", section: "Help" });
  assert.equal(parseSettingsCommand("show my security plan"), null);
  assert.equal(parseSettingsCommand("show my help desk ideas"), null);
  assert.deepEqual(settingsCardLayout({ section: "Security" }),
    { mode: "section", section: "Security", rows: [], moreRows: [] });
  assert.deepEqual(settingsCardLayout({ section: "Help" }),
    { mode: "section", section: "Help", rows: [], moreRows: [] });
  // Agreements/approvals/calendar/insights named directly (signed-in
  // QC 2026-12-30: all four fell through to plain text, no
  // card/receipt/Show, and approvals claimed nothing was waiting).
  // Each exact phrase opens its own titled honest card; longer
  // phrases stay prose.
  assert.deepEqual(parseSettingsCommand("show my agreements"), { type: "show", section: "Agreements" });
  assert.deepEqual(parseSettingsCommand("show my approvals"), { type: "show", section: "Approvals" });
  assert.deepEqual(parseSettingsCommand("open my calendar please"), { type: "show", section: "Calendar" });
  assert.deepEqual(parseSettingsCommand("show my insights"), { type: "show", section: "Insights" });
  assert.equal(parseSettingsCommand("show my agreements draft"), null);
  assert.equal(parseSettingsCommand("show my approvals workflow ideas"), null);
  assert.equal(parseSettingsCommand("show my calendar ideas"), null);
  assert.equal(parseSettingsCommand("show my insights report"), null);
  for (const section of ["Agreements", "Approvals", "Calendar", "Insights"]) {
    assert.deepEqual(settingsCardLayout({ section }),
      { mode: "section", section, rows: [], moreRows: [] });
    assert.equal(settingsCardViewState({ section }).section, section);
  }
  // Projects/followers/revenue named directly (signed-in QC
  // 2026-12-30: all three fell through to plain text, no
  // card/receipt/Show). Each exact phrase opens its own titled
  // honest card; longer phrases stay prose.
  assert.deepEqual(parseSettingsCommand("show my projects"), { type: "show", section: "Projects" });
  assert.deepEqual(parseSettingsCommand("show my followers"), { type: "show", section: "Followers" });
  assert.deepEqual(parseSettingsCommand("open my revenue please"), { type: "show", section: "Revenue" });
  assert.equal(parseSettingsCommand("show my projects plan"), null);
  assert.equal(parseSettingsCommand("show my followers growth ideas"), null);
  assert.equal(parseSettingsCommand("show my revenue forecast"), null);
  for (const section of ["Projects", "Followers", "Revenue"]) {
    assert.deepEqual(settingsCardLayout({ section }),
      { mode: "section", section, rows: [], moreRows: [] });
    assert.equal(settingsCardViewState({ section }).section, section);
  }
  // Assets/ideas/scripts named directly (signed-in QC 2026-12-30:
  // all three fell through to plain text, no card/receipt/Show).
  // Each exact phrase opens its own titled honest card; longer
  // phrases stay prose.
  assert.deepEqual(parseSettingsCommand("show my assets"), { type: "show", section: "Assets" });
  assert.deepEqual(parseSettingsCommand("show my ideas"), { type: "show", section: "Ideas" });
  assert.deepEqual(parseSettingsCommand("open my scripts please"), { type: "show", section: "Scripts" });
  assert.equal(parseSettingsCommand("show my assets folder"), null);
  assert.equal(parseSettingsCommand("show my ideas for shorts"), null);
  assert.equal(parseSettingsCommand("show my scripts draft"), null);
  for (const section of ["Assets", "Ideas", "Scripts"]) {
    assert.deepEqual(settingsCardLayout({ section }),
      { mode: "section", section, rows: [], moreRows: [] });
    assert.equal(settingsCardViewState({ section }).section, section);
  }
  // Drafts/library/queue named directly (signed-in QC 2026-12-30:
  // all three fell through to plain text, no card/receipt/Show).
  // Each exact phrase opens its own titled honest card; longer
  // phrases stay prose.
  assert.deepEqual(parseSettingsCommand("show my drafts"), { type: "show", section: "Drafts" });
  assert.deepEqual(parseSettingsCommand("show my library"), { type: "show", section: "Library" });
  assert.deepEqual(parseSettingsCommand("open my queue please"), { type: "show", section: "Queue" });
  assert.equal(parseSettingsCommand("show my drafts folder"), null);
  assert.equal(parseSettingsCommand("show my library books"), null);
  assert.equal(parseSettingsCommand("show my queue position"), null);
  for (const section of ["Drafts", "Library", "Queue"]) {
    assert.deepEqual(settingsCardLayout({ section }),
      { mode: "section", section, rows: [], moreRows: [] });
    assert.equal(settingsCardViewState({ section }).section, section);
  }
  // Posts/videos/publishing named directly (signed-in QC
  // 2026-12-30: all three fell through to plain text, no
  // card/receipt/Show). Each exact phrase opens its own titled
  // honest card; longer phrases stay prose.
  assert.deepEqual(parseSettingsCommand("show my posts"), { type: "show", section: "Posts" });
  assert.deepEqual(parseSettingsCommand("show my videos"), { type: "show", section: "Videos" });
  assert.deepEqual(parseSettingsCommand("open my publishing please"), { type: "show", section: "Publishing" });
  assert.equal(parseSettingsCommand("show my posts ideas"), null);
  assert.equal(parseSettingsCommand("show my videos folder"), null);
  assert.equal(parseSettingsCommand("show my publishing schedule ideas"), null);
  for (const section of ["Posts", "Videos", "Publishing"]) {
    assert.deepEqual(settingsCardLayout({ section }),
      { mode: "section", section, rows: [], moreRows: [] });
    assert.equal(settingsCardViewState({ section }).section, section);
  }
  assert.deepEqual(parseSettingsCommand("show my subscription please"), { type: "show", section: "Subscription" });
  assert.deepEqual(parseSettingsCommand("open my usage"), { type: "show", section: "Usage" });
  for (const section of ["Billing", "Subscription", "Usage"]) {
    assert.equal((settingsCardLayout({ section }) as any).section, section);
    assert.equal(settingsCardViewState({ section }).section, section);
  }
  // Not hijacked: prose, the credits card and the production-plan
  // phrase stay themselves.
  assert.equal(parseSettingsCommand("show my brand story"), null);
  assert.equal(parseSettingsCommand("show my format for shorts"), null);
  assert.equal(parseSettingsCommand("show my credits"), null);
  assert.equal(parseSettingsCommand("show my subscription ideas"), null);
  assert.equal(parseSettingsCommand("show my usage history report"), null);
  // One single setting named directly (signed-in QC 2026-12-29: brand
  // name / niche / aspect ratio / thumbnail variants all returned plain
  // text with no card). Exact alias only, one focused row alone.
  assert.deepEqual(parseSettingsCommand("show my brand name"),
    { type: "show", section: "Brand", focusKey: "brand.name" });
  assert.deepEqual(parseSettingsCommand("show my niche please"),
    { type: "show", section: "Brand", focusKey: "brand.niche" });
  assert.deepEqual(parseSettingsCommand("show my aspect ratio"),
    { type: "show", section: "Format", focusKey: "format.aspectMode" });
  assert.deepEqual(parseSettingsCommand("show my thumbnail variants"),
    { type: "show", section: "Credit controls", focusKey: "credit.thumbnailCount" });
  assert.deepEqual(parseSettingsCommand("open my narrator voice"),
    { type: "show", section: "Character & voice", focusKey: "character.voiceName" });
  const singleLayout = settingsCardLayout({ section: "Brand", focusKey: "brand.name" }) as any;
  assert.equal(singleLayout.mode, "single"); assert.equal(singleLayout.rows.length, 1);
  assert.equal(singleLayout.rows[0].label, "Brand name");
  // Section names still win over a same-word setting alias, and prose
  // naming a setting plus more stays prose.
  assert.deepEqual(parseSettingsCommand("show my automation"), { type: "show", section: "Automation" });
  assert.equal(parseSettingsCommand("show my brand name ideas"), null);
  assert.equal(parseSettingsCommand("show my niche audience"), null);
  assert.equal((settingsCardLayout({ section: "Notifications" }) as any).section, "Notifications");
  assert.equal(settingsCardViewState({ section: "Notifications" }).section, "Notifications");
  assert.equal(settingsCardViewState({ section: "Channels" }).section, "Channels");
  const change = parseSettingsCommand("change automation") as any;
  assert.equal(change.type, "show"); assert.equal(change.focusKey, "automationMode");
  const bad = parseSettingsCommand("set automation to turbo") as any;
  assert.equal(bad.type, "show"); assert.equal(bad.focusKey, "automationMode");
});

test("research, connect, secrets, destructive, remember", () => {
  assert.deepEqual(parseSettingsCommand("research trending Nigerian comedy formats"),
    { type: "research", query: "trending Nigerian comedy formats" });
  assert.deepEqual(parseSettingsCommand("search the internet for Veo pricing"),
    { type: "research", query: "Veo pricing" });
  assert.equal((parseSettingsCommand("connect my YouTube") as any).page, "channels");
  assert.equal((parseSettingsCommand("set my api key to abc") as any).type, "open");
  assert.equal((parseSettingsCommand("wipe learning") as any).type, "destructive");
  assert.deepEqual(parseSettingsCommand("remember that shorts post at 7pm"),
    { type: "remember", text: "shorts post at 7pm" });
});

test("polite dressing parses like the bare command, never into the value", () => {
  assert.deepEqual(parseSettingsCommand("show my settings please"), { type: "show", section: undefined });
  assert.deepEqual(parseSettingsCommand("show settings for models please"), { type: "show", section: "AI models" });
  assert.equal((parseSettingsCommand("turn production generation off please") as any).value, "off");
  assert.equal((parseSettingsCommand("set theme to light please") as any).value, "light");
  assert.equal((parseSettingsCommand("can you set automation to balanced?") as any).value, "balanced");
  assert.equal((parseSettingsCommand("change automation please") as any).focusKey, "automationMode");
  assert.equal((parseSettingsCommand("set brand name to Discover Africa please") as any).value, "Discover Africa");
  assert.deepEqual(parseSettingsCommand("please remember that shorts post at 7pm"),
    { type: "remember", text: "shorts post at 7pm" });
  assert.deepEqual(parseSettingsCommand("remember that shorts post at 7pm please"),
    { type: "remember", text: "shorts post at 7pm" });
  assert.equal((parseSettingsCommand("wipe learning please") as any).type, "destructive");
  assert.equal((parseSettingsCommand("delete my account please") as any).type, "open");
  assert.deepEqual(parseSettingsCommand("research trending formats please"),
    { type: "research", query: "trending formats" });
});

test("real phone phrases 2026-12-26: provider settings, typo change, provider query, verb-first toggles", () => {
  assert.deepEqual(parseSettingsCommand("Open the provider settings"),
    { type: "show", section: "AI models" });
  assert.deepEqual(parseSettingsCommand("open provider settings"),
    { type: "show", section: "AI models" });
  const change = parseSettingsCommand("I want to chnage the provider to Gpt for chat") as any;
  assert.equal(change.type, "set"); assert.equal(change.key, "ai.routing.superSpark");
  assert.equal(change.value, "openai"); assert.equal(change.display, "OpenAI");
  assert.deepEqual(parseSettingsCommand("Which provider is now doing the chats?"),
    { type: "query", key: "ai.routing.superSpark", label: "Chat model" });
  assert.equal((parseSettingsCommand("what provider am i using for video") as any).key,
    "ai.routing.videoGeneration");
  assert.equal((parseSettingsCommand("is production generation on?") as any).type, "query");
  const on = parseSettingsCommand("Turn on production generation") as any;
  assert.equal(on.key, "productionGeneration"); assert.equal(on.value, "on");
  assert.equal(on.needsConfirm, true);
  assert.equal((parseSettingsCommand("turn off production generation") as any).value, "off");
  assert.equal((parseSettingsCommand("I want to turn on production generation") as any).value, "on");
  assert.equal((parseSettingsCommand("enable production generation") as any).value, "on");
  assert.equal((parseSettingsCommand("disable production generation") as any).value, "off");
  assert.equal((parseSettingsCommand("production generation on") as any).value, "on");
  assert.equal((parseSettingsCommand("use Gemini for images") as any).key,
    "ai.routing.storyboardImages");
  assert.equal((parseSettingsCommand("change the provider") as any).focusKey,
    "ai.routing.superSpark");
});

test("ordinary chat and production requests fall through", () => {
  assert.equal(parseSettingsCommand("make a film about a village chief"), null);
  assert.equal(parseSettingsCommand("what is trending?"), null);
  assert.equal(parseSettingsCommand("hello"), null);
});

test("card payload round-trips and registry covers every section", () => {
  const text = encodeSettingsCard({ section: "Format", values: { "format.aspectMode": "Portrait 9:16" } });
  assert.equal(decodeSettingsCard(text)?.values["format.aspectMode"], "Portrait 9:16");
  assert.equal(decodeSettingsCard("ordinary reply"), null);
  const sections = new Set(SETTING_DEFS.map((d) => d.section));
  for (const s of ["Brand", "Character & voice", "Automation", "Format", "Credit controls", "AI models", "Appearance"]) {
    assert.ok(sections.has(s), s);
  }
  assert.ok(SETTING_DEFS.length >= 35);
});

test("media generation requests are detected for the production-off gate", async () => {
  const { mediaGenerationRequestKind } = await import("./settingsChat");
  assert.equal(mediaGenerationRequestKind("Generate an image of a Lagos market"), "image");
  assert.equal(mediaGenerationRequestKind("make a video about my brand"), "video");
  assert.equal(mediaGenerationRequestKind("create a voiceover for the intro"), "voice");
  assert.equal(mediaGenerationRequestKind("how do I generate an image?"), null);
  assert.equal(mediaGenerationRequestKind("show my credits"), null);
  assert.equal(mediaGenerationRequestKind("make a film about a village chief"), "video");
  assert.equal(mediaGenerationRequestKind("hello"), null);
});

test("focused inline: one request shows only what was asked for", () => {
  const single = settingsCardLayout({ section: "AI models", focusKey: "ai.routing.superSpark" }) as any;
  assert.equal(single.mode, "single"); assert.equal(single.rows.length, 1);
  assert.equal(single.rows[0].label, "Chat model");
  const models = settingsCardLayout({ section: "AI models" }) as any;
  assert.equal(models.mode, "section");
  assert.deepEqual(models.rows.map((d: any) => d.label),
    ["Chat model", "Storyboard image model", "Video generation model", "Voice model"]);
  assert.equal(models.rows.length + models.moreRows.length, 14);
  assert.equal((settingsCardLayout({}) as any).mode, "index");
  // Unknown/empty section falls back to the index, never an empty
  // focused card. Team is now its own honest section (2026-12-30),
  // so the guard is checked with a genuinely unknown name.
  assert.equal((settingsCardLayout({ section: "Nowhere" }) as any).mode, "index");
  assert.equal(settingsCardViewState({ section: "Nowhere" }).section, undefined);
  assert.equal(settingsCardViewState({ section: "Team" }).section, "Team");
  assert.equal((settingsCardLayout({ section: "All" }) as any).mode, "all");
  assert.deepEqual(parseSettingsCommand("show all settings"), { type: "show", section: "All" });
  assert.deepEqual(parseSettingsCommand("open the provider settings"), { type: "show", section: "AI models" });
});

test("reused card re-syncs view state to the new payload", () => {
  // Bare "show settings" then "show all settings" reuses one card message;
  // the view state must switch from index to all, not stay on the index.
  assert.deepEqual(settingsCardViewState({}),
    { showAll: false, section: undefined, focusKey: undefined, moreOpen: false });
  assert.deepEqual(settingsCardViewState({ section: "All" }),
    { showAll: true, section: undefined, focusKey: undefined, moreOpen: true });
  assert.equal(settingsCardViewState({ section: "AI models" }).section, "AI models");
  assert.equal(settingsCardViewState({ section: "AI models", focusKey: "ai.routing.superSpark" }).focusKey,
    "ai.routing.superSpark");
});

test("superseded settings cards collapse, new card appends at the bottom", () => {
  const card = (section?: string) => encodeSettingsCard({ section, values: {} } as any);
  const messages = [
    { id: "u1", sender: "user", text: "show settings" },
    { id: "c1", sender: "spark", text: card() },
    { id: "c2", sender: "spark", text: card("AI models") },
    { id: "r1", sender: "spark", text: SETTINGS_CARD_SUPERSEDED_RECEIPT },
    { id: "c3", sender: "spark", text: "Spark settings\nnot json" },
    { sender: "spark", text: card("All") },
  ];
  // Every live settings card with an id is superseded; receipts, broken
  // payloads, user bubbles and id-less messages are left alone.
  assert.deepEqual(supersededSettingsCardIds(messages), ["c1", "c2"]);
  assert.deepEqual(supersededSettingsCardIds([]), []);
});

test("Done receipt keeps the card encoded so Show reopens it", () => {
  const payload = { section: "AI models", focusKey: "ai.routing.superSpark",
    values: { "ai.routing.superSpark": "Auto" }, pendingLabel: "Confirm?" } as any;
  const collapsed = collapseSettingsCardPayload(payload, SETTINGS_CARD_CLOSED_RECEIPT);
  assert.equal(collapsed.collapsed, true);
  assert.equal(collapsed.receipt, SETTINGS_CARD_CLOSED_RECEIPT);
  assert.equal(collapsed.pendingLabel, undefined);
  // Round-trips through the message text, focused section intact.
  const decoded = decodeSettingsCard(encodeSettingsCard(collapsed));
  assert.equal(decoded?.collapsed, true);
  assert.equal(decoded?.section, "AI models");
  const expanded = expandSettingsCardPayload(decoded as any);
  assert.equal(expanded.collapsed, undefined);
  assert.equal(expanded.receipt, undefined);
  assert.equal(expanded.focusKey, "ai.routing.superSpark");
  assert.equal(expanded.values["ai.routing.superSpark"], "Auto");
  // A collapsed receipt is still superseded by the next settings command,
  // so Show can never reopen a second expanded card beside the new one.
  assert.deepEqual(supersededSettingsCardIds([
    { id: "c1", sender: "spark", text: encodeSettingsCard(collapsed) },
  ]), ["c1"]);
});

test("set receipt follows the verified save, never a blind true", async () => {
  const calls: any[] = [];
  const setters = (result: boolean): any => ({
    updateBrand: async (d: any) => { calls.push(["brand", d]); return result; },
    updateCharacter: async (d: any) => { calls.push(["character", d]); return result; },
    updateAutomationMode: async (v: string) => { calls.push(["automation", v]); return result; },
    updateProductionMode: async (v: string) => { calls.push(["productionMode", v]); return result; },
    toggleProductionGeneration: (on: boolean) => { calls.push(["gate", on]); return result; },
    updateFormatSettings: async (d: any) => { calls.push(["format", d]); return result; },
    updateCreditSettings: async (d: any) => { calls.push(["credit", d]); return result; },
    updateAISettings: async (d: any) => { calls.push(["ai", d]); return result; },
    applyTheme: (v: string) => { calls.push(["theme", v]); return result; },
  });
  const current = { brandAudience: { primary: "Old" }, characterVoice: { name: "A" }, aiSettings: { routing: { chat: "auto" } } };
  const set = (key: string, value: string): any =>
    ({ type: "set", key, value, label: key, display: value, needsConfirm: false });
  // Every group reports failure when its setter's verified result is false,
  // so chat says "could not be saved" instead of a false Done.
  for (const [key, value] of [
    ["brand.name", "New"], ["brand.audience", "Founders"], ["character.voiceTone", "Warm"],
    ["automationMode", "balanced"], ["productionMode", "Hybrid"], ["productionGeneration", "off"],
    ["format.aspectRatio", "portrait"], ["credit.dailyLimit", "10"],
    ["ai.routing.chat", "gpt"], ["theme", "slate"], ["unknown.key", "x"],
  ] as const) {
    assert.equal(await applySettingsSetVerified(set(key, value), setters(false), current), false, key);
    if (key !== "unknown.key")
      assert.equal(await applySettingsSetVerified(set(key, value), setters(true), current), true, key);
  }
  // Merges keep the untouched fields, exactly as the inline card shows them.
  await applySettingsSetVerified(set("brand.audience", "Founders"), setters(true), current);
  assert.deepEqual(calls.at(-1), ["brand", { audience: { primary: "Founders" } }]);
  await applySettingsSetVerified(set("character.voiceTone", "Warm"), setters(true), current);
  assert.deepEqual(calls.at(-1), ["character", { voice: { name: "A", tone: "Warm" } }]);
  await applySettingsSetVerified(set("ai.routing.videoGeneration", "muse"), setters(true), current);
  assert.deepEqual(calls.at(-1), ["ai", { routing: { chat: "auto", videoGeneration: "muse" } }]);
  // A missing optional setter is a failure, not a success.
  const bare = setters(true); delete bare.updateAISettings; delete bare.toggleProductionGeneration;
  assert.equal(await applySettingsSetVerified(set("ai.routing.chat", "gpt"), bare, current), false);
  assert.equal(await applySettingsSetVerified(set("productionGeneration", "on"), bare, current), false);
});

test("settings reply closes only the expanded card, reply appends at bottom", () => {
  const card = (id: string, collapsed?: boolean): any =>
    ({ id, sender: "spark", text: encodeSettingsCard({ values: {}, collapsed, receipt: collapsed ? "Done" : undefined } as any) });
  assert.equal(expandedSettingsCardId([card("a"), card("b", true)]), "a");
  assert.equal(expandedSettingsCardId([card("a", true), card("b")]), "b");
  assert.equal(expandedSettingsCardId([card("a", true)]), undefined);
  assert.equal(expandedSettingsCardId([{ id: "u", sender: "user", text: "set automation to manual" }]), undefined);
});
