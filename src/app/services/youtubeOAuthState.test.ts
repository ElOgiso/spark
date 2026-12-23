import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rememberYouTubeOAuthState, consumeYouTubeOAuthState } from './youtubeOAuthState';
const state='spark_oauth_youtube_bound-state-with-nonce';
function store() {
  const map = new Map<string,string>();
  return {getItem:(k:string)=>map.get(k)??null, setItem:(k:string,v:string)=>{map.set(k,v);}, removeItem:(k:string)=>{map.delete(k);}};
}
test('YouTube OAuth state must match the initiated same-tab flow once',()=>{
  const s=store();
  assert.equal(consumeYouTubeOAuthState(s,state,1000),false);
  rememberYouTubeOAuthState(s,state,1000);
  assert.equal(consumeYouTubeOAuthState(s,state+'-forged',1001),false);
  assert.equal(consumeYouTubeOAuthState(s,state,1001),true);
  assert.equal(consumeYouTubeOAuthState(s,state,1002),false);
});
test('stale and cross-platform OAuth state cannot authorize callback',()=>{
  const s=store();
  assert.throws(()=>rememberYouTubeOAuthState(s,'spark_oauth_x_other',1000));
  rememberYouTubeOAuthState(s,state,1000);
  assert.equal(consumeYouTubeOAuthState(s,state,1000+21*60000),false);
});
