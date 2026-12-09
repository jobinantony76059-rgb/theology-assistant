import { withShared } from '../cloud';
import { gemini } from './gemini';
import { groq, lmstudio, openrouter } from './openai';
import type { ChatMessage, CloudId, Provider, Source } from './types';
import { isAndroidApp, loadSettings } from '../settings';

export const PROVIDERS: Record<CloudId, Provider> = { gemini, groq, openrouter };
export { lmstudio };

export const GEMINI_BACKUP = 'gemini-flash-lite-latest';

export type Mode = 'online' | 'lmstudio' | 'offline';

export interface AskOptions {
  system: string;
  /** Full request for big online models. */
  messages: ChatMessage[];
  /** Shorter request (fewer passages and turns) for small local models. */
  compactMessages: ChatMessage[];
  /** Very short instruction and request for the offline brain (keeps it fast on phones). */
  offlineSystem: string;
  offlineMessages: ChatMessage[];
  /** Ask the offline brain for a long piece of writing (assignments, homilies…). */
  offlineLong?: boolean;
  signal: AbortSignal;
  onToken: (text: string) => void;
  onStatus: (text: string) => void;
  /** Replace the answer written so far (the offline brain uses it to remove repeated text). */
  onReplace?: (text: string) => void;
}

export interface AskResult {
  providerLabel: string;
  mode: Mode;
  sources: Source[];
  /** Problems with services that were skipped (e.g. a key that no longer works), to show under the answer. */
  warnings: string[];
}

interface Step {
  label: string;
  mode: Mode;
  run: (o: AskOptions, signal: AbortSignal, onToken: (t: string) => void) => Promise<Source[]>;
  firstWordTimeout?: number;
  /** Can look at photos (only Gemini). */
  vision?: boolean;
}

/** Build the list of brains to try, in order: online services → LM Studio → offline brain. */
function chain(): Step[] {
  const s = withShared(loadSettings());
  const steps: Step[] = [];
  // In "Offline" mode the internet is never used for answers.
  if (navigator.onLine && s.mode !== 'offline') {
    for (const id of s.order) {
      const { key, model } = s.providers[id];
      if (!key.trim()) continue;
      const p = PROVIDERS[id];
      steps.push({
        label: `${p.label} · ${model}`,
        mode: 'online',
        firstWordTimeout: id === "gemini" && !/lite/i.test(model) ? 12_000 : 25_000,
        vision: id === 'gemini',
        run: async (o, signal, onToken) =>
          (await p.stream({ system: o.system, messages: o.messages, signal, onToken }, key.trim(), model.trim())).sources,
      });
      // Google's big model is often busy; its light model answers in ~2 seconds with the same key.
      if (id === 'gemini' && !/lite/i.test(model)) {
        steps.push({
          label: `${p.label} · ${GEMINI_BACKUP}`,
          mode: 'online',
          firstWordTimeout: 30_000,
          vision: true,
          run: async (o, signal, onToken) =>
            (await p.stream({ system: o.system, messages: o.messages, signal, onToken }, key.trim(), GEMINI_BACKUP)).sources,
        });
      }
    }
  }
  if (s.lmstudio.enabled && !isAndroidApp()) {
    steps.push({
      label: `LM Studio${s.lmstudio.model ? ' · ' + s.lmstudio.model : ''}`,
      mode: 'lmstudio',
      firstWordTimeout: 120_000,
      run: async (o, signal, onToken) => {
        await lmstudio.stream({ system: o.system, messages: o.compactMessages, signal, onToken }, '', s.lmstudio.model, s.lmstudio.url);
        return [];
      },
    });
  }
  if (s.offline.ready) {
    const key = s.offline.ready;
    steps.push({
      label: 'Offline brain',
      mode: 'offline',
      run: async (o, signal, onToken) => {
        const { streamOffline } = await import('../offline/engine');
        await streamOffline({ system: o.offlineSystem, messages: o.offlineMessages, long: o.offlineLong, signal, onToken, onReplace: o.onReplace }, key, o.onStatus);
        return [];
      },
    });
  }
  return steps;
}

/**
 * Try each brain in order.
 * If one fails BEFORE showing any text (limit reached, bad key, no internet, too slow), move to the next.
 * If it fails AFTER text started, stop and report, so the answer is not duplicated.
 */
export async function ask(opts: AskOptions): Promise<AskResult> {
  let steps = chain();
  // A photo (Scan) can only be understood by Gemini; never let a text-only brain guess.
  if (opts.messages.some((m) => m.image)) {
    steps = steps.filter((st) => st.vision);
    if (!steps.length) throw new Error('SCAN_NEEDS_ONLINE');
  }
  if (steps.length === 0)
    throw new Error(navigator.onLine && loadSettings().mode !== 'offline' ? 'NO_KEY' : 'OFFLINE_NO_BRAIN');

  const problems: string[] = [];
  for (const step of steps) {
    let started = false;
    let timedOut = false;
    const inner = new AbortController();
    const onOuterAbort = () => inner.abort();
    opts.signal.addEventListener('abort', onOuterAbort);
    const timer = step.firstWordTimeout
      ? setTimeout(() => {
          if (!started) {
            timedOut = true;
            inner.abort();
          }
        }, step.firstWordTimeout)
      : undefined;
    if (step.mode !== 'offline') opts.onStatus(`Asking ${step.label.split(' · ')[0]}…`);
    else if (problems.length) opts.onStatus('Online AI is not available right now. Using the offline brain on this device (slower)…');
    try {
      const sources = await step.run(opts, inner.signal, (t) => {
        started = true;
        opts.onToken(t);
      });
      if (!started) throw new Error(`${step.label} sent an empty answer.`);
      // Only report lasting problems (bad keys), not a busy moment.
      const warnings = [...new Set(problems.filter((p) => /key/i.test(p)))];
      return { providerLabel: step.label, mode: step.mode, sources, warnings };
    } catch (e: any) {
      if (opts.signal.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
      if (started) throw new Error(`${step.label.split(' · ')[0]} stopped in the middle of the answer. Please ask again.`);
      let msg = String(e?.message ?? e);
      if (timedOut) msg = `${step.label.split(' · ')[0]} took too long to answer.`;
      else if (e instanceof TypeError)
        msg =
          step.mode === 'lmstudio'
            ? 'LM Studio is not reachable. Is it open, with the server started and CORS turned on?'
            : `${step.label.split(' · ')[0]}: no internet connection or blocked request.`;
      problems.push(msg);
      opts.onStatus(`${msg} Trying the next one…`);
    } finally {
      clearTimeout(timer);
      opts.signal.removeEventListener('abort', onOuterAbort);
    }
  }
  throw new Error(problems.join('\n'));
}
