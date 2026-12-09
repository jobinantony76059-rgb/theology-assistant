// Private chat between two people who share a code.
// Messages are locked (AES-GCM) with a key made from the code, then passed through a free public relay
// (ntfy.sh). The relay only sees scrambled text and a channel name made from the code, never the code itself.
// The relay keeps a message for about 12 hours (photos, files and voice for about 3 hours);
// each device keeps its own copy of the chat history, tasks and files.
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
  kind?: 'msg' | 'hello' | 'task' | 'task-update' | 'task-delete' | 'file' | 'voice' | 'call' | 'signal' | 'react';
  /** A reaction (👍 ❤️ …) to another message; an empty emoji takes it back. */
  react?: { msgId: string; emoji: string };
  /** A task (to-do) given in the chat. */
  task?: { id: string; title: string; note?: string; due?: string };
  /** Ticking a task done / not done. */
  update?: { taskId: string; done: boolean };
  /** A photo, video, voice message or document. */
  file?: FileMeta;
}
export interface FileMeta {
  name: string;
  mime: string;
  size: number;
  /** Length of a voice message in seconds. */
  dur?: number;
  /** Where the locked file waits on the relay (filled in when it arrives). */
  url?: string;
  /** Could not be downloaded in time. */
  missing?: boolean;
}
export interface Task {
  id: string;
  title: string;
  note?: string;
  due?: string;
  by: string;
  byMe: boolean;
  ts: number;
  done: boolean;
  doneBy?: string;
}
/** Largest file the free relay accepts. */
export const MAX_FILE = 14.5 * 1024 * 1024;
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
async function lockBytes(code: string, data: ArrayBuffer): Promise<Uint8Array> {
  const { key } = await roomKeys(code);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  const all = new Uint8Array(12 + ct.length);
  all.set(iv);
  all.set(ct, 12);
  return all;
}
async function unlockBytes(code: string, all: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
  const { key } = await roomKeys(code);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, key, all.subarray(12));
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
const fileKey = (id: string) => `ta-chat-file:${id}`;
export const getFile = (id: string) => get<Blob>(fileKey(id));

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
  const msgs = await getMessages(code);
  await Promise.all(msgs.filter((m) => m.file).map((m) => del(fileKey(m.id))));
  await saveRooms((await getRooms()).filter((r) => r.code !== code));
  await del(msgsKey(code));
}

/** The tasks of a chat, worked out from its messages (newest state wins). */
export function tasksOf(msgs: Msg[], me: Me): Task[] {
  const map = new Map<string, Task>();
  for (const m of [...msgs].sort((a, b) => a.ts - b.ts)) {
    if (m.kind === 'task' && m.task) {
      map.set(m.task.id, { ...m.task, by: m.name, byMe: m.from === me.device, ts: m.ts, done: false });
    } else if (m.kind === 'task-update' && m.update) {
      const t = map.get(m.update.taskId);
      if (t) {
        t.done = m.update.done;
        t.doneBy = m.update.done ? m.name : undefined;
      }
    } else if (m.kind === 'task-delete' && m.update) {
      map.delete(m.update.taskId);
    }
  }
  return [...map.values()];
}

/** One line describing a message (for the chat list and alerts). */
export function preview(m: Msg): string {
  if (m.kind === 'task') return `New task: ${m.task?.title ?? ''}`;
  if (m.kind === 'voice') return '🎤 Voice message';
  if (m.kind === 'call') return '📞 ' + m.text;
  if (m.kind === 'file' && m.file) {
    const what = m.file.mime.startsWith('image/') ? '📷 Photo' : m.file.mime.startsWith('video/') ? '🎬 Video' : `📎 ${m.file.name}`;
    return m.text ? `${what}: ${m.text}` : what;
  }
  return m.text;
}
const quiet = (m: Msg) => m.kind === 'hello' || m.kind === 'task-update' || m.kind === 'task-delete' || m.kind === 'react';

