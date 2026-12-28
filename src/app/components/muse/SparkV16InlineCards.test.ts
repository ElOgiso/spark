import {test} from "node:test";
import assert from "node:assert/strict";
import {makeV16CardText,v16ReadOnlyIntent,v16SnapshotKind,checkoutSelection,parseScheduledCreate,v16CardReceipt,V16_PLANS,V16_REFILL_PACKS} from "./SparkV16InlineCards";
test("approved cards read snapshots, never imply model generation or payment",()=>{
 assert.equal(v16ReadOnlyIntent("Show my actual analytics"),"analytics");
 assert.equal(v16ReadOnlyIntent("What is trending for my project?"),"trend");
 assert.equal(v16ReadOnlyIntent("Show my credits"),"credits");
 assert.equal(v16ReadOnlyIntent("Credit refill"),"refill");
 assert.equal(v16ReadOnlyIntent("Buy 500 credits now"),"refill");
 assert.equal(v16ReadOnlyIntent("Make me a film about trends"),undefined);
 assert.equal(v16ReadOnlyIntent("Don't show my analytics"),undefined);
 assert.equal(v16SnapshotKind(makeV16CardText("analytics",{ready:false})),"analytics");
 assert.doesNotMatch(makeV16CardText("credits",{ready:false,balance:12345}),/12345|12,345/);
 assert.match(makeV16CardText("credits",{ready:true,balance:50}),/50 credits available/);
 assert.match(makeV16CardText("credits",{ready:true,balance:null}),/Balance unavailable/);
 // Approved connected-account limits: Free none ongoing, Pro 2, Premium 4, Super 10, Ultra 20.
 assert.deepEqual(V16_PLANS.map(p=>p[0]),["Free","Pro","Premium","Super","Ultra"]);
 assert.deepEqual(V16_PLANS.map(p=>p[1]),[0,2,4,10,20]);
});
test("plans and refill show demo-labelled estimates with checkout clearly unavailable",()=>{
 const plans=makeV16CardText("plans",{ready:true});
 assert.match(plans,/Free · No ongoing connected accounts · \$0 · Setup creation \+ one 15-30s clip/);
 assert.match(plans,/Pro · 2 connected accounts · \$19\/month demo estimate · 300 credits\/month demo estimate/);
 assert.match(plans,/Premium · 4 connected accounts · \$49\/month demo estimate · 1,200 credits\/month demo estimate/);
 assert.match(plans,/Super · 10 connected accounts · \$99\/month demo estimate · 3,000 credits\/month demo estimate/);
 assert.match(plans,/Ultra · 20 connected accounts · \$199\/month demo estimate · 7,500 credits\/month demo estimate/);
 assert.match(plans,/Demo estimates, not final pricing/);
 assert.match(plans,/Checkout is unavailable/);
 assert.match(plans,/nothing will be charged, and no billing receipt will be issued/);
 assert.doesNotMatch(plans,/payment successful|receipt:/i);
 const refill=makeV16CardText("refill",{ready:true});
 assert.deepEqual(V16_REFILL_PACKS.map(p=>p[0]),[100,500,1500,5000]);
 assert.match(refill,/\+100 credits · \$8\.50 demo estimate/);
 assert.match(refill,/\+500 credits · \$39 demo estimate/);
 assert.match(refill,/\+1,500 credits · \$105 demo estimate/);
 assert.match(refill,/\+5,000 credits · \$325 demo estimate/);
 assert.match(refill,/Demo estimates, not final pricing/);
 assert.match(refill,/Checkout is unavailable/);
 assert.match(refill,/no billing receipt will be issued/);
});
test("credits low and expiry copy stays honest, with no fake billing state",()=>{
 const low=makeV16CardText("credits",{ready:true,balance:30});
 assert.match(low,/30 credits available/);
 assert.match(low,/Running low: about 2 more 15-30s clips at the demo estimate/);
 assert.match(low,/credit expiry are not connected, so Spark cannot confirm an expiry date/);
 assert.match(low,/Checkout is unavailable/);
 const out=makeV16CardText("credits",{ready:true,balance:0});
 assert.match(out,/Credits are out for another clip/);
 const plenty=makeV16CardText("credits",{ready:true,balance:5000});
 assert.doesNotMatch(plenty,/Running low|Credits are out/);
 assert.doesNotMatch(plenty,/plan period ends|expires on|renews/i);
});
test("free first clip is the 15-30s blocker, inline and never a wall",()=>{
 const none=makeV16CardText("first_clip",{ready:true});
 assert.match(none,/No playable first clip verified yet/);
 assert.match(none,/setup creation plus one 15-30s movie clip/);
 assert.match(none,/no card, no charge/);
 assert.match(none,/brings the plans up right here in chat, never a wall/);
 assert.match(none,/not connected to billing yet, so Spark cannot confirm whether it has been used/);
 const saved=makeV16CardText("first_clip",{ready:true,firstClip:"Opening cut"});
 assert.match(saved,/Saved cut: Opening cut/);
 assert.match(saved,/yours to keep/);
 assert.doesNotMatch(saved,/gallery/i);
});

