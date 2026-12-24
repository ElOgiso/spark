import { test } from 'node:test';
import assert from 'node:assert/strict';
import execute from './execute.js';

/** Mock Supabase auth + provider fetch; no network, no credits. */
async function runExecute(body: any, providerResponse: () => Response) {
  const previousEnv = {
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_PUBLISHABLE_KEY,
    openai: process.env.OPENAI_API_KEY,
  };
  process.env.SUPABASE_URL = 'https://auth.spark.invalid';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'test-publishable';
  process.env.OPENAI_API_KEY = 'test-openai-key';
  const originalFetch = globalThis.fetch;
  let providerPayload: any = null;
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'test-user' }));
    if (url.includes('/rest/v1/profiles')) return new Response(JSON.stringify({ access_status: 'active' }));
    if (url.includes('api.openai.com')) {
      providerPayload = JSON.parse(init.body);
      return providerResponse();
    }
    throw new Error('Unexpected fetch: ' + url);
  }) as any;

  let status = 0;
  let json: any = null;
  let headers: any = null;
  const written: Buffer[] = [];
  const res: any = {
    status(value: number) { status = value; return this; },
    json(value: any) { json = value; return this; },
    writeHead(value: number, hdrs: any) { status = value; headers = hdrs; return this; },
    write(chunk: Buffer) { written.push(Buffer.from(chunk)); return true; },
    end() { return this; },
  };
  try {
    await execute(
      { method: 'POST', headers: { authorization: 'Bearer test-token' }, body } as any,
      res,
    );
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of [
      ['SUPABASE_URL', previousEnv.url],
      ['SUPABASE_PUBLISHABLE_KEY', previousEnv.key],
      ['OPENAI_API_KEY', previousEnv.openai],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  return { status, json, headers, body: Buffer.concat(written).toString(), providerPayload };
}

test('execute passes provider SSE through untouched for streaming chat', async () => {
  const sse = 'data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: [DONE]\n\n';
  const result = await runExecute(
    {
      provider: 'openai',
      endpoint: 'https://api.openai.com/v1/chat/completions',
      payload: { model: 'gpt-5.6', messages: [], stream: true },
    },
    () => new Response(sse, { headers: { 'content-type': 'text/event-stream' } }),
  );
  assert.equal(result.status, 200);
  assert.equal(result.headers['Content-Type'], 'text/event-stream');
  assert.equal(result.headers['X-Accel-Buffering'], 'no');
  assert.equal(result.body, sse);
});

test('execute streams sentence audio bytes and strips the streamAudio flag', async () => {
  const result = await runExecute(
    {
      provider: 'openai',
      endpoint: 'https://api.openai.com/v1/audio/speech',
      streamAudio: true,
      payload: { model: 'gpt-4o-mini-tts', input: 'Hello there.', voice: 'coral', streamAudio: true },
    },
    () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'audio/mpeg' } }),
  );
  assert.equal(result.status, 200);
  assert.equal(result.headers['Content-Type'], 'audio/mpeg');
  assert.deepEqual([...Buffer.from(result.body, 'binary')], [1, 2, 3]);
  assert.equal('streamAudio' in result.providerPayload, false);
});

test('non-stream JSON and base64 audio paths are unchanged', async () => {
  const jsonResult = await runExecute(
    {
      provider: 'openai',
      endpoint: 'https://api.openai.com/v1/chat/completions',
      payload: { model: 'gpt-5.6', messages: [] },
    },
    () => new Response(JSON.stringify({ choices: [{ message: { content: 'Done' } }] }), {
      headers: { 'content-type': 'application/json' },
    }),
  );
  assert.equal(jsonResult.status, 200);
  assert.equal(jsonResult.json.choices[0].message.content, 'Done');
  assert.equal(jsonResult.headers, null);

  const audioResult = await runExecute(
    {
      provider: 'openai',
      endpoint: 'https://api.openai.com/v1/audio/speech',
      payload: { model: 'gpt-4o-mini-tts', input: 'Hello.', voice: 'coral' },
    },
    () => new Response(new Uint8Array([9, 8]), { headers: { 'content-type': 'audio/mpeg' } }),
  );
  assert.equal(audioResult.status, 200);
  assert.equal(audioResult.json.mimeType, 'audio/mpeg');
  assert.equal(audioResult.json.audioBase64, Buffer.from([9, 8]).toString('base64'));
  assert.equal(audioResult.headers, null);
});
