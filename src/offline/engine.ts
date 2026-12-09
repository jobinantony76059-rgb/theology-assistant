// The built-in "offline brain": a small AI model that runs inside the browser (wllama / llama.cpp).
// It uses the graphics chip (WebGPU) when the device has one, otherwise the processor (slower).
// Nothing is sent anywhere: the model file is downloaded once from Hugging Face and saved on the device.
import type { Wllama } from '@wllama/wllama';
import { isAndroidApp, loadSettings, saveSettings, type OfflineModelKey } from '../settings';
import type { StreamRequest } from '../providers/types';

export interface OfflineModel {
  label: string;
  detail: string;
  bytes: number;
  url: string;
  /** Recommended answer settings for this model (each model family likes different ones). */
  sampling: Record<string, number>;
  /** Extra chat options (e.g. turn off "thinking" mode). */
  extra?: Record<string, unknown>;
  /** Old models: still work if already downloaded, but not offered any more. */
  hidden?: boolean;
}

export const OFFLINE_MODELS: Record<OfflineModelKey, OfflineModel> = {
  light: {
    label: 'Light (fastest, for phones)',
    detail: 'LFM 2.5 · 350M · made for phones, short answers',
    bytes: 229_312_224,
    url: 'https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/resolve/main/LFM2.5-350M-Q4_K_M.gguf',
    sampling: { temperature: 0.3, top_k: 50, top_p: 0.9, min_p: 0.15, penalty_repeat: 1.08, penalty_present: 0.4 },
  },
  balanced: {
    label: 'Balanced (smarter, newer phones)',
    detail: 'Qwen 3.5 · 0.8B · better knowledge, a bit slower',
    bytes: 532_517_120,
    url: 'https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf',
    sampling: { temperature: 0.7, top_k: 20, top_p: 0.8, min_p: 0.05, penalty_repeat: 1.05, penalty_present: 1.0 },
    extra: { chat_template_kwargs: { enable_thinking: false } },
    hidden: true,
  },
  best: {
    label: 'Best (smarter, for the laptop or a strong phone)',
    detail: 'LFM 2.5 · 1.2B · most accurate offline answers, slower on phones',
    bytes: 730_895_168,
    url: 'https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF/resolve/main/LFM2.5-1.2B-Instruct-Q4_K_M.gguf',
    sampling: { temperature: 0.3, top_k: 50, top_p: 0.9, min_p: 0.15, penalty_repeat: 1.08, penalty_present: 0.4 },
  },
  pro: {
    label: 'Smartest (laptop or strong phone)',
    detail: 'LFM 3 · 1.7B · newest, most accurate offline answers',
    bytes: 1_049_615_680,
    url: 'https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/resolve/main/LFM3-1.7B-QAD-Q4_0.gguf',
    sampling: { temperature: 0.3, top_k: 50, top_p: 0.9, min_p: 0.15, penalty_repeat: 1.05, penalty_present: 0.4 },
  },
  small: {
    label: 'Small (older)',
    detail: 'Qwen 2.5 · 0.5B',
    bytes: 491_400_032,
    url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    sampling: { temperature: 0.7, top_k: 20, top_p: 0.8, min_p: 0.05, penalty_repeat: 1.1, penalty_present: 0.8 },
    hidden: true,
  },
  standard: {
    label: 'Standard (older)',
    detail: 'Qwen 2.5 · 1.5B',
    bytes: 1_117_320_736,
    url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    sampling: { temperature: 0.7, top_k: 20, top_p: 0.8, min_p: 0.05, penalty_repeat: 1.1, penalty_present: 0.8 },
    hidden: true,
  },
  tiny: {
    label: 'Tiny (testing only)',
    detail: 'SmolLM2 · 135M',
    bytes: 105_454_432,
    url: 'https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf',
    sampling: { temperature: 0.5, top_k: 40, top_p: 0.9, min_p: 0.1, penalty_repeat: 1.15, penalty_present: 0.8 },
    hidden: true,
  },
};

let engine: Wllama | null = null;
let engineWasmUrl = '';
let loadedKey: OfflineModelKey | null = null;
let loading: Promise<void> | null = null;

async function getEngine(): Promise<Wllama> {
  if (engine) return engine;
  const [{ Wllama }, { default: wasmUrl }] = await Promise.all([
    import('@wllama/wllama'),
    import('@wllama/wllama/esm/wasm/wllama.wasm?url'),
  ]);
  const quiet = { debug: () => {}, log: () => {}, warn: console.warn, error: console.error };
  engineWasmUrl = wasmUrl;
  engine = new Wllama({ default: wasmUrl }, { suppressNativeLog: true, logger: quiet, allowOffline: true });
  return engine;
}