test("checkout asks open the honest card, never a fake purchase",()=>{
 assert.equal(v16ReadOnlyIntent("Buy credits"),"refill");
 assert.equal(v16ReadOnlyIntent("Top up 1,500 credits please"),"refill");
 assert.equal(v16ReadOnlyIntent("Upgrade me to the Pro plan"),"plans");
 assert.equal(v16ReadOnlyIntent("I want to downgrade to Free"),"plans");
 assert.equal(v16ReadOnlyIntent("Cancel my subscription"),"plans");
 assert.equal(v16ReadOnlyIntent("How much is Premium?"),"plans");
 assert.equal(v16ReadOnlyIntent("Don't buy credits"),undefined);
 assert.equal(v16ReadOnlyIntent("Make a film about buying credits"),undefined);
 assert.equal(v16ReadOnlyIntent("Upgrade my video quality"),undefined);
 assert.equal(checkoutSelection("Buy 500 credits"),"+500 credits");
 assert.equal(checkoutSelection("Upgrade me to the Pro plan"),"Pro plan");
 assert.equal(checkoutSelection("Cancel my subscription"),"cancel your subscription");
 const card=makeV16CardText("plans",{ready:true,balance:50,selection:"Pro plan"});
 assert.match(card,/You asked for Pro plan · Balance 50 credits/);
 assert.match(card,/Checkout is unavailable/);
 assert.doesNotMatch(card,/payment successful|you are now|subscribed/i);
 const refill=makeV16CardText("refill",{ready:true,balance:50,selection:"+500 credits"});
 assert.match(refill,/You asked for \+500 credits · Balance 50 credits/);
});