/** Save new messages; returns the ones not seen before. */
async function store(code: string, incoming: Msg[], lastId: string | undefined, me: Me, viewing: boolean): Promise<Msg[]> {
  const list = await getMessages(code);
  const seen = new Set(list.map((m) => m.id));
  const fresh = incoming.filter((m) => !seen.has(m.id));
  if (fresh.length) {
    list.push(...fresh);
    list.sort((a, b) => a.ts - b.ts);
    const keep = list.length > 4000 ? list.filter((m, i) => i >= list.length - 4000 || m.kind?.startsWith('task')) : list;
    await set(msgsKey(code), keep);
  }
  await updateRoom(code, (r) => {
    if (lastId) r.lastId = lastId;
    for (const m of fresh) {
      const n = m.name.trim();
      if (n && !r.names.some((x) => x.toLowerCase() === n.toLowerCase())) r.names.push(n);
      if (!quiet(m)) {
        r.lastText = (m.from === me.device ? 'You: ' : '') + preview(m).slice(0, 80);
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

/** React to a message (or take the reaction back with an empty emoji). Older apps show the text instead. */
export async function sendReact(code: string, me: Me, msgId: string, emoji: string, about: string): Promise<Msg> {
  const text = emoji ? `${emoji} reacted to “${about.slice(0, 40)}”` : 'removed a reaction';
  const m: Msg = { id: crypto.randomUUID(), from: me.device, name: me.name, text, ts: Date.now(), kind: 'react', react: { msgId, emoji } };
  await post(code, m);
  await store(code, [m], undefined, me, true);
  return m;
}

/** Reactions per message: message id → (device → emoji), latest wins. */
export function reactionsOf(msgs: Msg[]): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const m of msgs) {
    if (m.kind !== 'react' || !m.react) continue;
    const per = out.get(m.react.msgId) ?? new Map<string, string>();
    if (m.react.emoji) per.set(m.from, m.react.emoji);
    else per.delete(m.from);
    out.set(m.react.msgId, per);
  }
  return out;
}

/** Send a task, a tick, or a removal. */
export async function sendTask(code: string, me: Me, kind: 'task' | 'task-update' | 'task-delete', data: Partial<Msg>): Promise<Msg> {
  const m: Msg = { id: crypto.randomUUID(), from: me.device, name: me.name, text: '', ts: Date.now(), kind, ...data };
  await post(code, m);
  await store(code, [m], undefined, me, true);
  return m;
}

/** Send a photo, video, document or voice message. The file is locked before it leaves the device. */
export async function sendFile(code: string, me: Me, blob: Blob, meta: FileMeta, caption = '', kind: 'file' | 'voice' = 'file'): Promise<Msg> {
  if (blob.size > MAX_FILE) throw new Error(`This file is too big (${(blob.size / 1048576).toFixed(1)} MB). The limit is 14 MB.`);
  const { topic } = await roomKeys(code);
  const m: Msg = { id: crypto.randomUUID(), from: me.device, name: me.name, text: caption, ts: Date.now(), kind, file: { ...meta, size: blob.size } };
  const body = await lockBytes(code, await blob.arrayBuffer());
  const q = new URLSearchParams({ filename: 'locked.bin', message: await lock(code, m) });
  const res = await fetch(`${RELAY}/${topic}?${q}`, { method: 'PUT', body: body as BodyInit });
  if (!res.ok) throw new Error(res.status === 413 ? 'This file is too big for the free relay.' : res.status === 429 ? 'Too many files today, please try later.' : `Relay error ${res.status}`);
  await set(fileKey(m.id), blob);
  await store(code, [m], undefined, me, true);
  return m;
}

/** Fetch and unlock a file that arrived (photos, voice…), and keep it on this device. */
async function fetchFile(code: string, m: Msg) {
  if (!m.file?.url || (await get(fileKey(m.id)))) return;
  try {
    const res = await fetch(m.file.url);
    if (!res.ok) throw new Error(String(res.status));
    const data = await unlockBytes(code, new Uint8Array(await res.arrayBuffer()));
    await set(fileKey(m.id), new Blob([data], { type: m.file.mime }));
  } catch {
    m.file.missing = true;
  }
}

interface RelayEvent {
  id: string;
  event: string;
  message?: string;
  attachment?: { url: string };
}

/** Unlock a relay event into a message (and download its file, if any). */
async function fromEvent(code: string, e: RelayEvent): Promise<Msg | null> {
  const m = await unlock(code, e.message ?? '');
  if (m?.file && e.attachment?.url) {
    m.file.url = e.attachment.url;
    await fetchFile(code, m);
  }
  return m;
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
  const known = new Set((await getMessages(code)).map((m) => m.id));
  const msgs: Msg[] = [];
  for (const e of events) {
    const m = await unlock(code, e.message ?? '');
    if (!m) continue;
    if (!known.has(m.id) && m.file && e.attachment?.url) {
      m.file.url = e.attachment.url;
      await fetchFile(code, m);
    }
    msgs.push(m);
  }
  return store(code, msgs, events.at(-1)?.id, me, viewing);
}

/** Check every chat once (when the app opens and every minute). Returns the unread total and new messages from others. */
export async function pollAll(me: Me): Promise<{ unread: number; fresh: { room: Room; msg: Msg }[] }> {
  const rooms = await getRooms();
  const fresh: { room: Room; msg: Msg }[] = [];
  await Promise.allSettled(
    rooms.map(async (r) => {
      for (const msg of await poll(r.code, me, false)) if (msg.from !== me.device && !quiet(msg)) fresh.push({ room: r, msg });
    }),
  );
  return { unread: (await getRooms()).reduce((n, r) => n + r.unread, 0), fresh };
}

/** Everything the phone's background checker needs: chats to watch and tasks due soon. */
export async function watchData(me: Me) {
  const rooms = await getRooms();
  const list = await Promise.all(rooms.map(async (r) => ({ code: r.code, label: r.label, lastId: r.lastId ?? '', topic: (await roomKeys(r.code)).topic })));
  const tasks: { title: string; due: string }[] = [];
  for (const r of rooms) for (const t of tasksOf(await getMessages(r.code), me)) if (!t.done && t.due) tasks.push({ title: t.title, due: t.due });
  return { device: me.device, rooms: list, tasks };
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
        const m = await fromEvent(code, e);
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

// ---------------- Voice-call signals ----------------
// Call set-up messages go to a separate topic, so they never appear in the chat history or wake the phone.
// They are locked with the room key like every message; the call audio itself goes directly between the devices.
const callTopic = async (code: string) => (await roomKeys(code)).topic + 'c';

export async function sendSignal(code: string, me: Me, data: Record<string, unknown>) {
  const m: Msg = { id: crypto.randomUUID(), from: me.device, name: me.name, text: JSON.stringify(data), ts: Date.now(), kind: 'signal' };
  const res = await fetch(`${RELAY}/${await callTopic(code)}`, { method: 'POST', body: await lock(code, m) });
  if (!res.ok) throw new Error(`Relay error ${res.status}`);
}

/** Listen for call signals in every chat while the app is open. Returns a function that stops listening. */
export function listenSignals(me: Me, onSignal: (code: string, m: Msg, data: Record<string, unknown>) => void): { stop: () => void; refresh: () => void } {
  let es: EventSource | null = null;
  let stopped = false;
  let current = '';
  const seen = new Set<string>();
  const open = async (force = false) => {
    if (stopped) return;
    const rooms = await getRooms();
    const topics = await Promise.all(rooms.map(async (r) => [await callTopic(r.code), r.code] as const));
    const key = topics.map((t) => t[0]).join(',');
    if (!force && key === current && es && es.readyState !== EventSource.CLOSED) return;
    es?.close();
    es = null;
    current = key;
    if (!topics.length || document.visibilityState !== 'visible') return;
    const byTopic = new Map(topics);
    es = new EventSource(`${RELAY}/${key}/sse?since=40s`);
    es.onmessage = async (ev) => {
      try {
        const e = JSON.parse(ev.data) as RelayEvent & { topic?: string };
        if (e.event !== 'message' || seen.has(e.id)) return;
        seen.add(e.id);
        const code = byTopic.get(e.topic ?? '');
        if (!code) return;
        const m = await unlock(code, e.message ?? '');
        if (!m || m.kind !== 'signal' || m.from === me.device || Date.now() - m.ts > 45_000) return;
        onSignal(code, m, JSON.parse(m.text));
      } catch {
        /* ignore */
      }
    };
  };
  const onVisible = () => (document.visibilityState === 'visible' ? open(true) : (es?.close(), (es = null)));
  document.addEventListener('visibilitychange', onVisible);
  open();
  return {
    stop: () => {
      stopped = true;
      es?.close();
      document.removeEventListener('visibilitychange', onVisible);
    },
    refresh: () => void open(),
  };
}

/** Add a line like "Voice call · 3:12" to the chat history (sent like a message, so both sides see it). */
export async function logCall(code: string, me: Me, text: string) {
  return send(code, me, text, 'call');
}
