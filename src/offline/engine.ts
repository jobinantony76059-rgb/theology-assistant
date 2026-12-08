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
}

export const OFFLINE_MODELS: Record<OfflineModelKey, OfflineModel> = {
  small: {
    label: 'Small (recommended for phones)',
    detail: 'Qwen 2.5 · 0.5B · fast, basic answers',
    bytes: 491_400_032,
    url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
  },
  standard: {
    label: 'Standard (better, for laptops)',
    detail: 'Qwen 2.5 · 1.5B · slower, better answers',
    bytes: 1_117_320_736,
    url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
  },
  tiny: {
    label: 'Tiny (testing only)',
    detail: 'SmolLM2 · 135M · very weak, only to test that offline mode works',
    bytes: 105_454_432,
    url: 'https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf',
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
      await w.loadModelFromUrl(OFFLINE_MODELS[key].url, { n_ctx: CTX(), useCache: true, ...(tryGpu ? {} : { n_gpu_layers: 0 }) });
    } catch (e) {
      if (!tryGpu) throw e;
      // The graphics chip did not work on this device: switch it off and use the processor.
      const s = loadSettings();
      s.offline.gpu = false;
      saveSettings(s);
      await unload();
      onStatus('The graphics chip did not work here. Switching to the processor…');
      const w = await getEngine();
      await w.loadModelFromUrl(OFFLINE_MODELS[key].url, { n_ctx: CTX(), useCache: true, n_gpu_layers: 0 });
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

/** Phones get a smaller memory window: less memory, faster start. */
const CTX = () => (isAndroidApp() ? 2048 : 4096);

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
  const run = w.createChatCompletion({
    messages: [{ role: 'system', content: req.system }, ...req.messages],
    stream: true,
    max_tokens: isAndroidApp() ? 450 : 700,
    temperature: 0.6,
    top_p: 0.9,
    penalty_repeat: 1.15,
    penalty_last_n: 256,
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
      if (text.length - checked > 150) {
        checked = text.length;
        if (isLooping(text)) {
          looped = true;
          guard.abort();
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

function isLooping(text: string): boolean {
  const counts = new Map<string, number>();
  for (const s of text.split(/(?<=[.!?\n])\s+/)) {
    const k = s.trim().toLowerCase();
    if (k.length < 30) continue;
    const n = (counts.get(k) ?? 0) + 1;
    if (n >= 3) return true;
    counts.set(k, n);
  }
  return false;
}

export function formatBytes(n: number): string {
  return n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB';
}
