import { Provider, ProviderId, httpError, readSSE } from './types';

/** Any "OpenAI-compatible" service (Groq, OpenRouter, LM Studio, ...) */
function openAICompatible(id: ProviderId, label: string, defaultBase: string, extraHeaders: Record<string, string> = {}): Provider {
  const headers = (key: string): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...(key ? { Authorization: `Bearer ${key}` } : {}),
    ...extraHeaders,
  });
  return {
    id,
    label,
    async stream({ system, messages, onToken, signal }, key, model, url) {
      const base = (url || defaultBase).replace(/\/+$/, '');
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: headers(key),
        body: JSON.stringify({
          ...(model ? { model } : {}),
          stream: true,
          messages: [{ role: 'system', content: system }, ...messages],
        }),
        signal,
      });
      if (!res.ok) throw await httpError(res, label);
      await readSSE(res, (data) => {
        if (data === '[DONE]') return;
        try {
          const j = JSON.parse(data);
          const t = j?.choices?.[0]?.delta?.content;
          if (t) onToken(t);
        } catch {
          /* ignore keep-alive lines */
        }
      });
      return { sources: [] };
    },
    async listModels(key, url) {
      const base = (url || defaultBase).replace(/\/+$/, '');
      const res = await fetch(`${base}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
      if (!res.ok) throw await httpError(res, label);
      const j = await res.json();
      let ids: string[] = (j.data ?? []).map((m: any) => String(m.id));
      if (id === 'openrouter') ids = ids.filter((n) => n.endsWith(':free') || n === 'openrouter/free');
      return ids.sort();
    },
  };
}

export const groq = openAICompatible('groq', 'Groq', 'https://api.groq.com/openai/v1');
export const openrouter = openAICompatible('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', {
  'X-Title': 'Theology Assistant',
});
export const lmstudio = openAICompatible('lmstudio', 'LM Studio', 'http://localhost:1234/v1');
