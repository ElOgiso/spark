import { test } from 'node:test';
import assert from 'node:assert/strict';
import callback from '../auth/google/callback';
const brandId='a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const ownerId='b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22';
const channelId='UC'+'A'.repeat(22);
const otherChannel='UC'+'B'.repeat(22);
const rowId='10000000-0000-4000-8000-000000000007';
const state='spark_oauth_youtube_'+Buffer.from(JSON.stringify({brandId,userId:ownerId})).toString('base64url');
function req(auth=true, patch:Record<string,unknown>={}) {
  return { method:'POST',headers:auth?{authorization:'Bearer verified-test'}:{},body:{code:'test-code',state,workspace_id:brandId,redirect_uri:'https://spark.invalid/auth/google/callback',...patch}} as any;
}
function mockResponse(){
  let code=0,body:any;
  return { res:{setHeader(){return this;},status(s:number){code=s;return this;},json(v:any){body=v;return this;}} as any,status:()=>code,body:()=>body };
}
function env(t:any){
  const keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET'];
  const before=keys.map(key=>process.env[key]);
  Object.assign(process.env,{SUPABASE_URL:'https://auth.spark.invalid',SUPABASE_SERVICE_ROLE_KEY:'test-only',GOOGLE_CLIENT_ID:'test-only-client',GOOGLE_CLIENT_SECRET:'test-only-secret'});
  t.after(()=>keys.forEach((key,i)=>{if(before[i]===undefined) delete process.env[key]; else process.env[key]=before[i];}));
}
const json=(data:any,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
test('missing bearer rejects forged OAuth state before Google or database access',async t=>{
  let network=0;
  t.mock.method(globalThis,'fetch',async()=>{network++;throw Error('network not allowed');});
  const r=mockResponse(); await callback(req(false),r.res);
  assert.equal(r.status(),401); assert.equal(network,0);
});
test('invalid bearer and missing owner row do not exchange Google code',async t=>{
  env(t); let provider=0, valid=false;
  t.mock.method(globalThis,'fetch',async (url:any)=>{
    const u=new URL(String(url));
    if(u.pathname==='/auth/v1/user') return valid?json({id:ownerId}):json({msg:'invalid'},401);
    if(u.pathname==='/rest/v1/brands') return json(null);
    if(u.hostname==='oauth2.googleapis.com') provider++;
    throw Error('unexpected network');
  });
  const a=mockResponse(); await callback(req(),a.res); assert.equal(a.status(),401);
  valid=true;
  const b=mockResponse(); await callback(req(),b.res); assert.equal(b.status(),403);
  const c=mockResponse(); await callback(req(true,{workspace_id:ownerId}),c.res); assert.equal(c.status(),403);
  assert.equal(provider,0);
});
test('Google sign-in alone or ambiguous channel never writes Connected',async t=>{
  env(t); let mode=0,writes=0;
  t.mock.method(globalThis,'fetch',async(url:any)=>{
    const u=new URL(String(url));
    if(u.pathname==='/auth/v1/user') return json({id:ownerId});
    if(u.pathname==='/rest/v1/brands') return json({id:brandId,owner_id:ownerId});
    if(u.hostname==='oauth2.googleapis.com') return json({access_token:'mock-secret'});
    if(u.hostname==='www.googleapis.com') return json({items:mode===0?[]:[{id:channelId},{id:otherChannel}]});
    if(u.pathname==='/rest/v1/accounts') {writes++; return json([]);}
    throw Error('unexpected');
  });
  for (mode=0;mode<2;mode++) {const r=mockResponse(); await callback(req(),r.res); assert.equal(r.status(),409); assert.equal(r.body().success,undefined);}
  assert.equal(writes,0);
});
test('reconnecting a different channel never carries prior refresh token or scope; no duplicate alias insert',async t=>{
  env(t); let saved:any=null, method='';
  t.mock.method(globalThis,'fetch',async(url:any,init:any)=>{
    const u=new URL(String(url));
    if(u.pathname==='/auth/v1/user') return json({id:ownerId});
    if(u.pathname==='/rest/v1/brands') return json({id:brandId,owner_id:ownerId});
    if(u.hostname==='oauth2.googleapis.com') return json({access_token:'mock-new-token',scope:'https://www.googleapis.com/auth/youtube.readonly'});
    if(u.hostname==='www.googleapis.com') return json({items:[{id:channelId,snippet:{title:'New Channel'}}]});
    if(u.pathname==='/rest/v1/accounts') {
      if(init?.method==='GET') return json([{id:rowId,platform:'YouTube Shorts',permissions:{platform_user_id:otherChannel,refresh_token:'wrong-channel-old',scopes:['wrong-scope']}}]);
      method=init.method;saved=JSON.parse(init.body);return json({id:rowId});
    }
    throw Error('unexpected');
  });
  const r=mockResponse(); await callback(req(),r.res);
  assert.equal(r.status(),200); assert.equal(r.body().workspace_persisted,true);
  assert.equal(r.body().access_token,undefined);
  assert.equal(method,'PATCH');assert.equal(saved.platform,'youtube');
  assert.equal(saved.permissions.platform_user_id,channelId);
  assert.equal(saved.permissions.refresh_token,null);
  assert.deepEqual(saved.permissions.scopes,['https://www.googleapis.com/auth/youtube.readonly']);
});
test('persistence failure does not return successful connection or secrets',async t=>{
  env(t);
  t.mock.method(globalThis,'fetch',async(url:any,init:any)=>{
    const u=new URL(String(url));
    if(u.pathname==='/auth/v1/user') return json({id:ownerId});
    if(u.pathname==='/rest/v1/brands') return json({id:brandId,owner_id:ownerId});
    if(u.hostname==='oauth2.googleapis.com') return json({access_token:'mock-private-token'});
    if(u.hostname==='www.googleapis.com') return json({items:[{id:channelId,snippet:{title:'Channel'}}]});
    if(u.pathname==='/rest/v1/accounts') return init?.method==='GET'?json([]):json({message:'permission denied'},403);
    throw Error('unexpected');
  });
  const r=mockResponse(); await callback(req(),r.res);
  assert.equal(r.status(),503); assert.equal(r.body().success,undefined);
  assert.ok(!JSON.stringify(r.body()).includes('mock-private-token'));
});
