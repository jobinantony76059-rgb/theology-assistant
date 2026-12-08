export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  /** A photo sent with this message (Scan). Only Gemini reads it. */
  image?: { mime: string; data: string };
}

export interface Source {
  title: string;
  url: string;
}

export interface StreamRequest {
  system: string;
  messages: ChatMessage[];
  onToken: (text: string) => void;
  /** Replace everything written so far (used to remove a repeated part). */
  onReplace?: (text: string) => void;
  signal: AbortSignal;
  /** Ask for a long piece of writing (the offline brain writes more). */
  long?: boolean;
}

export interface StreamResult {
  sources: Source[];
}

/** Thrown when it is safe to try the next provider (nothing was shown yet). */
export class RetryableError extends Error {}

export interface Provider {
  id: ProviderId;
  label: string;
  stream(req: StreamRequest, key: string, model: string, url?: string): Promise<StreamResult>;
  listModels(key: string, url?: string): Promise<string[]>;
}

export type CloudId = 'gemini' | 'groq' | 'openrouter';
export type ProviderId = CloudId | 'lmstudio';

/** Read a Server-Sent-Events stream and call onData for each "data:" line. */
export async function readSSE(res: Response, onData: (data: string) => void): Promise<void> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line.startsWith('data:')) onData(line.slice(5).trim());
    }
  }
  const rest = buffer.trim();
  if (rest.startsWith('data:')) onData(rest.slice(5).trim());
}

/** Turn an HTTP error into a friendly message; mark rate limits / server errors as retryable. */
export async function httpError(res: Response, label: string): Promise<Error> {
  let detail = '';
  try {
    const j = await res.json();
    detail = j?.error?.message || j?.message || '';
  } catch {
    /* ignore */
  }
  if (res.status === 429) return new RetryableError(`${label}: free daily/minute limit reached.`);
  if (res.status >= 500) return new RetryableError(`${label} is busy right now (${res.status}).`);
  if (res.status === 401 || res.status === 403 || /api key/i.test(detail))
    return new RetryableError(`${label}: the API key was not accepted. Check it in Settings.`);
  if (res.status === 404) return new RetryableError(`${label}: model not found. Pick another model in Settings.`);
  return new RetryableError(`${label} error ${res.status}${detail ? ': ' + detail : ''}`);
}
