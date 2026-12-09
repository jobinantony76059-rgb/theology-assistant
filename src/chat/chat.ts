// Private chat between two people who share a code.
// Messages are locked (AES-GCM) with a key made from the code, then passed through a free public relay
// (ntfy.sh). The relay only sees scrambled text and a channel name made from the code, never the code itself.
// The relay keeps a message for about 12 hours; each device keeps its own copy of the chat history.
import { del, get, set } from 'idb-keyval';

export const RELAY = 'https://ntfy.sh';
/** The website the other person opens from an invite link. */
export const CHAT_PAGE = 'https://jobinantony76059-rgb.github.io/theology-assistant/chat.html';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I, easy to read aloud
const CODE_LEN = 16;
/** Longest piece sent at once (the relay accepts about 4 KB). Longer messages are split. */
const PIECE = 1800;

export interface Msg {
  id: string;
  from: string; // device id
  name: string;
  text: string;
  ts: number;
  kind?: 'msg' | 'hello';
}
export interface Room {
  code: string;
  label: string;
  created: number;
  lastId?: string;
  unread: number;
  /** Names seen in this chat (used to warn if a third person uses the code). */
  names: string[];
  lastText?: string;
  lastTs?: number;
}
export interface Me {
  device: string;
  name: string;
}

// ---------------- Codes ----------------
export function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LEN));
  return Array.from(bytes, (b) => ALPHABET[b % 32]).join('');
}
/** Clean what the person typed or pasted (spaces, dashes, small letters, or a whole invite link). */
export function normCode(input: string): string | null {
  const m = input.match(/[#?&]c=([^&\s]+)/);
  const raw = (m ? decodeURIComponent(m[1]) : input).toUpperCase();
  const s = raw.replace(/[^A-Z0-9]/g, '');
  return s.length === CODE_LEN && [...s].every((c) => ALPHABET.includes(c)) ? s : null;
}
export const prettyCode = (c: string) => c.match(/.{1,4}/g)!.join('-');
export const inviteLink = (c: string) => `${CHAT_PAGE}#c=${prettyCode(c)}`;

// ---------------- Locking (encryption) ----------------
const enc = new TextEncoder();
const keys = new Map<string, Promise<{ topic: string; key: CryptoKey }>>();
const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

function roomKeys(code: string) {
  let k = keys.get(code);
  if (!k) {
    k = (async () => {
      const topic = 'theo-' + hex(await crypto.subtle.digest('SHA-256', enc.encode('theo-ai topic:' + code))).slice(0, 28);
      const base = await crypto.subtle.importKey('raw', enc.encode(code), 'HKDF', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('theo-ai chat v1'), info: enc.encode('message key') },
        base,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      );
      return { topic, key };
    })();
    keys.set(code, k);
  }
  return k;
}

const toB64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function lock(code: string, msg: Msg): Promise<string> {
  const { key } = await roomKeys(code);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(msg))));
  const all = new Uint8Array(12 + ct.length);
  all.set(iv);
  all.set(ct, 12);
  return 'T1.' + toB64(all);
}
async function unlock(code: string, body: string): Promise<Msg | null> {
  if (!body?.startsWith('T1.')) return null;
  try {
    const { key } = await roomKeys(code);
    const all = fromB64(body.slice(3));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, key, all.subarray(12));
    const m = JSON.parse(new TextDecoder().decode(pt)) as Msg;
    return typeof m?.text === 'string' && typeof m.id === 'string' ? m : null;
  } catch {
    return null; // not for us, or damaged
  }
}

// ---------------- Saved on this device ----------------
const ROOMS = 'ta-chat-rooms';
const ME = 'ta-chat-me';
const msgsKey = (code: string) => `ta-chat-msgs:${code}`;

export async function getMe(defaultName = ''): Promise<Me> {
  const m = await get<Me>(ME);
  if (m) return m;
  const me = { device: crypto.randomUUID(), name: defaultName };
  await set(ME, me);
  return me;
}
export const saveMe = (m: Me) => set(ME, m);
export const getRooms = async () => (await get<Room[]>(ROOMS)) ?? [];
const saveRooms = (r: Room[]) => set(ROOMS, r);
export const getMessages = async (code: string) => (await get<Msg[]>(msgsKey(code))) ?? [];

export async function updateRoom(code: string, change: (r: Room) => void) {
  const rooms = await getRooms();
  const r = rooms.find((x) => x.code === code);
  if (r) {
    change(r);
    await saveRooms(rooms);
  }
  return r;
}
export async function addRoom(code: string, label: string): Promise<Room> {
  const rooms = await getRooms();
  let r = rooms.find((x) => x.code === code);
  if (!r) {
    r = { code, label, created: Date.now(), unread: 0, names: [] };
    rooms.unshift(r);
    await saveRooms(rooms);
  }
  return r;
}
export async function removeRoom(code: string) {
  await saveRooms((await getRooms()).filter((r) => r.code !== code));
  await del(msgsKey(code));
}