test("scheduled-task asks open the honest card, never a fake schedule",()=>{
 assert.equal(v16ReadOnlyIntent("Schedule a task to check trends every morning at 9"),"scheduled_create");
 assert.equal(v16ReadOnlyIntent("Remind me to review analytics tomorrow"),"scheduled_create");
 assert.equal(v16ReadOnlyIntent("Show my scheduled tasks"),"scheduled_list");
 assert.equal(v16ReadOnlyIntent("Pause my scheduled tasks"),"scheduled_pause");
 assert.equal(v16ReadOnlyIntent("Cancel my reminders"),"scheduled_pause");
 assert.equal(v16ReadOnlyIntent("Don't schedule a task"),undefined);
 assert.equal(v16ReadOnlyIntent("Schedule a film premiere scene"),undefined);
 assert.equal(v16SnapshotKind(makeV16CardText("scheduled_create",{ready:true})),"scheduled_create");
 assert.equal(v16SnapshotKind(makeV16CardText("scheduled_list",{ready:true})),"scheduled_list");
 assert.equal(v16SnapshotKind(makeV16CardText("scheduled_pause",{ready:true})),"scheduled_pause");
 const card=makeV16CardText("scheduled_create",{ready:true});
 assert.match(card,/Nothing scheduled yet/);
 assert.match(card,/checks every minute and runs each active task at its saved time/);
 assert.doesNotMatch(card,/not connected yet|will not run/);
 assert.doesNotMatch(card,/will run every|task created/i);
 // Real backend rows list with status and last run/result; worker is live.
 const row={id:"t1",prompt:"Check trends",kind:"daily",time_of_day:"09:00",weekday:null,timezone:"Africa/Lagos",status:"active",next_run_at:"2026-12-28T08:00:00.000Z",last_run_at:"2026-12-27T08:00:00.000Z",last_result:"Trends checked"};
 const list=makeV16CardText("scheduled_list",{ready:true,scheduledTasks:[row]});
 assert.match(list,/1 saved schedule · 1 active/);
 assert.match(list,/Check trends · Daily 09:00 Africa\/Lagos · Active/);
 assert.match(list,/last run 27 Dec, 09:00: Trends checked/);
 assert.doesNotMatch(list,/not connected yet|will not run/);
 assert.match(makeV16CardText("scheduled_list",{ready:true,scheduledTasks:[]}),/No schedules saved yet/);
 const saved=makeV16CardText("scheduled_create",{ready:true,scheduledCreated:row});
 assert.match(saved,/Saved · Check trends/);
 // Parser: explicit time required, never invented.
 assert.deepEqual(parseScheduledCreate("Schedule a task to check trends every morning at 9"),{prompt:"Check trends",kind:"daily",timeOfDay:"09:00",weekday:null});
 assert.deepEqual(parseScheduledCreate("Schedule a task to review analytics every Monday at 8pm"),{prompt:"Review analytics",kind:"weekly",timeOfDay:"20:00",weekday:1});
 assert.deepEqual(parseScheduledCreate("Remind me to review analytics tomorrow at 10"),{prompt:"Review analytics",kind:"once",timeOfDay:"10:00",weekday:null});
 assert.match((parseScheduledCreate("Schedule a task to check trends") as {error:string}).error,/What time/);
 assert.match((parseScheduledCreate("Schedule a task every day at 9am") as {error:string}).error,/what the scheduled task should do/);
});

test("settings keys with no backend open the honest card, never a fake toggle",()=>{
 assert.equal(v16ReadOnlyIntent("Redeem my promo code"),"settings_redeem");
 assert.equal(v16ReadOnlyIntent("Invite a teammate to my workspace"),"settings_invite");
 assert.equal(v16ReadOnlyIntent("Turn captions on"),"settings_captions");
 assert.equal(v16ReadOnlyIntent("Enable push notifications so you tell me when a task finishes"),"settings_push");
 assert.equal(v16ReadOnlyIntent("Tell me when a task finishes"),"settings_push");
 assert.equal(v16ReadOnlyIntent("Don't turn captions on"),undefined);
 assert.equal(v16ReadOnlyIntent("Make a film about captions"),undefined);
 assert.equal(v16ReadOnlyIntent("Invite a character to the story"),undefined);
 for(const kind of ["settings_push"] as const){
  const card=makeV16CardText(kind,{ready:true,balance:50});
  assert.equal(v16SnapshotKind(card),kind);
  assert.match(card,/not connected yet/);
  assert.doesNotMatch(card,/success|enabled\.|sent\.|applied\.|turned on\./i);
 }
 const captionsCard=makeV16CardText("settings_captions",{ready:true,balance:50});
 assert.equal(v16SnapshotKind(captionsCard),"settings_captions");
 assert.match(captionsCard,/Captions default · nothing changed yet/);
 assert.match(captionsCard,/Existing productions keep the captions/);
 assert.doesNotMatch(captionsCard,/not connected yet|No global captions switch/);
 const redeemCard=makeV16CardText("settings_redeem",{ready:true,balance:50});
 assert.equal(v16SnapshotKind(redeemCard),"settings_redeem");
 assert.match(redeemCard,/nothing redeemed yet/);
 assert.match(redeemCard,/once per account/);
 assert.doesNotMatch(redeemCard,/not connected yet|credits added/);
 const inviteCard=makeV16CardText("settings_invite",{ready:true});
 assert.equal(v16SnapshotKind(inviteCard),"settings_invite");
 assert.match(inviteCard,/nobody invited yet/);
 assert.match(inviteCard,/Spark sends no email/);
 assert.match(inviteCard,/sign in with that email/);
 assert.doesNotMatch(inviteCard,/not connected yet/);
 assert.match(makeV16CardText("settings_push",{ready:true}),/no notification permission was requested/);
});

