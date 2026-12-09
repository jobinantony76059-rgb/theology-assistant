// The private chat screens: the list of chats (with tasks due soon), making or joining a code,
// and one conversation with two tabs: Chat (messages, photos, videos, files, voice) and Tasks (to-do list with due dates).
// Used inside Theo AI (Private chat) and on its own page (chat.html) for teachers and guides.
import { canCall, startCall, watchCalls } from './call';
import { icons } from '../icons';
import { askNotify } from '../native';
import {
  addRoom, getFile, getMe, getMessages, getRooms, inviteLink, listen, MAX_FILE, newCode, normCode, prettyCode, removeRoom,
  preview, reactionsOf, saveMe, send, sendFile, sendReact, sendTask, tasksOf, updateRoom, type Me, type Msg, type Room, type Task,
} from './chat';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode) => root.querySelector(sel) as T;
const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const when = (ts: number) =>
  new Date().toDateString() === new Date(ts).toDateString()
    ? time(ts)
    : new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short' });
const format = (t: string) =>
  esc(t)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/\n/g, '<br>');
const mb = (n: number) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const secs = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---- dates for tasks ----
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayKey = () => dayKey(new Date());
const addDays = (n: number) => dayKey(new Date(Date.now() + n * 86400000));
const dueLabel = (due?: string) => {
  if (!due) return 'No date';
  if (due === todayKey()) return 'Today';
  if (due === addDays(1)) return 'Tomorrow';
  const d = new Date(due + 'T12:00:00');
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};
const dueClass = (t: Task) => (t.done ? 'done' : !t.due ? '' : t.due < todayKey() ? 'late' : t.due <= addDays(2) ? 'soon' : '');

export interface ChatViewOptions {
  defaultName: string;
  onUnread?: (n: number) => void;
  share?: (text: string, link: string) => Promise<boolean>;
  openCode?: string;
}

let stopListening: (() => void) | null = null;
let stopRecording: ((send: boolean) => void) | null = null;
const urls: string[] = [];
const freeUrls = () => urls.splice(0).forEach((u) => URL.revokeObjectURL(u));

export async function chatView(body: HTMLElement, opts: ChatViewOptions) {
  leaveChat();
  const me = await getMe(opts.defaultName);
  if (opts.openCode) {
    const code = opts.openCode;
    opts.openCode = undefined;
    if (!me.name.trim()) return askName(body, me, opts, code);
    const r = (await getRooms()).find((x) => x.code === code) ?? (await joinRoom(code, '', me));
    return room(body, r, me, opts);
  }
  return list(body, me, opts);
}

/** Stop listening (when the chat screen is closed). */
export function leaveChat() {
  stopListening?.();
  stopListening = null;
  stopRecording?.(false);
  freeUrls();
}

const peerName = (r: Room, me: Me) => r.names.find((n) => n.toLowerCase() !== me.name.trim().toLowerCase()) ?? '';
const roomTitle = (r: Room, me: Me) => r.label || peerName(r, me) || 'Waiting for the other person';
const initial = (s: string) => (s.replace(/^(br|fr|dr|rev|sr|prof)\.?\s+/i, '').trim().charAt(0) || '?').toUpperCase();

