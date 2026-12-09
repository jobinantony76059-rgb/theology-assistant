// The private chat screens: the list of chats, making or joining a code, and one conversation.
// Used inside Theo AI (Tools → Private chat) and on its own page (chat.html) for teachers and scholars.
import { icons } from '../icons';
import {
  addRoom, getMe, getMessages, getRooms, inviteLink, listen, newCode, normCode, prettyCode, removeRoom, saveMe, send,
  updateRoom, type Me, type Msg, type Room,
} from './chat';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode) => root.querySelector(sel) as T;
const when = (ts: number) => {
  const d = new Date(ts);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};
/** Simple, safe formatting: links and line breaks. */
const format = (t: string) =>
  esc(t)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\n/g, '<br>');

export interface ChatViewOptions {
  /** Name used the first time (e.g. "Br. Sonu"). */
  defaultName: string;
  /** Called with a short status when unread counts change. */
  onUnread?: (n: number) => void;
  /** Share an invite (the app uses the phone's share menu). */
  share?: (text: string, link: string) => Promise<boolean>;
  /** Open this chat straight away (from an invite link). */
  openCode?: string;
}

let stopListening: (() => void) | null = null;

export async function chatView(body: HTMLElement, opts: ChatViewOptions) {
  stopListening?.();
  stopListening = null;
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

// ---------------- List of chats ----------------
async function list(body: HTMLElement, me: Me, opts: ChatViewOptions) {
  stopListening?.();
  stopListening = null;
  const rooms = await getRooms();
  opts.onUnread?.(rooms.reduce((n, r) => n + r.unread, 0));
  body.innerHTML = `
    <div class="pc">
      <label class="field">Your name in chats
        <input id="pc-name" value="${esc(me.name)}" placeholder="e.g. Br. Sonu CMI" maxlength="60" /></label>
      <div class="pc-start">
        <button class="btn primary" type="button" id="pc-new">${icons.plus} New chat code</button>
        <form class="pc-join" id="pc-join">
          <input id="pc-code" placeholder="Enter a code, e.g. ABCD-EFGH-JKLM-NPQR" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Chat code" />
          <button class="btn" type="submit">Join</button>
        </form>
        <p class="small bad" id="pc-err" role="alert"></p>
      </div>
      <div class="pc-list">
        ${
          rooms.length
            ? rooms
                .sort((a, b) => (b.lastTs ?? b.created) - (a.lastTs ?? a.created))
                .map(
                  (r) => `<button class="pc-item" data-code="${r.code}">
                <span class="pc-avatar">${esc((r.label || peerName(r, me) || '?').trim().charAt(0).toUpperCase() || '?')}</span>
                <span class="pc-item-txt"><b>${esc(r.label || peerName(r, me) || 'Waiting for the other person')}</b>
                  <span class="small muted">${esc(r.lastText ?? 'Code ' + prettyCode(r.code))}</span></span>
                ${r.unread ? `<span class="pc-badge" aria-label="${r.unread} new">${r.unread}</span>` : r.lastTs ? `<span class="small muted">${when(r.lastTs)}</span>` : ''}
              </button>`,
                )
                .join('')
            : `<p class="small muted center">No chats yet. Make a code and send it to your teacher, or enter a code someone gave you.</p>`
        }
      </div>
      <details class="pc-help"><summary class="small">How private chat works</summary>
        <ul class="small muted">
          <li>Each chat is for <b>two people</b> only. Make a new code for each person.</li>
          <li>Messages are locked with the code, so only the two of you can read them. Share the code privately.</li>
          <li>The other person can use Theo AI, or just open the invite link in any browser.</li>
          <li>There are no alerts when the app is closed. Open the chat to see new messages.</li>
          <li>A message waits about 12 hours for the other person. Ask them to open the chat at least once a day.</li>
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
    err.textContent = 'Please type your name first, so the other person knows who you are.';
    nameIn.focus();
    return true;
  };
  $<HTMLButtonElement>('#pc-new', body).onclick = async () => {
    if (needName()) return;
    const label = prompt('Who is this chat with? (e.g. Fr. Thomas, Dr. Mary)')?.trim();
    if (label === undefined) return;
    const r = await addRoom(newCode(), label);
    room(body, r, me, opts, true);
  };
  $<HTMLFormElement>('#pc-join', body).onsubmit = async (e) => {
    e.preventDefault();
    if (needName()) return;
    const code = normCode($<HTMLInputElement>('#pc-code', body).value);
    if (!code) {
      err.textContent = 'That code does not look right. It has 16 letters and numbers, like ABCD-EFGH-JKLM-NPQR.';
      return;
    }
    const existing = (await getRooms()).find((x) => x.code === code);
    const r = existing ?? (await joinRoom(code, '', me));
    room(body, r, me, opts);
  };
  body.querySelectorAll<HTMLButtonElement>('.pc-item').forEach(
    (b) =>
      (b.onclick = async () => {
        const r = (await getRooms()).find((x) => x.code === b.dataset.code);
        if (r) room(body, r, me, opts);
      }),
  );
}

const peerName = (r: Room, me: Me) => r.names.find((n) => n.toLowerCase() !== me.name.trim().toLowerCase()) ?? '';

async function joinRoom(code: string, label: string, me: Me) {
  const r = await addRoom(code, label);
  send(code, me, 'joined the chat', 'hello').catch(() => {});
  return r;
}

function askName(body: HTMLElement, me: Me, opts: ChatViewOptions, code: string) {
  body.innerHTML = `<form class="pc pc-welcome" id="pc-hello">
      <span class="pc-hero">${icons.chat}</span>
      <h2>You were invited to a private chat</h2>
      <p class="muted small">Type your name so the other person knows who you are.</p>
      <label class="field">Your name<input id="pc-n" required maxlength="60" placeholder="e.g. Fr. Thomas Kalam" /></label>
      <button class="btn primary wide" type="submit">Open the chat</button>
    </form>`;
  $<HTMLInputElement>('#pc-n', body).focus();
  $<HTMLFormElement>('#pc-hello', body).onsubmit = async (e) => {
    e.preventDefault();
    me.name = $<HTMLInputElement>('#pc-n', body).value.trim();
    if (!me.name) return;
    await saveMe(me);
    chatView(body, { ...opts, openCode: code });
  };
}

// ---------------- One conversation ----------------
async function room(body: HTMLElement, r: Room, me: Me, opts: ChatViewOptions, isNew = false) {
  await updateRoom(r.code, (x) => (x.unread = 0));
  const title = () => r.label || peerName(r, me) || 'Waiting for the other person';
  body.innerHTML = `
    <div class="pc pc-room">
      <div class="pc-head">
        <button class="icon-btn" type="button" id="pc-back" aria-label="All chats">${icons.back}</button>
        <span class="pc-avatar" id="pc-av">${esc(title().charAt(0).toUpperCase())}</span>
        <div class="pc-head-txt"><b id="pc-title">${esc(title())}</b>
          <span class="small muted" id="pc-state">Connecting…</span></div>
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
      <div class="pc-warn" id="pc-warn" hidden></div>
      ${
        isNew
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
      <form class="pc-compose" id="pc-form">
        <textarea id="pc-text" rows="1" placeholder="Message" aria-label="Message" maxlength="12000"></textarea>
        <button class="send" type="submit" aria-label="Send">${icons.arrowUp}</button>
      </form>
      <p class="small bad" id="pc-err" role="alert"></p>
    </div>`;

  const msgsEl = $('#pc-msgs', body);
  const state = $('#pc-state', body);
  const errEl = $('#pc-err', body);
  const warn = $('#pc-warn', body);
  let shown = new Set<string>();
  let lastDay = '';

  const bubble = (m: Msg) => {
    const day = new Date(m.ts).toDateString();
    const sep = day !== lastDay ? `<div class="pc-day">${new Date(m.ts).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</div>` : '';
    lastDay = day;
    if (m.kind === 'hello')
      return `${sep}<div class="pc-sys">${esc(m.from === me.device ? 'You' : m.name)} joined the chat · ${when(m.ts)}</div>`;
    const mine = m.from === me.device;
    return `${sep}<div class="pc-msg ${mine ? 'mine' : 'theirs'}">
      ${mine ? '' : `<span class="pc-who">${esc(m.name)}</span>`}
      <div class="pc-bubble">${format(m.text)}</div>
      <span class="pc-time">${when(m.ts)}</span></div>`;
  };
  const showMsgs = (ms: Msg[]) => {
    const fresh = ms.filter((m) => !shown.has(m.id)).sort((a, b) => a.ts - b.ts);
    if (!fresh.length) return;
    const nearBottom = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 120;
    const empty = msgsEl.querySelector('.pc-empty');
    empty?.remove();
    msgsEl.insertAdjacentHTML('beforeend', fresh.map(bubble).join(''));
    fresh.forEach((m) => shown.add(m.id));
    if (nearBottom || fresh.some((m) => m.from === me.device)) msgsEl.scrollTop = msgsEl.scrollHeight;
  };
  const refreshHead = async () => {
    const fresh = (await getRooms()).find((x) => x.code === r.code);
    if (fresh) Object.assign(r, fresh);
    $('#pc-title', body).textContent = title();
    $('#pc-av', body).textContent = title().charAt(0).toUpperCase();
    const others = r.names.filter((n) => n.toLowerCase() !== me.name.trim().toLowerCase());
    warn.hidden = others.length < 2;
    const card = body.querySelector<HTMLElement>('#pc-card');
    if (card && others.length) card.remove();
    warn.textContent = `Warning: more than one other person (${others.join(', ')}) has used this code. A chat is for two people only. If you did not share it with them, delete this chat and make a new code.`;
  };

  const all = await getMessages(r.code);
  if (all.length) showMsgs(all);
  else msgsEl.innerHTML = `<p class="small muted center pc-empty">No messages yet.</p>`;
  msgsEl.scrollTop = msgsEl.scrollHeight;
  refreshHead();

  stopListening = listen(
    r.code,
    me,
    async (fresh) => {
      // Show anything saved but not yet on screen (covers messages fetched by another check).
      showMsgs(await getMessages(r.code));
      if (fresh.length) refreshHead();
      await updateRoom(r.code, (x) => (x.unread = 0));
    },
    (live) => {
      state.textContent = live ? 'Private · locked with your code' : 'Offline · will retry';
      state.classList.toggle('bad', !live);
    },
  );

  // ---- compose ----
  const text = $<HTMLTextAreaElement>('#pc-text', body);
  const grow = () => {
    text.style.height = 'auto';
    text.style.height = Math.min(text.scrollHeight, 160) + 'px';
  };
  text.oninput = grow;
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
    errEl.textContent = '';
    text.value = '';
    grow();
    try {
      showMsgs(await send(r.code, me, t));
    } catch (err: any) {
      text.value = t;
      errEl.textContent = `Not sent: ${err?.message ?? 'no internet'}. Please try again.`;
    }
  };

  // ---- header buttons ----
  $<HTMLButtonElement>('#pc-back', body).onclick = () => list(body, me, opts);
  const optsEl = $('#pc-opts', body);
  const more = $<HTMLButtonElement>('#pc-more', body);
  more.onclick = () => {
    optsEl.hidden = !optsEl.hidden;
    more.setAttribute('aria-expanded', String(!optsEl.hidden));
  };
  const copy = async (btn: HTMLElement) => {
    await navigator.clipboard.writeText(prettyCode(r.code)).catch(() => {});
    const old = btn.innerHTML;
    btn.innerHTML = `${icons.check} Copied`;
    setTimeout(() => (btn.innerHTML = old), 1500);
  };
  const shareInvite = async (btn?: HTMLElement) => {
    const link = inviteLink(r.code);
    const msg = `${me.name} invited you to a private chat on Theo AI.\nOpen this link: ${link}\nOr enter the code ${prettyCode(r.code)} in Theo AI.`;
    const ok = (await opts.share?.(msg, link)) ?? false;
    if (!ok) {
      await navigator.clipboard.writeText(msg).catch(() => {});
      if (btn) {
        const old = btn.innerHTML;
        btn.innerHTML = `${icons.check} Invite copied, paste it in WhatsApp or email`;
        setTimeout(() => (btn.innerHTML = old), 2500);
      } else alert('Invite copied. Paste it in WhatsApp, SMS or email.');
    }
  };
  $<HTMLButtonElement>('#pc-copy', body).onclick = (e) => copy(e.currentTarget as HTMLElement);
  $<HTMLButtonElement>('#pc-invite', body).onclick = () => shareInvite();
  body.querySelector<HTMLButtonElement>('[data-share]')?.addEventListener('click', (e) => shareInvite(e.currentTarget as HTMLElement));
  body.querySelector<HTMLButtonElement>('[data-copy]')?.addEventListener('click', (e) => copy(e.currentTarget as HTMLElement));
  $<HTMLButtonElement>('#pc-rename', body).onclick = async () => {
    const label = prompt('Name for this chat', title())?.trim();
    if (label === undefined) return;
    await updateRoom(r.code, (x) => (x.label = label));
    refreshHead();
  };
  $<HTMLButtonElement>('#pc-del', body).onclick = async () => {
    if (!confirm('Delete this chat from this device? The messages here will be removed.')) return;
    await removeRoom(r.code);
    list(body, me, opts);
  };
  if (!isNew) text.focus({ preventScroll: true });
}

/** Stop listening (when the chat screen is closed). */
export function leaveChat() {
  stopListening?.();
  stopListening = null;
}
