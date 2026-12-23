import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { advanceYouTubeSchedule, youtubeScheduleFingerprint, type ScheduleAuthority, type ScheduleRequest, type YouTubeSchedulePorts } from './_youtubeSchedule';

const now = Date.parse('2027-01-01T10:00:00Z');
const request: ScheduleRequest = {
  ownerId: '10000000-0000-4000-8000-000000000001',
  brandId: '10000000-0000-4000-8000-000000000002',
  productionId: '10000000-0000-4000-8000-000000000003',
  accountId: '10000000-0000-4000-8000-000000000004',
  publishJobId: '10000000-0000-4000-8000-000000000005',
};
const media = Buffer.alloc(4 * 1024 * 1024 + 12, 7);
const channelId = 'UC' + 'A'.repeat(22);
const VIDEO = '12345678901';
const sessionURL = 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=not-a-real-session';
const futureDate = '2027-01-02T11:00:00Z';

function setup(changes: Partial<ScheduleAuthority> = {}) {
  const a: ScheduleAuthority = {
    ...request, brandOwnerId: request.ownerId, accountBrandId: request.brandId, productionBrandId: request.brandId,
    channelId, assetId: 'master-approved-01', storageBucket: 'Spark',
    storagePath: 'brands/' + request.brandId + '/' + request.productionId + '/master/final.mp4',
    assetHash: createHash('sha256').update(media).digest('hex'), byteLength: media.length,
    mimeType: 'video/mp4', title: 'An original movie', description: 'Original film.', categoryId: '1',
    publishAt: futureDate, madeForKids: false, containsSyntheticMedia: true,
    approvalFingerprint: '', approvalActorId: request.ownerId, finalMasterApproved: true,
    technicalQcPassed: true, contentPolicyPassed: true, destinationAuthorized: true,
    accessToken: 'mock-only', scopes: ['https://www.googleapis.com/auth/youtube.upload','https://www.googleapis.com/auth/youtube.readonly','https://www.googleapis.com/auth/youtube.force-ssl'],
    ...changes,
  };
  a.approvalFingerprint = youtubeScheduleFingerprint(a);
  const calls: Array<{url:string; init:RequestInit}> = [];
  let handler: (url:string, init:RequestInit) => Response | Promise<Response> = () => { throw Error('unexpected call'); };
  let state: any = { phase:'new' };
  let fingerprint: string | undefined;
  let identity: string | undefined;
  let locked = false;
  let time = now;
  let channelItems = [{id: channelId}];
  const ports: YouTubeSchedulePorts = {
    loadAuthority: async () => a,
    readMaster: async () => media,
    now: () => time,
    journal: {
      withLease: async (key, fp, work) => {
        if (locked) return { state:'pending',detail:'busy mock lease' };
        if (identity && identity !== key) throw Error('unexpected identity');
        if (fingerprint && fingerprint !== fp) return {state:'blocked', detail:'fingerprint conflict'};
        identity = key;
        fingerprint = fp;
        locked = true;
        try { return await work(state, async s => { state = s; }); }
        finally {locked = false;}
      },
    },
    fetch: (async (url: any, init: RequestInit = {}) => {
      calls.push({url:String(url),init});
      assert.equal(init.redirect,'error');
      if (String(url).includes('/channels?')) return json({items: channelItems});
      return handler(String(url), init);
    }) as typeof fetch,
  };
  return { a, calls, ports, state:()=>state, setState:(v:any)=>{state=v;}, setChannel:(id:string)=>{channelItems=[{id}];}, setTime:(v:number)=>{time=v;}, setHandler:(h: typeof handler)=>{handler=h;}, advance:(q=request)=>advanceYouTubeSchedule(q,ports) };
}
function json(payload: unknown, status=200) { return new Response(JSON.stringify(payload), {status,headers:{'Content-Type':'application/json'}}); }
function incomplete(offset?:number) { return new Response(null,{status:308,headers:offset ? {Range:'bytes=0-'+(offset-1)}:{}}); }
function video(a: ScheduleAuthority, overrides: Record<string,unknown> = {}) {
  return { id: VIDEO, snippet:{channelId:a.channelId,title:a.title,description:a.description,categoryId:a.categoryId}, status:{privacyStatus:'private',uploadStatus:'processed',selfDeclaredMadeForKids:a.madeForKids,...overrides}};
}
test('unapproved master, cross-workspace authority, missing scheduling scope and expired time fail closed', async () => {
  for (const patch of [
    { finalMasterApproved:false }, {technicalQcPassed:false}, {contentPolicyPassed:false},
    {accountBrandId:request.productionId},{approvalActorId:request.brandId},
    {scopes:['https://www.googleapis.com/auth/youtube.upload','https://www.googleapis.com/auth/youtube.readonly']},
    {publishAt:'2026-12-31T23:59:00Z'},
    {storagePath:'brands/' + request.brandId + '/' + request.productionId + '/../other/master.mp4'},
  ]) {
    const f = setup(patch);
    assert.equal((await f.advance()).state,'blocked',JSON.stringify(patch));
    assert.equal(f.calls.length,0);
  }
  const f = setup(); f.a.title='changed after approval';
  assert.equal((await f.advance()).state,'blocked');
  assert.equal(f.calls.length,0);
});
test('wrong connected channel prevents upload; changed master bytes prevent upload', async () => {
  const f = setup();
  f.setChannel('UC'+'B'.repeat(22));
  assert.equal((await f.advance()).state,'blocked');
  assert.equal(f.calls.length,1);
  const g = setup();
  g.ports.readMaster=async()=>Buffer.alloc(media.length,8);
  assert.equal((await g.advance()).state,'blocked');
  assert.equal(g.calls.length,1);
});
test('resumable private upload, exact schedule and readback; re-entry does not duplicate', async () => {
  const f=setup();
  let offset=0, post=0, write=0, publishAt: string | undefined, uploadComplete=false;
  f.setHandler((url,init)=>{
    const headers=init.headers as Record<string,string>;
    if (url.includes('uploadType=resumable')) {
      post++;
      assert.equal(init.method,'POST');
      const body=JSON.parse(String(init.body));
      assert.equal(body.status.privacyStatus,'private');
      assert.equal(body.status.publishAt,undefined);
      assert.equal(body.status.containsSyntheticMedia,true);
      assert.equal(body.status.selfDeclaredMadeForKids,false);
      return new Response(null,{status:200,headers:{Location:sessionURL}});
    }
    if (url===sessionURL) {
      if (headers['Content-Length']==='0') {
        if(uploadComplete) return json({id:VIDEO,status:{containsSyntheticMedia:true}},201);
        return incomplete(offset);
      }
      const size=(init.body as Uint8Array).byteLength;
      assert.equal(headers['Content-Range'],'bytes '+offset+'-'+(offset+size-1)+'/'+media.length);
      offset+=size;
      if(offset===media.length) { uploadComplete=true; return json({id:VIDEO,status:{containsSyntheticMedia:true}},201); }
      return incomplete(offset);
    }
    if (url.includes('/videos?part=status')) {
      assert.equal(init.method,'PUT'); write++;
      const body=JSON.parse(String(init.body));
      assert.equal(body.id,VIDEO);
      assert.equal(body.status.privacyStatus,'private');
      assert.equal(body.status.containsSyntheticMedia,true);
      publishAt=body.status.publishAt;
      return json({id:VIDEO});
    }
    if (url.includes('/videos?part=id,snippet,status')) return json({items:[video(f.a,{publishAt})]});
    throw Error('unexpected URL');
  });
  assert.equal((await f.advance()).state,'pending');
  assert.equal(f.state().phase,'uploading');
  assert.equal((await f.advance()).bytesConfirmed,4*1024*1024);
  assert.equal((await f.advance()).state,'pending');
  assert.equal(f.state().phase,'uploaded');
  const done=await f.advance();
  assert.deepEqual(done,{state:'scheduled',detail:'YouTube confirmed the exact private scheduled release.',videoId:VIDEO,scheduledTime:'2027-01-02T11:00:00.000Z',privacy:'private'});
  assert.equal((await f.advance()).state,'scheduled');
  assert.equal(post,1); assert.equal(write,1);
  assert.equal(f.calls.some(call=>call.url.includes('not-a-real-session') && call.init.method==='POST'),false);
});
test('uncertain initiation freezes instead of creating another upload', async () => {
  const f=setup();
  f.setHandler(()=>{throw Error('lost initiation response');});
  const first=await f.advance();
  assert.equal(first.state,'pending');
  assert.equal(f.state().phase,'starting');
  const count=f.calls.length;
  assert.equal((await f.advance()).state,'review_required');
  assert.equal(f.calls.length,count);
});
test('expired upload session does not restart upload; untrusted Location is rejected', async () => {
  const f=setup();
  f.setState({phase:'uploading',sessionUrl:sessionURL,bytesConfirmed:0});
  f.setHandler(()=>new Response(null,{status:404}));
  assert.equal((await f.advance()).state,'review_required');
  assert.equal(f.calls.filter(c=>c.init.method==='POST').length,0);
  const g=setup();
  g.setHandler(()=>new Response(null,{status:200,headers:{Location:'https://evil.invalid/upload?upload_id=abc'}}));
  assert.equal((await g.advance()).state,'review_required');
  assert.equal(g.calls.some(c=>c.url.includes('evil.invalid')),false);
});
test('lost final upload response recovers only same session receipt', async () => {
  const f=setup();
  f.setState({phase:'uploading',sessionUrl:sessionURL,bytesConfirmed:0});
  let final=false;
  f.setHandler((_url,init)=>{
    const headers=init.headers as Record<string,string>;
    if(headers['Content-Length']==='0') return final ? json({id:VIDEO,status:{containsSyntheticMedia:true}},201) : incomplete(4*1024*1024);
    final=true; throw Error('lost response after final bytes');
  });
  assert.equal((await f.advance()).state,'pending');
  assert.equal((await f.advance()).videoId,VIDEO);
  assert.equal(f.state().phase,'uploaded');
  assert.equal(f.calls.filter(c=>c.init.method==='POST').length,0);
});
test('late release slot never becomes immediate public post', async () => {
  const f=setup(); f.setState({phase:'uploaded',videoId:VIDEO});
  f.setTime(Date.parse(futureDate)+1);
  f.setHandler(()=>json({items:[video(f.a)]}));
  assert.equal((await f.advance()).state,'review_required');
  assert.equal(f.calls.some(c=>c.init.method==='PUT'),false);
});
test('schedule update uncertainty does not resend; exact readback necessary', async () => {
  const f=setup(); f.setState({phase:'uploaded',videoId:VIDEO});
  let updates=0;
  f.setHandler((url)=>{
    if(url.endsWith('part=status')) {updates++; throw Error('update outcome uncertain');}
    return json({items:[video(f.a)]});
  });
  assert.equal((await f.advance()).state,'pending');
  assert.equal(f.state().phase,'schedule_attempted');
  assert.equal((await f.advance()).state,'review_required');
  assert.equal(updates,1);
});
test('provider mismatch or unverifiable synthetic disclosure is not a pass', async()=>{
  const f=setup(); f.setState({phase:'schedule_attempted',videoId:VIDEO});
  f.setHandler(()=>json({items:[video(f.a,{publishAt:'2027-01-03T11:00:00Z'})]}));
  assert.equal((await f.advance()).state,'review_required');
  const g=setup(); g.setState({phase:'uploading',sessionUrl:sessionURL,bytesConfirmed:0});
  g.setHandler(()=>json({id:VIDEO,status:{}},201));
  assert.equal((await g.advance()).state,'review_required');
});
test('existing fingerprint conflict stops different publish job for same immutable asset',async()=>{
  const f=setup();
  f.setHandler(()=>new Response(null,{status:200,headers:{Location:sessionURL}}));
  assert.equal((await f.advance()).state,'pending');
  const newRequest={...request,publishJobId:'10000000-0000-4000-8000-000000000006'};
  f.a.publishJobId=newRequest.publishJobId;
  f.a.approvalFingerprint=youtubeScheduleFingerprint(f.a);
  const count=f.calls.length;
  assert.equal((await f.advance(newRequest)).state,'blocked');
  assert.equal(f.calls.length,count);
});