test("production list and review queue show real records, never invented status",()=>{
 assert.equal(v16ReadOnlyIntent("Show my productions"),"production_list");
 assert.equal(v16ReadOnlyIntent("List my productions please"),"production_list");
 assert.equal(v16ReadOnlyIntent("Production status"),"production_list");
 assert.equal(v16ReadOnlyIntent("What is awaiting my review?"),"production_review");
 assert.equal(v16ReadOnlyIntent("Show my review queue"),"production_review");
 assert.equal(v16ReadOnlyIntent("Don't show my productions"),undefined);
 assert.equal(v16ReadOnlyIntent("Create a production about Lagos"),undefined);
 assert.equal(v16ReadOnlyIntent("Generate a production"),undefined);
 // Generating/Drafting work never counts as awaiting review, even with
 // a stale Pending Review row: the count is awaiting-review only.
 const data={ready:true,productions:[{title:"Old cut",status:"Approved"},{title:"Hooks film",status:"Generating"},{title:"Draft film",status:"Drafting"}],pendingReviews:[{title:"Hooks film",productionStatus:"Generating"},{title:"Draft film",productionStatus:"Drafting"}]};
 const list=makeV16CardText("production_list",data);
 assert.equal(v16SnapshotKind(list),"production_list");
 assert.match(list,/3 productions in this workspace · Nothing awaiting review/);
 assert.match(list,/Hooks film · Generating/);
 assert.match(list,/Viewing this card approves, rejects and changes nothing/);
 const review=makeV16CardText("production_review",data);
 assert.equal(v16SnapshotKind(review),"production_review");
 assert.match(review,/Nothing awaiting review · nothing is decided by viewing/);
 assert.doesNotMatch(review,/Hooks film · Pending Review|Draft film · Pending Review/);
 assert.doesNotMatch(review,/approved|published/i);
 const readyData={ready:true,productions:[{title:"Ready film",status:"Ready for Review"}],pendingReviews:[{title:"Ready film",productionStatus:"Ready for Review"}]};
 assert.match(makeV16CardText("production_review",readyData),/1 item awaiting review · nothing is decided by viewing/);
 assert.match(makeV16CardText("production_review",readyData),/Ready film · Pending Review/);
 const empty=makeV16CardText("production_review",{ready:true,productions:[],pendingReviews:[]});
 assert.match(empty,/Nothing awaiting review/);
 assert.match(makeV16CardText("production_list",{ready:true}),/No productions saved in this workspace yet/);
});

test("every focused card collapses to a one-line receipt after Done",()=>{
 // Credits receipt keeps the balance the user asked for.
 assert.equal(v16CardReceipt("credits",makeV16CardText("credits",{ready:true,balance:50})),"50 credits available");
 assert.equal(v16CardReceipt("credits",makeV16CardText("credits",{ready:true,balance:null})),"Balance unavailable");
 // Plans/production/settings receipts are the card summary, one line.
 for(const kind of ["plans","refill","production_list","production_review","settings_push","trend","analytics","first_clip"] as const){
  const receipt=v16CardReceipt(kind,makeV16CardText(kind,{ready:true,balance:50}));
  assert.ok(receipt.length>0&&receipt.length<=140&&!receipt.includes("\n"),kind+" receipt: "+receipt);
 }
 assert.match(v16CardReceipt("production_review",makeV16CardText("production_review",{ready:true,pendingReviews:[]})),/Nothing awaiting review/);
});
