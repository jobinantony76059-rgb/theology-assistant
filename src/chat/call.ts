// Live voice calls between the two people in a private chat.
// The audio goes directly between the two devices (WebRTC, encrypted by the browser). Only the short
// "ringing / answered / hung up" signals pass through the free relay, locked with the chat's code.
// Some mobile networks block direct connections; then the call cannot connect and we say so.
import { getMe, getRooms, listenSignals, logCall, sendSignal, type Me, type Msg } from './chat';
import { icons } from '../icons';
import { notify } from '../native';

const ICE: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
const RING_MS = 45_000;

type Sig = { t: 'offer' | 'answer' | 'end' | 'decline' | 'busy'; cid: string; sdp?: string };

interface Call {
  cid: string;
  code: string;
  peer: string;
  outgoing: boolean;
  pc?: RTCPeerConnection;
  stream?: MediaStream;
  started?: number;
  offer?: string;
  timer?: number;
  tick?: number;
  ui: HTMLElement;
  ring?: () => void;
}

let me: Me | null = null;
let signals: ReturnType<typeof listenSignals> | null = null;
let call: Call | null = null;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export const canCall = () => typeof RTCPeerConnection === 'function' && typeof navigator.mediaDevices?.getUserMedia === 'function';

/** Start listening for calls (once, when the app opens). Call again after chats change. */
export async function watchCalls(defaultName = '') {
  if (!canCall()) return;
  if (signals) return signals.refresh();
  me = await getMe(defaultName);
  signals = listenSignals(me, (code, m, data) => onSignal(code, m, data as Sig));
}

/** Call the other person in this chat. */
export async function startCall(code: string, peer: string) {
  if (!canCall()) return alert('Voice calls are not supported on this device.');
  if (call) return;
  me ??= await getMe();
  await watchCalls();
  const c: Call = { cid: crypto.randomUUID(), code, peer, outgoing: true, ui: screen(peer, "Calling…") };
  call = c;
  try {
    c.stream = await mic();
    const pc = peer_(c);
    c.stream.getTracks().forEach((t) => pc.addTrack(t, c.stream!));
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    if (call !== c) return;
    await sendSignal(code, me, { t: 'offer', cid: c.cid, sdp: pc.localDescription!.sdp });
    c.ring = tone('out');
    c.timer = window.setTimeout(() => finish(c, 'No answer', true, 'Missed voice call'), RING_MS);
  } catch (e) {
    finish(c, micError(e), false);
  }
}

function onSignal(code: string, m: Msg, s: Sig) {
  if (!s?.cid || !me) return;
  if (s.t === 'offer') {
    if (call) {
      if (call.cid !== s.cid) sendSignal(code, me, { t: 'busy', cid: s.cid }).catch(() => {});
      return;
    }
    incoming(code, m.name || 'Someone', s);
    return;
  }
  const c = call;
  if (!c || c.cid !== s.cid || c.code !== code) return;
  if (s.t === 'answer' && c.outgoing && c.pc && s.sdp) {
    stopRing(c);
    clearTimeout(c.timer);
    status(c, 'Connecting…');
    c.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp }).catch(() => finish(c, 'Could not connect', false));
    c.timer = window.setTimeout(() => !c.started && finish(c, 'Could not connect. This network may block calls; try Wi-Fi.', false), 20_000);
  } else if (s.t === 'decline') {
    finish(c, 'Call declined', false, 'Voice call declined', true);
  } else if (s.t === 'busy') {
    finish(c, `${c.peer} is on another call`, false);
  } else if (s.t === 'end') {
    finish(c, c.started ? 'Call ended' : 'Missed call', false);
  }
}

async function incoming(code: string, name: string, s: Sig) {
  const rooms = await getRooms();
  const room = rooms.find((r) => r.code === code);
  const peer = room?.label || name;
  const c: Call = { cid: s.cid, code, peer, outgoing: false, offer: s.sdp, ui: screen(peer, "Incoming voice call", true) };
  call = c;
  c.ring = tone('in');
  if (document.hidden) notify(`📞 ${peer} is calling`, 'Open Theo AI to answer.', 'chat', 7000);
  navigator.vibrate?.([400, 300, 400, 300, 400]);
  c.timer = window.setTimeout(() => finish(c, 'Missed call', false), RING_MS);
}

async function answer(c: Call) {
  stopRing(c);
  clearTimeout(c.timer);
  status(c, 'Connecting…');
  c.ui.classList.remove('ringing');
  try {
    c.stream = await mic();
    const pc = peer_(c);
    c.stream.getTracks().forEach((t) => pc.addTrack(t, c.stream!));
    await pc.setRemoteDescription({ type: 'offer', sdp: c.offer! });
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    if (call !== c) return;
    await sendSignal(c.code, me!, { t: 'answer', cid: c.cid, sdp: pc.localDescription!.sdp });
    c.timer = window.setTimeout(() => !c.started && finish(c, 'Could not connect. This network may block calls; try Wi-Fi.', true), 20_000);
  } catch (e) {
    finish(c, micError(e), true);
  }
}