// ---------------- List of chats ----------------
async function list(body: HTMLElement, me: Me, opts: ChatViewOptions) {
  leaveChat();
  const rooms = (await getRooms()).sort((a, b) => (b.lastTs ?? b.created) - (a.lastTs ?? a.created));
  opts.onUnread?.(rooms.reduce((n, r) => n + r.unread, 0));
  // Tasks due in the next two weeks (or late), from every chat.
  const due: { t: Task; r: Room }[] = [];
  for (const r of rooms)
    for (const t of tasksOf(await getMessages(r.code), me)) if (!t.done && t.due && t.due <= addDays(14)) due.push({ t, r });
  due.sort((a, b) => a.t.due!.localeCompare(b.t.due!));

  body.innerHTML = `
    <div class="pc">
      ${
        due.length
          ? `<section class="pc-due"><h3 class="pc-h">${icons.check} Due soon</h3>
          ${due
            .slice(0, 6)
            .map(
              ({ t, r }) => `<button class="pc-due-row ${dueClass(t)}" data-code="${r.code}" data-tab="tasks">
              <span class="pc-due-date">${esc(dueLabel(t.due))}</span>
              <span class="pc-due-txt"><b>${esc(t.title)}</b><span class="small muted">${esc(roomTitle(r, me))}</span></span></button>`,
            )
            .join('')}</section>`
          : ''
      }
      <div class="pc-list">
        ${
          rooms.length
            ? rooms
                .map(
                  (r) => `<button class="pc-item" data-code="${r.code}">
                <span class="pc-avatar">${esc(initial(roomTitle(r, me)))}</span>
                <span class="pc-item-txt"><b>${esc(roomTitle(r, me))}</b>
                  <span class="small muted">${esc(r.lastText ?? 'Code ' + prettyCode(r.code))}</span></span>
                <span class="pc-item-end">${r.lastTs ? `<span class="small muted">${when(r.lastTs)}</span>` : ''}
                ${r.unread ? `<span class="pc-badge" aria-label="${r.unread} new">${r.unread}</span>` : ''}</span>
              </button>`,
                )
                .join('')
            : `<div class="pc-empty-home"><span class="pc-hero">${icons.chat}</span>
                <p><b>Connect with your guide</b></p>
                <p class="small muted">Make a code and send it to your teacher or thesis guide, or enter a code someone gave you. You can chat, share files and voice notes, and keep a shared to-do list with due dates.</p></div>`
        }
      </div>
      <div class="pc-start">
        <button class="btn primary" type="button" id="pc-new">${icons.plus} New chat code</button>
        <form class="pc-join" id="pc-join">
          <input id="pc-code" placeholder="Have a code? e.g. ABCD-EFGH-JKLM-NPQR" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Chat code" />
          <button class="btn" type="submit">Join</button>
        </form>
        <p class="small bad" id="pc-err" role="alert"></p>
      </div>
      <label class="field">Your name in chats
        <input id="pc-name" value="${esc(me.name)}" placeholder="e.g. Br. Sonu CMI" maxlength="60" /></label>
      <details class="pc-help"><summary class="small">How private chat works</summary>
        <ul class="small muted">
          <li>Each chat is for <b>two people</b> only. Make a new code for each person.</li>
          <li>Messages, files and voice notes are locked with the code, so only the two of you can read them.</li>
          <li>The other person can use Theo AI, or just open the invite link in any browser.</li>
          <li>The <b>Tasks</b> tab is a shared to-do list: either of you can add a task with a due date and tick it done. The phone app reminds you the day before.</li>
          <li>Text messages wait about 12 hours for the other person; photos, videos, files and voice notes about 3 hours (up to 14 MB each). Once opened, everything stays on the device.</li>
          <li>The phone app checks for new messages about every 15 minutes, even when closed.</li>
        </ul>
      </details>
    </div>`;
  const nameIn = $<HTMLInputElement>('#pc-name', body);
  nameIn.onchange = async () => {
    me.name = nameIn.value.trim();
    await saveMe(me);
  };
  const err = $('#pc-err', body);
  const needName = () => {
    if (me.name.trim()) return false;
    err.textContent = 'Please type your name below first, so the other person knows who you are.';
    nameIn.focus();
    return true;
  };
  $<HTMLButtonElement>('#pc-new', body).onclick = async () => {
    if (needName()) return;
    const label = prompt('Who is this chat with? (e.g. Fr. Thomas, Dr. Mary)')?.trim();
    if (label === undefined) return;
    askNotify();
    room(body, await addRoom(newCode(), label), me, opts, { isNew: true });
  };
  $<HTMLFormElement>('#pc-join', body).onsubmit = async (e) => {
    e.preventDefault();
    if (needName()) return;
    const code = normCode($<HTMLInputElement>('#pc-code', body).value);
    if (!code) {
      err.textContent = 'That code does not look right. It has 16 letters and numbers, like ABCD-EFGH-JKLM-NPQR.';
      return;
    }
    askNotify();
    const r = (await getRooms()).find((x) => x.code === code) ?? (await joinRoom(code, '', me));
    room(body, r, me, opts);
  };
  body.querySelectorAll<HTMLButtonElement>('button[data-code]').forEach(
    (b) =>
      (b.onclick = async () => {
        const r = (await getRooms()).find((x) => x.code === b.dataset.code);
        if (r) room(body, r, me, opts, { tab: b.dataset.tab === 'tasks' ? 'tasks' : 'chat' });
      }),
  );
}

async function joinRoom(code: string, label: string, me: Me) {
  const r = await addRoom(code, label);
  send(code, me, 'joined the chat', 'hello').catch(() => {});
  return r;
}

function askName(body: HTMLElement, me: Me, opts: ChatViewOptions, code: string) {
  body.innerHTML = `<form class="pc pc-welcome" id="pc-hello">
      <span class="pc-hero">${icons.chat}</span>
      <h2>You were invited to a private chat</h2>
      <p class="muted small">Type your name so the other person knows who you are. You can chat, share files and voice notes, and give tasks with due dates.</p>
      <label class="field">Your name<input id="pc-n" required maxlength="60" placeholder="e.g. Fr. Thomas Kalam" /></label>
      <button class="btn primary wide" type="submit">Open the chat</button>
    </form>`;
  $<HTMLInputElement>('#pc-n', body).focus();
  $<HTMLFormElement>('#pc-hello', body).onsubmit = async (e) => {
    e.preventDefault();
    me.name = $<HTMLInputElement>('#pc-n', body).value.trim();
    if (!me.name) return;
    await saveMe(me);
    askNotify();
    chatView(body, { ...opts, openCode: code });
  };
}