/** Has this model been fully downloaded to the device? */
export async function isDownloaded(key: OfflineModelKey): Promise<boolean> {
  const w = await getEngine();
  const name = await w.cacheManager.getNameFromURL(OFFLINE_MODELS[key].url);
  const entry = (await w.cacheManager.list()).find((e) => e.name === name);
  return !!entry && entry.size > 0 && entry.size >= (entry.metadata?.originalSize ?? OFFLINE_MODELS[key].bytes);
}

/** Download the model file once (with progress). Does not start the AI. */
export async function downloadModel(
  key: OfflineModelKey,
  onProgress: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  // Ask the browser not to delete this big file when space is low.
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* not supported */
  }
  const w = await getEngine();
  // Also save the AI engine file (about 3 MB compressed) on the device, so it works with no internet.
  await fetch(engineWasmUrl).then((r) => r.arrayBuffer()).catch(() => {});
  await w.cacheManager.download(OFFLINE_MODELS[key].url, {
    progressCallback: ({ loaded, total }) => onProgress(loaded, total || OFFLINE_MODELS[key].bytes),
    signal,
  });
}

export async function deleteModel(key: OfflineModelKey): Promise<void> {
  if (loadedKey === key) await unload();
  const w = await getEngine();
  await w.cacheManager.delete(OFFLINE_MODELS[key].url);
}

async function unload() {
  if (engine) {
    try {
      await engine.exit();
    } catch {
      /* ignore */
    }
  }
  engine = null;
  loadedKey = null;
}

async function ensureLoaded(key: OfflineModelKey, onStatus: (s: string) => void) {
  if (loadedKey === key) return;
  if (loading) return loading;
  loading = (async () => {
    if (loadedKey) await unload();
    const tryGpu = loadSettings().offline.gpu && hasGraphicsChip();
    onStatus('Starting the offline brain (the first answer can take a little while)…');
    try {
      const w = await getEngine();
      // n_gpu_layers 0 = use the processor only (reliable everywhere).
      await w.loadModelFromUrl(OFFLINE_MODELS[key].url, { n_ctx: CTX(), useCache: true, ...threads(), ...(tryGpu ? {} : { n_gpu_layers: 0 }) });
    } catch (e) {
      if (!tryGpu) throw e;
      // The graphics chip did not work on this device: switch it off and use the processor.
      const s = loadSettings();
      s.offline.gpu = false;
      saveSettings(s);
      await unload();
      onStatus('The graphics chip did not work here. Switching to the processor…');
      const w = await getEngine();
      await w.loadModelFromUrl(OFFLINE_MODELS[key].url, { n_ctx: CTX(), useCache: true, ...threads(), n_gpu_layers: 0 });
    }
    loadedKey = key;
  })().finally(() => {
    loading = null;
  });
  return loading;
}

export function hasGraphicsChip(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

let runs = 0;

/** For testing only: localStorage 'ta-threads' = 1 makes it use one core (like a phone without Fast mode). */
const threads = () => {
  const n = Number(localStorage.getItem('ta-threads'));
  return n > 0 ? { n_threads: n } : {};
};

/** Phones get a smaller memory window: less memory, faster start. */
const CTX = () => (isAndroidApp() ? 3072 : 4096);

function untilAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    const fail = () => reject(Object.assign(new Error('Stopped'), { name: 'AbortError' }));
    if (signal.aborted) fail();
    else signal.addEventListener('abort', fail, { once: true });
  });
}

