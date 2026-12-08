import { Provider, Source, httpError, readSSE } from './types';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

/** Web search has its own (small, sometimes zero) free quota. When it runs out, skip it for an hour. */
const SEARCH_OFF_KEY = 'ta-gemini-search-off-until';
function searchAllowed() {
  return Date.now() > Number(localStorage.getItem(SEARCH_OFF_KEY) || 0);
}

export const gemini: Provider = {
  id: 'gemini',
  label: 'Google Gemini',

  async stream({ system, messages, onToken, signal }, key, model) {
    const body: any = {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: m.image ? [{ inline_data: { mime_type: m.image.mime, data: m.image.data } }, { text: m.content }] : [{ text: m.content }],
      })),
    };
    // Google Search grounding: lets Gemini search the internet for the answer.
    if (searchAllowed()) body.tools = [{ google_search: {} }];
    const url = `${BASE}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`;
    const post = () =>
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    let res = await post();
    if (res.status === 429 && body.tools) {
      // Out of web-search quota: answer without searching instead of failing.
      localStorage.setItem(SEARCH_OFF_KEY, String(Date.now() + 60 * 60 * 1000));
      delete body.tools;
      res = await post();
    }
    if (!res.ok) throw await httpError(res, 'Gemini');

    const sources = new Map<string, Source>();
    await readSSE(res, (data) => {
      let j: any;
      try {
        j = JSON.parse(data);
      } catch {
        return;
      }
      const cand = j?.candidates?.[0];
      for (const p of cand?.content?.parts ?? []) {
        if (typeof p.text === 'string' && !p.thought) onToken(p.text);
      }
      for (const c of cand?.groundingMetadata?.groundingChunks ?? []) {
        if (c?.web?.uri) sources.set(c.web.uri, { title: c.web.title || c.web.uri, url: c.web.uri });
      }
    });
    return { sources: [...sources.values()] };
  },

  async listModels(key) {
    const res = await fetch(`${BASE}/models?pageSize=200&key=${encodeURIComponent(key)}`);
    if (!res.ok) throw await httpError(res, 'Gemini');
    const j = await res.json();
    return (j.models ?? [])
      .filter((m: any) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m: any) => String(m.name).replace(/^models\//, ''))
      .filter((n: string) => n.includes('gemini'));
  },
};
