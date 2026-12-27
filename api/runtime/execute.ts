import { handleFilmRunQueue, isFilmRunAction } from "./_filmRunQueue.js";
import { handleScheduledWorker, isScheduledWorkerAction } from "./_scheduledWorker.js";
import { providerEndpoint } from './_providerEndpoint.js';
import { requireRuntimeUser } from './_requestAuth.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (isFilmRunAction(req.body)) return handleFilmRunQueue(req, res);
  if (isScheduledWorkerAction(req.body)) return handleScheduledWorker(req, res);
  if (req.method === 'GET') {
    const { getLiveAndStaticCatalog } = await import('./_modelCatalogLive.js');
    const forceRefresh = req.query?.refresh === 'true' || req.query?.force === 'true';
    const catalog = await getLiveAndStaticCatalog(forceRefresh);
    return res.status(200).json(catalog);
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!(await requireRuntimeUser(req, res))) return;

  try {
    const { provider, endpoint, method = 'POST' } = req.body;
    // streamAudio is a Spark proxy flag, never a provider field: strip it
    // from the forwarded payload so providers never see an unknown key.
    const streamAudio = req.body.streamAudio === true || req.body.payload?.streamAudio === true;
    const payload = req.body.payload && typeof req.body.payload === 'object'
      ? { ...req.body.payload }
      : req.body.payload;
    if (payload && typeof payload === 'object') delete payload.streamAudio;

    const keys = {
      openai: process.env.OPENAI_API_KEY || process.env.OPEN_AI_KEY || process.env.VITE_OPENAI_API_KEY,
      anthropic: process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY || process.env.VITE_ANTHROPIC_API_KEY,
      google: process.env.GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || process.env.VITE_GOOGLE_AI_API_KEY,
      xai: process.env.XAI_API_KEY || process.env.GROK_API_KEY || process.env.VITE_XAI_API_KEY,
      muse: process.env.SPARK_MUSE_MODEL_API_KEY || process.env.MODEL_API_KEY,
      elevenlabs: process.env.elevenlabs_API_Key || process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_LABS_API_KEY || process.env.VITE_ELEVENLABS_API_KEY,
    };

    let headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };

    let targetUrl: string;
    try { targetUrl = providerEndpoint(provider, endpoint); }
    catch { return res.status(400).json({ error: 'Unsupported provider endpoint' }); }
    if (typeof method !== 'string' || !['GET', 'POST'].includes(method.toUpperCase())) {
      return res.status(400).json({ error: 'Unsupported provider method' });
    }

    if (provider === 'muse') {
      if (!keys.muse) return res.status(400).json({ error: 'Muse API Key not configured in Vercel environment variables (MODEL_API_KEY).' });
      headers['Authorization'] = `Bearer ${keys.muse}`;
    } else if (provider === 'openai') {
      if (!keys.openai) return res.status(400).json({ error: 'OpenAI API Key not configured in Vercel environment variables (OPENAI_API_KEY).' });
      headers['Authorization'] = `Bearer ${keys.openai}`;
    } else if (provider === 'xai' || provider === 'grok') {
      if (!keys.xai) return res.status(400).json({ error: 'xAI Grok API Key not configured in Vercel environment variables (XAI_API_KEY or GROK_API_KEY).' });
      headers['Authorization'] = `Bearer ${keys.xai}`;
    } else if (provider === 'anthropic') {
      if (!keys.anthropic) return res.status(400).json({ error: 'Anthropic Claude API Key not configured in Vercel environment variables (ANTHROPIC_API_KEY).' });
      headers['x-api-key'] = keys.anthropic;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
    } else if (provider === 'google' || provider === 'gemini') {
      if (!keys.google) return res.status(400).json({ error: 'Google Gemini API Key not configured in Vercel environment variables (GEMINI_API_KEY or GOOGLE_AI_API_KEY).' });
      headers['x-goog-api-key'] = keys.google;
      const delimiter = targetUrl.includes('?') ? '&' : '?';
      targetUrl = `${targetUrl}${delimiter}key=${keys.google}`;
    } else if (provider === 'elevenlabs') {
      if (!keys.elevenlabs) return res.status(400).json({ error: 'ElevenLabs API Key not configured in Vercel environment variables (ELEVENLABS_API_KEY).' });
      headers['xi-api-key'] = keys.elevenlabs;
    } else if (provider === 'higgsfield') {
      const {
        resolveHiggsfieldCredentials,
        generateSoulImage,
        submitHiggsfield,
        pollHiggsfieldStatus,
        extractImageUrl,
        extractVideoUrl,
      } = await import('./_higgsfieldClient.js');

      const creds = resolveHiggsfieldCredentials();
      if (!creds) {
        return res.status(400).json({
          error:
            'Higgsfield API credentials not configured in Vercel environment variables (HIGGSFIELD_API_KEY or HF_API_KEY_ID/HF_API_KEY_SECRET).',
        });
      }

      const ep = String(endpoint || '').toLowerCase();
      const modelStr = String(payload?.model || '').toLowerCase();
      const isSeedanceVideo =
        ep.includes('seedance') ||
        ep.includes('/bytedance/') ||
        modelStr.includes('seedance') ||
        Boolean(payload?.image_url || payload?.firstFrameUrl || payload?.image_urls || payload?.imageUrls);

      const isSoulImage = ep.includes('/soul/') || (!isSeedanceVideo && Boolean(payload?.prompt));

      if (isSoulImage && !isSeedanceVideo) {
        const imageUrl = await generateSoulImage({
          prompt: payload?.prompt || '',
          model: payload?.model || (ep.includes('cinema') ? 'soul-cinema' : ep.includes('soul/standard') ? 'soul-standard' : 'soul-2'),
          aspectRatio: payload?.aspect_ratio || payload?.aspectRatio,
          resolution: payload?.resolution,
          seed: payload?.seed,
          enhancePrompt: payload?.enhance_prompt !== false,
        });
        if (!imageUrl) {
          return res.status(500).json({
            success: false,
            error: 'Higgsfield soul image generation completed without an image URL.',
          });
        }
        return res.status(200).json({
          success: true,
          url: imageUrl,
          images: [{ url: imageUrl }],
          data: [{ url: imageUrl }],
        });
      }

      const initial = await submitHiggsfield(endpoint, payload || {});
      const immediate = isSeedanceVideo
        ? extractVideoUrl(initial)
        : (extractImageUrl(initial) || extractVideoUrl(initial));
      if (immediate) {
        return res.status(200).json({ success: true, url: immediate, ...initial });
      }

      const target = initial.status_url || initial.request_id || initial.id;
      if (target) {
        const completed = await pollHiggsfieldStatus(target);
        const url = isSeedanceVideo
          ? extractVideoUrl(completed)
          : (extractImageUrl(completed) || extractVideoUrl(completed));
        if (!url) {
          return res.status(500).json({
            success: false,
            error: `Higgsfield ${isSeedanceVideo ? 'video' : 'job'} completed but returned no media URL.`,
            ...completed,
          });
        }
        return res.status(200).json({ success: true, url, ...completed });
      }

      return res.status(500).json({
        success: false,
        error: 'Higgsfield request did not return a valid media URL or poll target.',
        ...initial,
      });
    }

    const fetchOptions: RequestInit = {
      method: method.toUpperCase(),
      redirect: 'error',
      headers,
    };

    if (method.toUpperCase() !== 'GET' && payload) {
      fetchOptions.body = JSON.stringify(payload);
    }

    const response = await fetch(targetUrl, fetchOptions);

    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).json({ error: errorText });
    }

    const contentType = response.headers.get('content-type') || '';
    // Chat streaming: pass provider SSE through untouched so the first token
    // reaches the browser immediately instead of after the full reply.
    // Sentence TTS (streamAudio) likewise streams chunked audio instead of
    // buffering the whole file into base64 JSON (+33% bytes). Non-stream
    // callers keep the JSON/base64 paths below byte-for-byte.
    const streamThrough =
      (payload?.stream === true && contentType.includes('text/event-stream')) ||
      (streamAudio && contentType.includes('audio/'));
    if (streamThrough && response.body) {
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) res.write(Buffer.from(value));
        }
      } finally {
        reader.releaseLock();
        res.end();
      }
      return;
    }
    if (contentType.includes('audio/') || contentType.includes('application/octet-stream') || targetUrl.includes('/audio/speech')) {
      const buffer = await response.arrayBuffer();
      const base64 = Buffer.from(buffer).toString('base64');
      const mime = contentType.includes('audio/') ? contentType.split(';')[0] : 'audio/mpeg';
      return res.status(200).json({
        dataUrl: `data:${mime};base64,${base64}`,
        audioBase64: base64,
        mimeType: mime,
      });
    }

    const responseData = await response.json();
    return res.status(200).json(responseData);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || String(err) });
  }
}