/** Save new messages; returns the ones not seen before. */
async function store(code: string, incoming: Msg[], lastId: string | undefined, me: Me, viewing: boolean): Promise<Msg[]> {
  const list = await getMessages(code);
  const seen = new Set(list.map((m) => m.id));
  const fresh = incoming.filter((m) => !seen.has(m.id));
  if (fresh.length) {
    list.push(...fresh);
    list.sort((a, b) => a.ts - b.ts);
    await set(msgsKey(code), list.slice(-2000));
  }
  await updateRoom(code, (r) => {
    if (lastId) r.lastId = lastId;
    for (const m of fresh) {
      const n = m.name.trim();
      if (n && !r.names.some((x) => x.toLowerCase() === n.toLowerCase())) r.names.push(n);
      if (m.kind !== 'hello') {
        r.lastText = (m.from === me.device ? 'You: ' : '') + m.text.slice(0, 80);
        r.lastTs = m.ts;
        if (m.from !== me.device && !viewing) r.unread++;
      }
    }
  });
  return fresh;
}

// ---------------- Relay ----------------
async function post(code: string, msg: Msg) {
  const { topic } = await roomKeys(code);
  const res = await fetch(`${RELAY}/${topic}`, { method: 'POST', body: await lock(code, msg) });
  if (!res.ok) throw new Error(res.status === 429 ? 'Too many messages, please wait a minute.' : `Relay error ${res.status}`);
}

/** Send a message (long ones are sent in parts). The message is also saved here straight away. */
export async function send(code: string, me: Me, text: string, kind: Msg['kind'] = 'msg'): Promise<Msg[]> {
  const pieces: string[] = [];
  let rest = text;
  while (rest.length > PIECE) {
    let cut = rest.lastIndexOf('\n', PIECE);
    if (cut < PIECE / 2) cut = rest.lastIndexOf(' ', PIECE);
    if (cut < PIECE / 2) cut = PIECE;
    pieces.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  pieces.push(rest);
  const out: Msg[] = [];
  const t = Date.now();
  for (const [i, p] of pieces.entries()) {
    const m: Msg = { id: crypto.randomUUID(), from: me.device, name: me.name, text: p, ts: t + i, kind };
    await post(code, m);
    out.push(m);
  }
  await store(code, out, undefined, me, true);
  return out;
}

interface RelayEvent {
  id: string;
  event: string;
  message?: string;
}

/** Fetch anything new from the relay (since the last message we have, or the last 12 hours). */
export async function poll(code: string, me: Me, viewing: boolean): Promise<Msg[]> {
  const { topic } = await roomKeys(code);
  const room = (await getRooms()).find((r) => r.code === code);
  const since = room?.lastId || '12h';
  const res = await fetch(`${RELAY}/${topic}/json?poll=1&since=${encodeURIComponent(since)}`);
  if (!res.ok) throw new Error(`Relay error ${res.status}`);
  const events = (await res.text())
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as RelayEvent)
    .filter((e) => e.event === 'message');
  const msgs = (await Promise.all(events.map((e) => unlock(code, e.message ?? '')))).filter((m): m is Msg => !!m);
  return store(code, msgs, events.at(-1)?.id, me, viewing);
}

/** Check every chat once (used when the app opens, to show a dot for new messages). Returns the unread total. */
export async function pollAll(me: Me): Promise<number> {
  const rooms = await getRooms();
  await Promise.allSettled(rooms.map((r) => poll(r.code, me, false)));
  return (await getRooms()).reduce((n, r) => n + r.unread, 0);
}

/** Listen for new messages while a chat is on screen. Returns a function that stops listening. */
export function listen(code: string, me: Me, onNew: (m: Msg[]) => void, onState: (live: boolean) => void): () => void {
  let es: EventSource | null = null;
  let stopped = false;
  const open = async () => {
    if (stopped) return;
    try {
      onNew(await poll(code, me, true));
    } catch {
      onState(false);
    }
    const { topic } = await roomKeys(code);
    const room = (await getRooms()).find((r) => r.code === code);
    if (stopped) return;
    es?.close();
    es = new EventSource(`${RELAY}/${topic}/sse${room?.lastId ? `?since=${room.lastId}` : ''}`);
    es.onopen = () => onState(true);
    es.onerror = () => onState(false);
    es.onmessage = async (ev) => {
      try {
        const e = JSON.parse(ev.data) as RelayEvent;
        if (e.event !== 'message') return;
        const m = await unlock(code, e.message ?? '');
        const fresh = await store(code, m ? [m] : [], e.id, me, true);
        if (fresh.length) onNew(fresh);
      } catch {
        /* ignore a bad message */
      }
    };
  };
  // Phones pause the connection in the background: reconnect when the app comes back.
  const onVisible = () => {
    if (document.visibilityState === 'visible') open();
    else es?.close();
  };
  document.addEventListener('visibilitychange', onVisible);
  open();
  return () => {
    stopped = true;
    es?.close();
    document.removeEventListener('visibilitychange', onVisible);
  };
}