// ---------------- One conversation ----------------
async function room(body: HTMLElement, r: Room, me: Me, opts: ChatViewOptions, o: { isNew?: boolean; tab?: 'chat' | 'tasks' } = {}) {
  leaveChat();
  await updateRoom(r.code, (x) => (x.unread = 0));
  body.innerHTML = `
    <div class="pc pc-room pc-full">
      <div class="pc-head">
        <button class="icon-btn" type="button" id="pc-back" aria-label="All chats">${icons.back}</button>
        <span class="pc-avatar" id="pc-av">${esc(initial(roomTitle(r, me)))}</span>
        <div class="pc-head-txt"><b id="pc-title">${esc(roomTitle(r, me))}</b>
          <span class="small muted" id="pc-state">Connecting…</span></div>
        ${canCall() ? `<button class="icon-btn" type="button" id="pc-call" aria-label="Voice call">${icons.phone}</button>` : ''}
        <button class="icon-btn" type="button" id="pc-invite" aria-label="Share the code">${icons.share}</button>
        <button class="icon-btn" type="button" id="pc-more" aria-label="Chat options" aria-expanded="false">${icons.settings}</button>
      </div>
      <div class="pc-opts" id="pc-opts" hidden>
        <p class="small muted">Code: <b class="pc-code">${prettyCode(r.code)}</b></p>
        <div class="add-btns">
          <button class="btn sm" type="button" id="pc-copy">${icons.copy} Copy code</button>
          <button class="btn sm" type="button" id="pc-rename">${icons.newChat} Rename</button>
          <button class="btn sm" type="button" id="pc-del">${icons.trash} Delete chat</button>
        </div>
      </div>
      <div class="pc-tabs" role="tablist">
        <button role="tab" type="button" data-tab="chat" aria-selected="true">${icons.chat} Chat</button>
        <button role="tab" type="button" data-tab="tasks" aria-selected="false">${icons.check} Tasks <span class="pc-count" id="pc-tcount"></span></button>
      </div>
      <div class="pc-warn" id="pc-warn" hidden></div>

      <div class="pc-pane" id="pane-chat">
        ${
          o.isNew
            ? `<div class="pc-invite-card" id="pc-card">
            <p><b>Your chat code</b></p>
            <p class="pc-code big">${prettyCode(r.code)}</p>
            <p class="small muted">Send this code (or the invite link) privately to <b>${esc(r.label || 'the other person')}</b>. They can open the link in any browser, or enter the code in Theo AI.</p>
            <div class="add-btns"><button class="btn sm primary" type="button" data-share>${icons.share} Send invite</button>
            <button class="btn sm" type="button" data-copy>${icons.copy} Copy code</button></div>
          </div>`
            : ''
        }
        <div class="pc-msgs" id="pc-msgs" aria-live="polite"></div>
        <div class="pc-attach" id="pc-attach" hidden>
          <label class="pc-att"><span class="pc-att-ico">${icons.image}</span>Photo / video<input type="file" accept="image/*,video/*" multiple hidden data-pick /></label>
          <label class="pc-att"><span class="pc-att-ico">${icons.camera}</span>Camera<input type="file" accept="image/*" capture="environment" hidden data-pick /></label>
          <label class="pc-att"><span class="pc-att-ico">${icons.file}</span>Document<input type="file" multiple hidden data-pick /></label>
          <button class="pc-att" type="button" id="pc-add-task"><span class="pc-att-ico">${icons.check}</span>Task</button>
        </div>
        <div class="pc-rec" id="pc-rec" hidden>
          <span class="pc-rec-dot"></span><span id="pc-rec-time">0:00</span><span class="small muted pc-rec-label">Recording…</span>
          <button class="btn sm" type="button" id="pc-rec-cancel">Cancel</button>
          <button class="send" type="button" id="pc-rec-send" aria-label="Send voice message">${icons.arrowUp}</button>
        </div>
        <form class="pc-compose" id="pc-form">
          <button class="icon-btn pc-plus" type="button" id="pc-plus" aria-label="Attach a photo, file or task" aria-expanded="false">${icons.plus}</button>
          <textarea id="pc-text" rows="1" placeholder="Message" aria-label="Message" maxlength="12000"></textarea>
          <button class="send pc-mic" type="button" id="pc-mic" aria-label="Record a voice message">${icons.mic}</button>
          <button class="send" type="submit" id="pc-send" aria-label="Send" hidden>${icons.arrowUp}</button>
        </form>
      </div>

      <div class="pc-pane" id="pane-tasks" hidden>
        <form class="pc-task-form" id="pc-task-form">
          <input id="t-title" required maxlength="160" placeholder="New task, e.g. Submit Chapter 2 draft" aria-label="Task" />
          <div class="pc-task-row">
            <label class="field">Due date<input type="date" id="t-due" /></label>
            <div class="pc-quick" aria-label="Quick dates">
              <button type="button" data-days="1">Tomorrow</button><button type="button" data-days="7">1 week</button><button type="button" data-days="30">1 month</button>
            </div>
          </div>
          <textarea id="t-note" rows="2" maxlength="1500" placeholder="Details (optional): pages, sources, word count…" aria-label="Task details"></textarea>
          <button class="btn primary" type="submit">${icons.plus} Add task</button>
        </form>
        <div class="pc-tasks" id="pc-tasks"></div>
      </div>
      <p class="small bad" id="pc-err" role="alert"></p>
    </div>`;

  const msgsEl = $('#pc-msgs', body);
  const state = $('#pc-state', body);
  const errEl = $('#pc-err', body);
  const warn = $('#pc-warn', body);
  const shown = new Set<string>();
  let lastDay = '';
  // Stay at the newest message while pictures load, unless he scrolled up to read.
  let stick = true;
  msgsEl.addEventListener('scroll', () => (stick = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 80), { passive: true });
  const toBottom = () => stick && (msgsEl.scrollTop = msgsEl.scrollHeight);
  let all: Msg[] = await getMessages(r.code);
  const showError = (t: string) => {
    errEl.textContent = t;
    if (t) setTimeout(() => errEl.textContent === t && (errEl.textContent = ''), 8000);
  };

  // ---- tabs ----
  const tabs = body.querySelectorAll<HTMLButtonElement>('.pc-tabs [role=tab]');
  const setTab = (t: 'chat' | 'tasks') => {
    tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    $('#pane-chat', body).hidden = t !== 'chat';
    $('#pane-tasks', body).hidden = t !== 'tasks';
    if (t === 'chat') msgsEl.scrollTop = msgsEl.scrollHeight;
  };
  tabs.forEach((b) => (b.onclick = () => setTab(b.dataset.tab as 'chat' | 'tasks')));

  // ---- messages ----
  const fileHtml = (m: Msg) => {
    const f = m.file!;
    const box = `<div class="pc-file-box${m.kind === 'voice' ? ' voice' : ''}" data-file="${m.id}" data-mime="${esc(f.mime)}">`;
    if (m.kind === 'voice')
      return `${box}<button type="button" class="pc-play" aria-label="Play voice message">${icons.play}</button>
        <span class="pc-wave"><span></span></span><span class="small pc-dur">${secs(f.dur ?? 0)}</span></div>`;
    if (f.mime.startsWith('image/')) return `${box}<div class="pc-img-wait small muted">Loading photo…</div></div>`;
    if (f.mime.startsWith('video/')) return `${box}<div class="pc-img-wait small muted">Loading video…</div></div>`;
    return `${box}<span class="pc-doc-ico">${icons.file}</span><span class="pc-doc-txt"><b>${esc(f.name)}</b><span class="small">${mb(f.size)}</span></span>
      <button type="button" class="pc-doc-open" aria-label="Open ${esc(f.name)}">${icons.download}</button></div>`;
  };
  const taskCard = (m: Msg) => {
    const t = tasksOf(all, me).find((x) => x.id === m.task!.id);
    return `<div class="pc-taskcard ${t ? dueClass(t) : 'gone'}">
      <div class="pc-taskcard-top">${icons.check}<span>${m.from === me.device ? 'You gave a task' : `${esc(m.name)} gave a task`}</span></div>
      <b class="${t?.done ? 'struck' : ''}">${esc(m.task!.title)}</b>
      ${m.task!.note ? `<span class="small">${format(m.task!.note)}</span>` : ''}
      <span class="pc-taskcard-due">${!t ? 'Removed' : t.done ? `Done${t.doneBy ? ' · ' + esc(t.doneBy) : ''}` : 'Due ' + esc(dueLabel(m.task!.due))}</span>
    </div>`;
  };
  const bubble = (m: Msg) => {
    const day = new Date(m.ts).toDateString();
    const sep = day !== lastDay ? `<div class="pc-day">${new Date(m.ts).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</div>` : '';
    lastDay = day;
    const who = m.from === me.device ? 'You' : esc(m.name);
    if (m.kind === 'hello') return `${sep}<div class="pc-sys">${who} joined the chat · ${time(m.ts)}</div>`;
    if (m.kind === 'call') return `${sep}<div class="pc-sys pc-calllog">${icons.phone} ${esc(m.text)} · ${time(m.ts)}</div>`;
    if (m.kind === 'task-update' || m.kind === 'task-delete') {
      const t = all.find((x) => x.task?.id === m.update?.taskId)?.task;
      const what = m.kind === 'task-delete' ? 'removed the task' : m.update?.done ? 'finished' : 'reopened';
      return `${sep}<div class="pc-sys">${who} ${what} “${esc(t?.title ?? 'a task')}” · ${time(m.ts)}</div>`;
    }
    const mine = m.from === me.device;
    const inner =
      m.kind === 'task' && m.task ? taskCard(m) : m.file ? fileHtml(m) + (m.text ? `<div class="pc-cap">${format(m.text)}</div>` : '') : format(m.text);
    const media = !!m.file && (m.file.mime.startsWith('image/') || m.file.mime.startsWith('video/'));
    return `${sep}<div class="pc-msg ${mine ? 'mine' : 'theirs'}" data-id="${m.id}">
      ${mine ? '' : `<span class="pc-who">${esc(m.name)}</span>`}
      <div class="pc-bubble${m.kind === 'task' ? ' is-task' : ''}${media ? ' is-media' : ''}">${inner}</div>
      <div class="pc-reacts" data-for="${m.id}">${reactHtml(m.id)}</div>
      <span class="pc-time">${time(m.ts)}</span></div>`;
  };

  /** Put the real picture / video / player into a message once its file is on this device. */
  const fillFiles = async (root: ParentNode) => {
    for (const box of root.querySelectorAll<HTMLElement>('[data-file]:not([data-ready])')) {
      box.dataset.ready = '1';
      const m = all.find((x) => x.id === box.dataset.file);
      const blob = await getFile(box.dataset.file!);
      const mime = box.dataset.mime ?? '';
      if (!blob) {
        const missing = 'Not available: it was not opened within 3 hours. Ask for it to be sent again.';
        const wait = box.querySelector('.pc-img-wait');
        if (wait) wait.textContent = missing;
        else box.insertAdjacentHTML('beforeend', `<span class="small muted pc-missing">${missing}</span>`);
        box.classList.add('missing');
        continue;
      }
      const url = URL.createObjectURL(blob);
      urls.push(url);
      if (m?.kind === 'voice') {
        const audio = new Audio(url);
        const play = $<HTMLButtonElement>('.pc-play', box);
        const bar = $<HTMLElement>('.pc-wave span', box);
        const dur = $<HTMLElement>('.pc-dur', box);
        play.onclick = () => (audio.paused ? audio.play() : audio.pause());
        audio.onplay = () => (play.innerHTML = icons.pause);
        audio.onpause = audio.onended = () => (play.innerHTML = icons.play);
        audio.ontimeupdate = () => {
          const d = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : m.file?.dur || 1;
          bar.style.width = `${Math.min(100, (audio.currentTime / d) * 100)}%`;
          dur.textContent = secs(audio.currentTime);
        };
      } else if (mime.startsWith('image/')) {
        box.innerHTML = `<img src="${url}" alt="${esc(m?.text || 'Photo')}" />`;
        box.querySelector('img')!.onload = toBottom;
        box.querySelector('img')!.onclick = () => lightbox(url, mime, m?.file?.name ?? 'photo.jpg');
      } else if (mime.startsWith('video/')) {
        box.innerHTML = `<video src="${url}" controls playsinline preload="metadata"></video>`;
        box.querySelector('video')!.onloadedmetadata = toBottom;
      } else {
        $<HTMLButtonElement>('.pc-doc-open', box).onclick = () => saveBlob(blob, m?.file?.name ?? 'file');
      }
    }
  };

  // ---- reactions ----
  const EMOJI = ['👍', '❤️', '🙏', '😂', '😮', '😢'];
  let reacts = reactionsOf(all);
  function reactHtml(id: string) {
    const per = reacts.get(id);
    if (!per?.size) return '';
    const count = new Map<string, number>();
    for (const e of per.values()) count.set(e, (count.get(e) ?? 0) + 1);
    const mineE = per.get(me.device);
    return [...count]
      .map(([e, n]) => `<button type="button" class="pc-react${e === mineE ? ' me' : ''}" data-emoji="${e}" aria-label="${e} ${n}${e === mineE ? ', yours: tap to remove' : ''}">${e}${n > 1 ? ` <span>${n}</span>` : ''}</button>`)
      .join('');
  }
  const paintReacts = (id: string) => {
    const el = msgsEl.querySelector<HTMLElement>(`.pc-reacts[data-for="${id}"]`);
    if (el) el.innerHTML = reactHtml(id);
  };
  const react = async (id: string, emoji: string) => {
    const target = all.find((x) => x.id === id);
    if (!target) return;
    const mineNow = reacts.get(id)?.get(me.device);
    const e = mineNow === emoji ? '' : emoji;
    try {
      const m = await sendReact(r.code, me, id, e, target.text || preview(target));
      all.push(m);
      shown.add(m.id);
      reacts = reactionsOf(all);
      paintReacts(id);
    } catch (err: any) {
      showError(String(err?.message ?? err));
    }
  };
  const closePicker = () => body.querySelector('.pc-picker')?.remove();
  msgsEl.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    const chip = t.closest<HTMLElement>('.pc-react');
    if (chip) {
      const id = chip.closest<HTMLElement>('.pc-reacts')!.dataset.for!;
      return react(id, chip.dataset.emoji!);
    }
    if (t.closest('button, a, img, video, audio, input, label, .pc-taskcard')) return;
    const msg = t.closest<HTMLElement>('.pc-msg');
    closePicker();
    if (!msg) return;
    const id = msg.dataset.id!;
    const pick = document.createElement('div');
    pick.className = 'pc-picker';
    pick.setAttribute('role', 'menu');
    pick.innerHTML = EMOJI.map((e) => `<button type="button" role="menuitem" data-e="${e}" aria-label="React ${e}">${e}</button>`).join('');
    msg.appendChild(pick);
    pick.onclick = (e2) => {
      e2.stopPropagation();
      const b = (e2.target as HTMLElement).closest<HTMLElement>('[data-e]');
      if (b) react(id, b.dataset.e!);
      closePicker();
    };
  });

  const renderAll = () => {
    lastDay = '';
    shown.clear();
    reacts = reactionsOf(all);
    const visible = all.filter((m) => m.kind === 'react' || m.kind === 'signal' ? false : m.kind !== undefined && m.kind !== 'msg' ? true : !!m.text);
    msgsEl.innerHTML = visible.length
      ? visible.map(bubble).join('')
      : `<p class="small muted center pc-empty">No messages yet. Say hello, share a file, or give a task.</p>`;
    visible.forEach((m) => shown.add(m.id));
    stick = true;
    msgsEl.scrollTop = msgsEl.scrollHeight;
    fillFiles(msgsEl);
  };
  const showNew = (ms: Msg[]) => {
    let fresh = ms.filter((m) => !shown.has(m.id)).sort((a, b) => a.ts - b.ts);
    const fr = fresh.filter((m) => m.kind === 'react' || m.kind === 'signal');
    if (fr.length) {
      fr.forEach((m) => shown.add(m.id));
      reacts = reactionsOf(all);
      fr.forEach((m) => m.react && paintReacts(m.react.msgId));
      fresh = fresh.filter((m) => !fr.includes(m));
    }
    if (!fresh.length) return;
    // A tick or removal changes earlier task cards: draw everything again.
    if (fresh.some((m) => m.kind === 'task-update' || m.kind === 'task-delete')) return renderAll();
    const nearBottom = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 160;
    msgsEl.querySelector('.pc-empty')?.remove();
    msgsEl.insertAdjacentHTML('beforeend', fresh.map(bubble).join(''));
    fresh.forEach((m) => shown.add(m.id));
    fillFiles(msgsEl);
    if (nearBottom || fresh.some((m) => m.from === me.device)) {
      stick = true;
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }
  };

  // ---- tasks tab ----
  const renderTasks = () => {
    const ts = tasksOf(all, me);
    const open = ts.filter((t) => !t.done);
    $('#pc-tcount', body).textContent = open.length ? String(open.length) : '';
    const today = todayKey();
    const groups: [string, Task[]][] = [
      ['Late', open.filter((t) => t.due && t.due < today)],
      ['This week', open.filter((t) => t.due && t.due >= today && t.due <= addDays(7))],
      ['This month', open.filter((t) => t.due && t.due > addDays(7) && t.due <= addDays(31))],
      ['Later', open.filter((t) => t.due && t.due > addDays(31))],
      ['No date', open.filter((t) => !t.due)],
      ['Done', ts.filter((t) => t.done)],
    ];
    const el = $('#pc-tasks', body);
    el.innerHTML = ts.length
      ? groups
          .filter(([, g]) => g.length)
          .map(
            ([name, g]) => `<section class="pc-tgroup"><h3 class="pc-h${name === 'Late' ? ' bad' : ''}">${name} <span class="small muted">${g.length}</span></h3>
            ${g
              .sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9') || a.ts - b.ts)
              .map(
                (t) => `<div class="pc-task ${dueClass(t)}" data-id="${t.id}">
                <button type="button" class="pc-tick" role="checkbox" aria-checked="${t.done}" aria-label="${t.done ? 'Mark not done' : 'Mark done'}: ${esc(t.title)}">${icons.check}</button>
                <div class="pc-task-txt"><b>${esc(t.title)}</b>
                  ${t.note ? `<span class="small">${format(t.note)}</span>` : ''}
                  <span class="small muted">${esc(dueLabel(t.due))} · from ${t.byMe ? 'you' : esc(t.by)}${t.done && t.doneBy ? ` · done by ${esc(t.doneBy)}` : ''}</span></div>
                <button type="button" class="icon-btn" data-remove aria-label="Remove task ${esc(t.title)}">${icons.trash}</button>
              </div>`,
              )
              .join('')}</section>`,
          )
          .join('')
      : `<p class="small muted center pc-tasks-empty">No tasks yet. A guide can give tasks with due dates here (for example “Read CCC 683–747 by Friday”), and both of you see them. Tap the circle to mark a task done.</p>`;
    el.querySelectorAll<HTMLElement>('.pc-task').forEach((row) => {
      const t = ts.find((x) => x.id === row.dataset.id)!;
      $<HTMLButtonElement>('.pc-tick', row).onclick = () => act(() => sendTask(r.code, me, 'task-update', { update: { taskId: t.id, done: !t.done } }));
      $<HTMLButtonElement>('[data-remove]', row).onclick = () => {
        if (confirm(`Remove the task “${t.title}” for both of you?`)) act(() => sendTask(r.code, me, 'task-delete', { update: { taskId: t.id, done: false } }));
      };
    });
  };
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      all = await getMessages(r.code);
      renderTasks();
      showNew(all);
      return true;
    } catch (err: any) {
      showError(`Not sent: ${err?.message ?? 'no internet'}. Please try again.`);
      return false;
    }
  };
  body.querySelectorAll<HTMLButtonElement>('[data-days]').forEach(
    (b) => (b.onclick = () => ($<HTMLInputElement>('#t-due', body).value = addDays(Number(b.dataset.days)))),
  );
  $<HTMLFormElement>('#pc-task-form', body).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    const title = $<HTMLInputElement>('#t-title', body).value.trim();
    if (!title) return;
    const due = $<HTMLInputElement>('#t-due', body).value || undefined;
    const note = $<HTMLTextAreaElement>('#t-note', body).value.trim() || undefined;
    if (await act(() => sendTask(r.code, me, 'task', { task: { id: crypto.randomUUID(), title, due, note } }))) f.reset();
  };

  const refreshHead = async () => {
    const fresh = (await getRooms()).find((x) => x.code === r.code);
    if (fresh) Object.assign(r, fresh);
    $('#pc-title', body).textContent = roomTitle(r, me);
    $('#pc-av', body).textContent = initial(roomTitle(r, me));
    const others = r.names.filter((n) => n.toLowerCase() !== me.name.trim().toLowerCase());
    warn.hidden = others.length < 2;
    warn.textContent = `Warning: more than one other person (${others.join(', ')}) has used this code. A chat is for two people only. If you did not share it with them, delete this chat and make a new code.`;
    if (others.length) body.querySelector('#pc-card')?.remove();
  };

  renderAll();
  renderTasks();
  refreshHead();
  setTab(o.tab ?? 'chat');

  stopListening = listen(
    r.code,
    me,
    async () => {
      all = await getMessages(r.code);
      showNew(all);
      renderTasks();
      refreshHead();
      await updateRoom(r.code, (x) => (x.unread = 0));
    },
    (live) => {
      state.textContent = live ? 'Private · locked with your code' : 'Offline · will retry';
      state.classList.toggle('bad', !live);
    },
  );

  // ---- compose: text ----
  const text = $<HTMLTextAreaElement>('#pc-text', body);
  const sendBtn = $<HTMLButtonElement>('#pc-send', body);
  const mic = $<HTMLButtonElement>('#pc-mic', body);
  const canRecord = typeof navigator.mediaDevices?.getUserMedia === 'function' && 'MediaRecorder' in window;
  const sync = () => {
    text.style.height = 'auto';
    text.style.height = Math.min(text.scrollHeight, 160) + 'px';
    const has = !!text.value.trim();
    sendBtn.hidden = !has && canRecord;
    mic.hidden = has || !canRecord;
  };
  text.oninput = sync;
  sync();
  text.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches) {
      e.preventDefault();
      $<HTMLFormElement>('#pc-form', body).requestSubmit();
    }
  };
  $<HTMLFormElement>('#pc-form', body).onsubmit = async (e) => {
    e.preventDefault();
    const t = text.value.trim();
    if (!t) return;
    text.value = '';
    sync();
    try {
      await send(r.code, me, t);
      all = await getMessages(r.code);
      showNew(all);
    } catch (err: any) {
      text.value = t;
      sync();
      showError(`Not sent: ${err?.message ?? 'no internet'}. Please try again.`);
    }
  };

  // ---- compose: attachments ----
  const attach = $('#pc-attach', body);
  const plus = $<HTMLButtonElement>('#pc-plus', body);
  const toggleAttach = (show: boolean = !!attach.hidden) => {
    attach.hidden = !show;
    plus.setAttribute('aria-expanded', String(show));
    plus.classList.toggle('open', show);
  };
  plus.onclick = () => toggleAttach();
  $<HTMLButtonElement>('#pc-add-task', body).onclick = () => {
    toggleAttach(false);
    setTab('tasks');
    $<HTMLInputElement>('#t-title', body).focus();
  };
  body.querySelectorAll<HTMLInputElement>('[data-pick]').forEach(
    (inp) =>
      (inp.onchange = async () => {
        const files = [...(inp.files ?? [])];
        inp.value = '';
        toggleAttach(false);
        if (!files.length) return;
        const caption = text.value.trim();
        text.value = '';
        sync();
        for (const [i, f] of files.entries()) {
          state.textContent = `Sending ${f.name}…`;
          try {
            const isImg = f.type.startsWith('image/') && f.type !== 'image/gif';
            const blob = isImg ? await shrink(f) : f;
            if (blob.size > MAX_FILE) throw new Error(`“${f.name}” is ${mb(blob.size)}. The limit is 14 MB per file.`);
            const name = isImg ? f.name.replace(/\.\w+$/, '') + '.jpg' : f.name;
            await sendFile(r.code, me, blob, { name, mime: blob.type || f.type || 'application/octet-stream', size: blob.size }, i === 0 ? caption : '');
            all = await getMessages(r.code);
            showNew(all);
          } catch (err: any) {
            showError(`Not sent: ${err?.message ?? 'no internet'}`);
          }
        }
        state.textContent = 'Private · locked with your code';
      }),
  );

  // ---- compose: voice message ----
  const rec = $('#pc-rec', body);
  const form = $('#pc-form', body);
  mic.onclick = async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return showError('Could not use the microphone. Please allow microphone access for Theo AI.');
    }
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
    const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
    const chunks: Blob[] = [];
    const started = Date.now();
    let keep = false;
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.hidden = false;
    form.hidden = true;
    const timeEl = $('#pc-rec-time', body);
    const tick = setInterval(() => {
      const s = (Date.now() - started) / 1000;
      timeEl.textContent = secs(s);
      if (s > 300) stopRecording?.(true); // 5 minutes at most
    }, 250);
    mr.onstop = async () => {
      clearInterval(tick);
      stream.getTracks().forEach((t) => t.stop());
      rec.hidden = true;
      form.hidden = false;
      stopRecording = null;
      const dur = (Date.now() - started) / 1000;
      if (!keep || dur < 0.8) return;
      const blob = new Blob(chunks, { type: (mr.mimeType || 'audio/webm').split(';')[0] });
      state.textContent = 'Sending voice message…';
      try {
        await sendFile(r.code, me, blob, { name: 'voice-message', mime: blob.type, size: blob.size, dur: Math.round(dur) }, '', 'voice');
        all = await getMessages(r.code);
        showNew(all);
      } catch (err: any) {
        showError(`Voice message not sent: ${err?.message ?? 'no internet'}`);
      }
      state.textContent = 'Private · locked with your code';
    };
    stopRecording = (sendIt) => {
      keep = sendIt;
      if (mr.state !== 'inactive') mr.stop();
    };
    mr.start(500);
  };
  $<HTMLButtonElement>('#pc-rec-cancel', body).onclick = () => stopRecording?.(false);
  $<HTMLButtonElement>('#pc-rec-send', body).onclick = () => stopRecording?.(true);

  // ---- header buttons ----
  $<HTMLButtonElement>('#pc-back', body).onclick = () => list(body, me, opts);
  const optsEl = $('#pc-opts', body);
  const more = $<HTMLButtonElement>('#pc-more', body);
  more.onclick = () => {
    optsEl.hidden = !optsEl.hidden;
    more.setAttribute('aria-expanded', String(!optsEl.hidden));
  };
  const flash = (btn: HTMLElement, html: string, ms = 1600) => {
    const old = btn.innerHTML;
    btn.innerHTML = html;
    setTimeout(() => (btn.innerHTML = old), ms);
  };
  const copy = async (btn: HTMLElement) => {
    await navigator.clipboard.writeText(prettyCode(r.code)).catch(() => {});
    flash(btn, `${icons.check} Copied`);
  };
  const shareInvite = async (btn?: HTMLElement) => {
    const link = inviteLink(r.code);
    const msg = `${me.name} invited you to a private chat on Theo AI.\nOpen this link: ${link}\nOr enter the code ${prettyCode(r.code)} in Theo AI.`;
    if (!((await opts.share?.(msg, link)) ?? false)) {
      await navigator.clipboard.writeText(msg).catch(() => {});
      if (btn) flash(btn, `${icons.check} Invite copied, paste it in WhatsApp or email`, 2600);
      else alert('Invite copied. Paste it in WhatsApp, SMS or email.');
    }
  };
  $<HTMLButtonElement>('#pc-copy', body).onclick = (e) => copy(e.currentTarget as HTMLElement);
  $<HTMLButtonElement>('#pc-invite', body).onclick = () => shareInvite();
  const callBtn = body.querySelector<HTMLButtonElement>('#pc-call');
  if (callBtn) callBtn.onclick = () => startCall(r.code, roomTitle(r, me));
  watchCalls(me.name);
  body.querySelector<HTMLButtonElement>('[data-share]')?.addEventListener('click', (e) => shareInvite(e.currentTarget as HTMLElement));
  body.querySelector<HTMLButtonElement>('[data-copy]')?.addEventListener('click', (e) => copy(e.currentTarget as HTMLElement));
  $<HTMLButtonElement>('#pc-rename', body).onclick = async () => {
    const label = prompt('Name for this chat', roomTitle(r, me))?.trim();
    if (label === undefined) return;
    await updateRoom(r.code, (x) => (x.label = label));
    refreshHead();
  };
  $<HTMLButtonElement>('#pc-del', body).onclick = async () => {
    if (!confirm('Delete this chat from this device? Its messages, files and tasks here will be removed.')) return;
    await removeRoom(r.code);
    list(body, me, opts);
  };
}