function peer_(c: Call) {
  const pc = (c.pc = new RTCPeerConnection({ iceServers: ICE }));
  pc.ontrack = (e) => {
    const audio = c.ui.querySelector('audio')!;
    audio.srcObject = e.streams[0];
    audio.play().catch(() => {});
  };
  pc.onconnectionstatechange = () => {
    if (call !== c) return;
    if (pc.connectionState === 'connected' && !c.started) {
      clearTimeout(c.timer);
      c.started = Date.now();
      c.tick = window.setInterval(() => status(c, clock(Date.now() - c.started!)), 1000);
      status(c, '0:00');
    } else if (pc.connectionState === 'failed') {
      finish(c, c.started ? 'Connection lost' : 'Could not connect. This network may block calls; try Wi-Fi.', true);
    }
  };
  return pc;
}

/** Wait until the device has found its network addresses (so one message carries everything). */
function gathered(pc: RTCPeerConnection) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise<void>((done) => {
    const t = setTimeout(done, 3500);
    pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && (clearTimeout(t), done()));
  });
}

const mic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
const micError = (e: unknown) =>
  (e as Error)?.name === 'NotAllowedError' ? 'Microphone permission is off. Allow it in the phone settings.' : 'Could not start the call.';
const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * End the call. tell = let the other person know. log = add a line to the chat history (only the caller logs,
 * so the line appears once).
 */
function finish(c: Call, why: string, tell: boolean, missedLog?: string, quietLog = false) {
  if (call !== c) return;
  call = null;
  stopRing(c);
  clearTimeout(c.timer);
  clearInterval(c.tick);
  c.stream?.getTracks().forEach((t) => t.stop());
  c.pc?.close();
  if (tell && me) sendSignal(c.code, me, { t: 'end', cid: c.cid }).catch(() => {});
  if (me && c.outgoing) {
    const text = c.started ? `Voice call · ${clock(Date.now() - c.started)}` : missedLog;
    if (text && !quietLog) logCall(c.code, me, text).catch(() => {});
  }
  status(c, why);
  c.ui.classList.add('ended');
  c.ui.querySelectorAll('button').forEach((b) => (b.disabled = true));
  setTimeout(() => c.ui.remove(), 1800);
}

function hangUp(c: Call) {
  if (!c.outgoing && !c.started && !c.pc) {
    if (me) sendSignal(c.code, me, { t: 'decline', cid: c.cid }).catch(() => {});
    return finish(c, 'Declined', false);
  }
  finish(c, 'Call ended', true, 'Cancelled voice call');
}

// ---------------- Screen ----------------
function screen(peer: string, state: string, ringing = false): HTMLElement {
  const el = document.createElement('div');
  el.className = 'call-screen' + (ringing ? ' ringing' : '');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', `Voice call with ${peer}`);
  const letter = (peer.replace(/^(br|fr|dr|rev|sr|prof)\.?\s+/i, '').trim().charAt(0) || '?').toUpperCase();
  el.innerHTML = `
    <div class="call-card">
      <div class="call-av"><span>${esc(letter)}</span></div>
      <b class="call-name">${esc(peer)}</b>
      <span class="call-state" aria-live="polite">${esc(state)}</span>
      <p class="call-note small">🔒 Private: the voice goes straight between the two phones.</p>
      <div class="call-btns">
        <button type="button" class="call-btn mute" data-a="mute" aria-label="Mute" aria-pressed="false">${icons.mic}</button>
        <button type="button" class="call-btn end" data-a="end" aria-label="${ringing ? 'Decline' : 'Hang up'}">${icons.phone}</button>
        <button type="button" class="call-btn ok" data-a="answer" aria-label="Answer">${icons.phone}</button>
      </div>
      <audio autoplay playsinline></audio>
    </div>`;
  el.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLButtonElement>('button')?.dataset.a;
    const c = call;
    if (!a || !c || c.ui !== el) return;
    if (a === 'end') hangUp(c);
    else if (a === 'answer') answer(c);
    else if (a === 'mute' && c.stream) {
      const t = c.stream.getAudioTracks()[0];
      t.enabled = !t.enabled;
      const b = el.querySelector<HTMLButtonElement>('[data-a="mute"]')!;
      b.setAttribute('aria-pressed', String(!t.enabled));
      b.innerHTML = t.enabled ? icons.mic : icons.micOff;
    }
  });
  document.body.append(el);
  return el;
}

function status(c: Call, text: string) {
  const s = c.ui.querySelector('.call-state');
  if (s) s.textContent = text;
}

function stopRing(c: Call) {
  c.ring?.();
  c.ring = undefined;
  navigator.vibrate?.(0);
}

/** A soft ringing sound made in the app (no sound files needed). */
function tone(kind: 'in' | 'out'): () => void {
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext();
  } catch {
    return () => {};
  }
  const beep = () => {
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = kind === 'in' ? [660, 880, 660, 880] : [440];
    notes.forEach((f, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.frequency.value = f;
      o.type = 'sine';
      const s = t + i * (kind === 'in' ? 0.18 : 0);
      const len = kind === 'in' ? 0.16 : 1.2;
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(kind === 'in' ? 0.18 : 0.08, s + 0.02);
      g.gain.linearRampToValueAtTime(0, s + len);
      o.connect(g).connect(ctx!.destination);
      o.start(s);
      o.stop(s + len + 0.05);
    });
  };
  beep();
  const id = setInterval(beep, kind === 'in' ? 2000 : 3000);
  return () => {
    clearInterval(id);
    ctx?.close().catch(() => {});
    ctx = null;
  };
}
