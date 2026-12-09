// Speak instead of typing: record the voice, turn it into text, put the text in the message box.
// Online with a Gemini key (own or shared by the institution): Gemini writes down what was said.
// Otherwise with a Groq key: Whisper does it. Without either, the browser's own speech service is used where it exists.
import { withShared } from './cloud';
import { loadSettings } from './settings';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const MAX_SECONDS = 120;

type Rec = { stop: () => Promise<string> };

/** Can this device record or listen at all? */
export const canSpeak = () =>
  (typeof navigator.mediaDevices?.getUserMedia === 'function' && 'MediaRecorder' in window) || !!speechApi();

function speechApi(): any {
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

function keys() {
  const s = withShared(loadSettings());
  return { gemini: s.providers.gemini.key.trim(), groq: s.providers.groq.key.trim() };
}

/** Start listening. Call stop() on the result to get the words. */
export async function startListening(onLevel?: (v: number) => void): Promise<Rec> {
  const k = keys();
  const online = navigator.onLine;
  if ((!online || (!k.gemini && !k.groq)) && speechApi()) return liveSpeech();
  if (!online) throw new Error('Speaking needs the internet. Type your question instead.');
  if (!k.gemini && !k.groq) throw new Error('To speak your question, add a free Gemini or Groq key in Settings.');

  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const rec = new MediaRecorder(stream);
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  // A small loudness meter, so the button can move with the voice.
  let raf = 0;
  let ctx: AudioContext | null = null;
  if (onLevel) {
    ctx = new AudioContext();
    const an = ctx.createAnalyser();
    an.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.frequencyBinCount);
    const loop = () => {
      an.getByteTimeDomainData(buf);
      let peak = 0;
      for (const b of buf) peak = Math.max(peak, Math.abs(b - 128));
      onLevel(Math.min(1, peak / 64));
      raf = requestAnimationFrame(loop);
    };
    loop();
  }
  rec.start();
  const limit = setTimeout(() => rec.state === 'recording' && rec.stop(), MAX_SECONDS * 1000);
  const done = new Promise<Blob>((res) => (rec.onstop = () => res(new Blob(parts, { type: rec.mimeType }))));

  return {
    async stop() {
      clearTimeout(limit);
      if (rec.state === 'recording') rec.stop();
      const blob = await done;
      cancelAnimationFrame(raf);
      ctx?.close().catch(() => null);
      stream.getTracks().forEach((t) => t.stop());
      if (blob.size < 1200) return '';
      const wav = await toWav(blob);
      return k.gemini ? geminiText(wav, k.gemini) : whisperText(wav, k.groq);
    },
  };
}

/** The browser's own speech service (Chrome, Edge): words appear without any key. */
function liveSpeech(): Promise<Rec> {
  const Api = speechApi();
  const r = new Api();
  r.lang = 'en-IN';
  r.continuous = true;
  r.interimResults = false;
  let text = '';
  let failed = '';
  r.onresult = (e: any) => {
    for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) text += e.results[i][0].transcript + ' ';
  };
  r.onerror = (e: any) => (failed = e.error === 'not-allowed' ? 'Please allow the microphone.' : 'Could not hear clearly. Try again or type.');
  const ended = new Promise<void>((res) => (r.onend = () => res()));
  r.start();
  return Promise.resolve({
    async stop() {
      r.stop();
      await ended;
      if (failed && !text) throw new Error(failed);
      return text.trim();
    },
  });
}

/** Any recording → small 16 kHz mono WAV (every speech service accepts it). */
async function toWav(blob: Blob): Promise<Blob> {
  const ctx = new AudioContext();
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
  ctx.close().catch(() => null);
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.ceil(audio.duration * rate), rate);
  const src = off.createBufferSource();
  src.buffer = audio;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const w = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  out.setUint32(4, 36 + pcm.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  w(36, 'data');
  out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([out], { type: 'audio/wav' });
}

async function base64(b: Blob): Promise<string> {
  const s = await new Promise<string>((res) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.readAsDataURL(b);
  });
  return s.slice(s.indexOf(',') + 1);
}

async function geminiText(wav: Blob, key: string): Promise<string> {
  const body = {
    contents: [
      {
        role: 'user',
        parts: [
          { inline_data: { mime_type: 'audio/wav', data: await base64(wav) } },
          {
            text:
              'Write down exactly what is said in this recording, in the language spoken, with normal punctuation. ' +
              'It is usually a question about theology, Scripture, the Church or philosophy: spell names and terms correctly ' +
              '(for example Aquinas, Chalcedon, Syro-Malabar, Qurbana, Ephrem). Reply with the words only. If nothing is said, reply with nothing.',
          },
        ],
      },
    ],
    generationConfig: { temperature: 0 },
  };
  let last = '';
  for (const model of ['gemini-flash-lite-latest', 'gemini-flash-latest']) {
    const res = await fetch(`${GEMINI}/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const j = await res.json();
      return (j.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('').trim();
    }
    last = `Gemini could not write down your words (${res.status}).`;
  }
  const g = keys().groq;
  if (g) return whisperText(wav, g);
  throw new Error(last);
}

async function whisperText(wav: Blob, key: string): Promise<string> {
  const f = new FormData();
  f.append('file', wav, 'question.wav');
  f.append('model', 'whisper-large-v3-turbo');
  f.append('prompt', 'A question about Catholic theology: Aquinas, Chalcedon, Syro-Malabar, Qurbana, Ephrem.');
  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: f });
  if (!res.ok) throw new Error(`Could not write down your words (${res.status}). Try again or type.`);
  return String((await res.json()).text ?? '').trim();
}