// ---------------- helpers ----------------
/** Make a photo smaller before sending (max 1600 px, JPEG). */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('photo'))), 'image/jpeg', 0.85));
  } catch {
    return file;
  }
}

/** Save or open a received file (phones: share menu; computers: Downloads). */
async function saveBlob(blob: Blob, name: string) {
  try {
    if ((window as any).Capacitor?.isNativePlatform?.()) {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const { Share } = await import('@capacitor/share');
      const data = await new Promise<string>((res) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result).split(',')[1]);
        fr.readAsDataURL(blob);
      });
      const safe = name.replace(/[^\w.\- ]+/g, '_') || 'file';
      const { uri } = await Filesystem.writeFile({ path: safe, data, directory: Directory.Cache });
      await Share.share({ title: safe, files: [uri], dialogTitle: 'Open or save the file' });
      return;
    }
  } catch {
    /* fall back to a download */
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Show a photo full screen. */
function lightbox(url: string, mime: string, name: string) {
  const box = document.createElement('div');
  box.className = 'pc-lightbox';
  box.innerHTML = `<img src="${url}" alt="" />
    <div class="pc-lightbox-bar"><button class="btn sm" type="button" data-save>${icons.download} Save</button>
    <button class="btn sm" type="button" data-close>${icons.close} Close</button></div>`;
  document.body.appendChild(box);
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  const close = () => {
    box.remove();
    document.removeEventListener('keydown', onKey);
  };
  document.addEventListener('keydown', onKey);
  box.onclick = (e) => {
    const t = e.target as Element;
    if (t.closest('[data-save]')) fetch(url).then((r) => r.blob()).then((b) => saveBlob(new Blob([b], { type: mime }), name));
    else if (t.closest('[data-close]') || t === box) close();
  };
}
