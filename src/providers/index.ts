import { gemini } from './gemini';
import { groq, openrouter } from './openai';
import type { ChatMessage, Provider, ProviderId, Source } from './types';
import { loadSettings } from '../settings';

export const PROVIDERS: Record<ProviderId, Provider> = { gemini, groq, openrouter };

export interface AskOptions {
  system: string;
  messages: ChatMessage[];
  signal: AbortSignal;
  onToken: (text: string) => void;
  onStatus: (text: string) => void;
}

export interface AskResult {
  providerLabel: string;
  sources: Source[];
}

/**
 * Try each provider (with a key) in the chosen order.
 * If one fails BEFORE showing any text (limit reached, bad key, busy), move to the next.
 * If it fails AFTER text started, stop and report, so the answer is not duplicated.
 */
export async function ask(opts: AskOptions): Promise<AskResult> {
  const settings = loadSettings();
  const ready = settings.order.filter((id) => settings.providers[id].key.trim());
  if (ready.length === 0) throw new Error('NO_KEY');

  const problems: string[] = [];
  for (const id of ready) {
    const p = PROVIDERS[id];
    const { key, model } = settings.providers[id];
    let started = false;
    opts.onStatus(`Asking ${p.label}…`);
    try {
      const result = await p.stream(
        {
          system: opts.system,
          messages: opts.messages,
          signal: opts.signal,
          onToken: (t) => {
            started = true;
            opts.onToken(t);
          },
        },
        key.trim(),
        model.trim(),
      );
      if (!started) throw new Error(`${p.label} sent an empty answer.`);
      return { providerLabel: `${p.label} · ${model}`, sources: result.sources };
    } catch (e: any) {
      if (e?.name === 'AbortError') throw e;
      if (started) throw new Error(`${p.label} stopped in the middle of the answer. Please ask again.`);
      const msg = e instanceof TypeError ? `${p.label}: no internet connection or blocked request.` : String(e?.message ?? e);
      problems.push(msg);
      opts.onStatus(`${msg} Trying the next one…`);
    }
  }
  throw new Error(problems.join('\n'));
}
