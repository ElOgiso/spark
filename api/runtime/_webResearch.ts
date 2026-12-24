import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireRuntimeUser } from './_requestAuth.js';

/**
 * Internet research for Super Spark chat, with citations. Lives behind the
existing /api/runtime/chat function (Hobby plan: 12 functions max).
 * Primary: Gemini Google Search grounding (server key, real web results).
 * Fallback: DuckDuckGo instant answers (no key). Never invents sources:
 * when neither returns evidence the response says so honestly.
 */

export interface ResearchSource { title: string; url: string }
export interface ResearchResult { answer: string; sources: ResearchSource[]; provider: string }

export function parseGeminiGrounding(json: any): ResearchResult | null {
  const candidate = json?.candidates?.[0];
  const answer = (candidate?.content?.parts || [])
    .map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('').trim();
  if (!answer) return null;
  const chunks = candidate?.groundingMetadata?.groundingChunks || [];
  const sources: ResearchSource[] = [];
  for (const chunk of chunks) {
    const url = chunk?.web?.uri;
    if (typeof url === 'string' && /^https?:\/\//.test(url) && !sources.some((s) => s.url === url)) {
      sources.push({ title: String(chunk.web.title || url).slice(0, 160), url });
    }
  }
  return { answer: answer.slice(0, 6000), sources: sources.slice(0, 8), provider: 'gemini-search' };
}

export function parseDuckDuckGo(json: any): ResearchResult | null {
  const sources: ResearchSource[] = [];
  const lines: string[] = [];
  if (json?.AbstractText) {
    lines.push(String(json.AbstractText));
    if (json.AbstractURL) sources.push({ title: String(json.Heading || json.AbstractSource || 'Source'), url: String(json.AbstractURL) });
  }
  const topics = Array.isArray(json?.RelatedTopics) ? json.RelatedTopics : [];
  for (const topic of topics) {
    const items = Array.isArray(topic?.Topics) ? topic.Topics : [topic];
    for (const item of items) {
      if (item?.Text && item?.FirstURL && sources.length < 8) {
        lines.push('• ' + String(item.Text).slice(0, 300));
        if (!sources.some((s) => s.url === item.FirstURL)) {
          sources.push({ title: String(item.Text).slice(0, 80), url: String(item.FirstURL) });
        }
      }
    }
  }
  if (!lines.length) return null;
  return { answer: lines.join('\n').slice(0, 6000), sources, provider: 'duckduckgo' };
}

async function fetchJson(url: string, init: RequestInit, timeoutMs: number): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch { return null; } finally { clearTimeout(timer); }
}

export async function handleWebResearch(req: VercelRequest, res: VercelResponse) {
  const userId = await requireRuntimeUser(req, res);
  if (!userId) return;
  const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 300) : '';
  if (query.length < 3) return res.status(400).json({ error: 'Give me something to research.' });

  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY;
  if (geminiKey) {
    const json = await fetchJson(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Research this and answer concisely with the key facts, dates and numbers. Query: ' + query }] }],
          tools: [{ google_search: {} }],
        }),
      },
      25000,
    );
    const result = json && parseGeminiGrounding(json);
    if (result) return res.status(200).json(result);
  }

  const ddg = await fetchJson(
    'https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&q=' + encodeURIComponent(query),
    { headers: { 'User-Agent': 'SparkResearch/1.0' } },
    10000,
  );
  const fallback = ddg && parseDuckDuckGo(ddg);
  if (fallback) return res.status(200).json(fallback);

  return res.status(502).json({
    error: 'Internet research returned no verified sources for that query. Nothing was invented — try a more specific query.',
  });
}
