import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explicitYoutubeConnection, isExplicitChatAction, resolveScopedChatCommand } from './scopedChatCommand';
const scope = 'owner:brand:conversation';
test('confirmation replays exact instruction; does not reinterpret yes as approval', () => {
  const first = resolveScopedChatCommand('Generate a 60-second horror film at a lighthouse', scope, null, 1000);
  assert.equal(first.kind, 'confirm');
  if (first.kind !== 'confirm') throw Error('not pending');
  assert.deepEqual(resolveScopedChatCommand('yes', scope, first.pending, 1001), {kind:'execute', prompt:first.pending.prompt, confirmed:true});
  assert.equal(resolveScopedChatCommand('yes', 'other', first.pending, 1001).kind, 'unbound_confirmation');
  assert.equal(resolveScopedChatCommand('yes', scope, first.pending, 999999).kind, 'unbound_confirmation');
  assert.equal(resolveScopedChatCommand('no', scope, first.pending, 1001).kind, 'cancelled');
  assert.equal(resolveScopedChatCommand('yes', scope, null, 1001).kind, 'unbound_confirmation');
});
test('read-only requests do not turn on generation or approve content', () => {
  for (const prompt of ['What is the status of production?', 'How do I generate video?', 'Do not approve anything', 'Is YouTube connected?']) {
    assert.equal(isExplicitChatAction(prompt), false);
    assert.equal(resolveScopedChatCommand(prompt, scope, null).kind, 'execute');
  }
});
test('only explicit login command becomes a YouTube connection action', () => {
  assert.equal(explicitYoutubeConnection('Connect my YouTube account'), true);
  assert.equal(explicitYoutubeConnection('How do I connect YouTube?'), false);
  assert.equal(explicitYoutubeConnection('Do not connect YouTube'), false);
});

import { parseChatCadence } from './scopedChatCommand';
test('cadence is a validated planning setting, not arbitrary post time', () => {
  assert.deepEqual(parseChatCadence('Set schedule: 1 long-form/week, 2 shorts/day, timezone Africa/Lagos'), {longFormPerWeek:1,shortsPerDay:2,timezone:'Africa/Lagos'});
  assert.equal(parseChatCadence('Schedule video next Tuesday'), null);
  assert.equal(parseChatCadence('Set schedule: 9 long-form/week'), null);
  assert.equal(parseChatCadence('Set schedule: timezone Mars/Olympus'), null);
});