/** Answer a question with the offline model, streaming the words. */
export async function streamOffline(req: StreamRequest, key: OfflineModelKey, onStatus: (s: string) => void): Promise<void> {
  // The Stop button works even while the model is still starting (it keeps loading in the background).
  await Promise.race([ensureLoaded(key, onStatus), untilAborted(req.signal)]);
  const w = engine!;
  const myRun = ++runs;
  // Show a live timer until the first word, so it never looks frozen.
  const started = Date.now();
  let gotWord = false;
  const tick = () => {
    if (gotWord) return;
    const sec = Math.round((Date.now() - started) / 1000);
    onStatus(
      `Offline brain is reading your question… ${sec}s` +
        (sec >= 20 ? ' (phones are slower; short questions are faster)' : ''),
    );
  };
  tick();
  const timer = setInterval(tick, 1000);
  // Small models sometimes repeat the same sentence over and over: stop them if that happens.
  const guard = new AbortController();
  const onAbort = () => guard.abort();
  req.signal.addEventListener('abort', onAbort);
  let text = '';
  let checked = 0;
  let looped = false;
  if (localStorage.getItem('ta-debug')) console.log('[offline request]', JSON.stringify({ system: req.system, messages: req.messages }));
  const run = w.createChatCompletion({
    messages: [{ role: 'system', content: req.system }, ...req.messages],
    stream: true,
    // About 300-400 words for a normal answer, about 900 words for an assignment.
    max_tokens: req.long ? (isAndroidApp() ? 1500 : 1800) : (isAndroidApp() ? 750 : 900),
    penalty_last_n: 128,
    ...OFFLINE_MODELS[key].sampling,
    ...(OFFLINE_MODELS[key].extra ?? {}),
    // Keep the shared start of the request in memory, so follow-up questions start faster.
    cache_prompt: true,
    abortSignal: guard.signal,
    onData: (chunk: any) => {
      const t = chunk?.choices?.[0]?.delta?.content;
      if (!t || looped) return;
      if (!gotWord) {
        gotWord = true;
        onStatus('');
      }
      text += t;
      req.onToken(t);
      if (text.length - checked > 60) {
        checked = text.length;
        const cut = loopCut(text);
        if (cut !== null) {
          // The model started repeating itself: stop it and remove the repeated part.
          looped = true;
          guard.abort();
          req.onReplace?.(cut);
        }
      }
    },
  });
  try {
    await Promise.race([run, untilAborted(req.signal)]);
  } catch (e) {
    if (req.signal.aborted) {
      // Stop pressed. If the engine does not stop within a moment (it can be busy reading a long
      // question), shut it down completely; it restarts by itself for the next question.
      // (Done in the background, so the Stop button reacts instantly.)
      void Promise.race([
        run.then(() => true, () => true),
        new Promise<boolean>((r) => setTimeout(() => r(false), 800)),
      ]).then((stoppedNicely) => {
        if (!stoppedNicely && engine === w && runs === myRun) void unload();
      });
      throw e;
    }
    if (!looped) throw e;
  } finally {
    clearInterval(timer);
    req.signal.removeEventListener('abort', onAbort);
  }
}

/** Is the offline brain using several processor cores? (Much faster; needs a special app setting.) */
export function speedInfo(): string {
  if (!engine || !loadedKey) return '';
  try {
    const multi = (engine as any).isMultithread?.();
    const n = (engine as any).getNumThreads?.();
    return multi ? `Using ${n} processor cores.` : 'Using 1 processor core (slower).';
  } catch {
    return '';
  }
}

/**
 * Small models sometimes get stuck repeating a phrase ("the Son of God, the only begotten Son, the Son of God…").
 * If a run of 6 words repeats 3 times in quick succession, return the text cut just before the repeats start; otherwise null.
 */
export function loopCut(text: string): string | null {
  const words = [...text.matchAll(/\S+/g)];
  const n = 6;
  if (words.length < n * 3) return null;
  const seen = new Map<string, number[]>();
  for (let i = 0; i + n <= words.length; i++) {
    const key = words
      .slice(i, i + n)
      .map((w) => w[0].toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
      .join(' ');
    const at = seen.get(key);
    if (at) {
      at.push(i);
      // A real loop repeats tightly: three times, each within 20 words of the last.
      const k = at.length;
      if (k >= 3 && at[k - 1] - at[k - 2] <= 20 && at[k - 2] - at[k - 3] <= 20) {
        // Cut where the phrase is repeated for the first time, then back to the end of a sentence or clause.
        let end = words[at[1]].index!;
        const head = text.slice(0, end);
        const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.\n'), head.lastIndexOf('! '), head.lastIndexOf('? '));
        if (stop > head.length * 0.4) end = stop + 1;
        else end = head.replace(/(?:[\s,;:]+|\s(?:and|or|but|the|of|a|an|to))+$/i, '').length;
        return text.slice(0, end).trimEnd() + (/[.!?]$/.test(text.slice(0, end).trimEnd()) ? '' : '.');
      }
    } else seen.set(key, [i]);
  }
  return null;
}

export function formatBytes(n: number): string {
  return n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB';
}
