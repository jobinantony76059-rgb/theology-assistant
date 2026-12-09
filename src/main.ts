import { bump, checkUpdate, client, cloudOn, getAccount, isRecoveryLink, markAnnouncementsSeen, signOut, sync, unseenAnnouncements, withShared, type Account } from './cloud';
import { showAccount } from './account-view';
import { enterAccount } from './vault';
import { canSpeak, startListening } from './voice-input';
import type { ChatMessage } from './providers/types';
import './style.css';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { OWNER_MATCH, STUDENT, PASSCODE_HASH, systemPrompt, STYLE_NOTES, THEOLOGY_NOTES, offlineSystem, lengthRule, trimToWords, countWords, FOLLOWUP_NOTE, HISTORY_TURNS, currentFacts } from './config';
import { ask, type Mode } from './providers';
import { hasAnyKey, hasBrain, isAndroidApp, isApp, isDesktopApp, loadSettings, saveSettings } from './settings';
import { Chat, LibraryRef, StoredMessage, loadChats, newChat, saveChats } from './storage';
import { libraryState, loadLibrary, passagesPrompt, searchLibrary } from './library/library';
import { renderSettings } from './settings-view';
import { registerSW } from 'virtual:pwa-register';
import { icons } from './icons';
import { fillLogos } from './logo';
import { askNotify, markSeen, notify, setWatch, startWork, stopWork } from './native';
import { addPart } from './tools/pdf';
import { initTools, openTools, closeTools, toolsOpen, onChatUnread, type SendOptions } from './tools/tools-view';
import { searchBooks } from './tools/books';
import { todayCard as calendarCard } from './calendar/calendar-view';
import { alertLines, day as churchDay, feastWatch, settings as calSettings, todayDate } from './calendar/calendar';
import type { Passage } from './library/library';

// The website keeps itself up to date with a service worker. The installed apps carry their own files.
if (!isApp()) registerSW({ immediate: true });

// Links to sources open in the phone's / laptop's normal browser, not inside the app.
if (isApp()) {
  document.addEventListener('click', (e) => {
    const a = (e.target as Element)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || !/^https?:/i.test(a.href) || a.origin === location.origin) return;
    e.preventDefault();
    if (isDesktopApp()) import('@tauri-apps/plugin-opener').then((m) => m.openUrl(a.href));
    else location.href = a.href; // Capacitor hands outside links to the phone's browser
  });
}

function fillIcons(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
    el.innerHTML = icons[el.dataset.icon as keyof typeof icons] ?? '';
    el.classList.add('ico');
  });
}
fillIcons();

// Links inside answers open in a new tab.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------- Passcode (light lock) ----------------
const UNLOCK_KEY = 'ta-unlocked';

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function showLock() {
  $('lock').hidden = false;
  $('app').hidden = true;
  $('settings').hidden = true;
  setTimeout(() => $<HTMLInputElement>('lock-input').focus(), 50);
}

$('lock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('lock-input');
  if ((await sha256(input.value.trim())) === PASSCODE_HASH) {
    localStorage.setItem(UNLOCK_KEY, PASSCODE_HASH);
    input.value = '';
    $('lock-error').textContent = '';
    $('lock').hidden = true;
    startApp();
  } else {
    $('lock-error').textContent = 'That passcode is not right. Try again.';
    const card = $('lock-form');
    card.classList.remove('shake');
    void card.offsetWidth;
    card.classList.add('shake');
    input.select();
  }
});

export async function lockApp() {
  if (cloudOn()) {
    if (!confirm('Sign out? Your chats, private chats and files are locked away on this device and come back when you sign in again. The next person starts empty.')) return;
    // The phone's background checker must stop watching this person's private chats.
    await setWatch({ device: '', rooms: [], tasks: [], feasts: [] }, false).catch(() => null);
    await signOut();
  }
  localStorage.removeItem(UNLOCK_KEY);
  location.reload();
}

// ---------------- Accounts (only when switched on in config.ts) ----------------
const ORIGINAL = { ...STUDENT };
/** Greet and answer the signed-in person by name (the original gift settings stay for Sonu's own account). */
function applyAccount(a: Account | null) {
  if (!a || !a.name.trim()) return;
  const owner = a.name.toLowerCase().includes(OWNER_MATCH.surname.toLowerCase()) || OWNER_MATCH.emails.includes(a.email.toLowerCase());
  if (owner) return void Object.assign(STUDENT, ORIGINAL);
  const her = /^(sr|ms|mrs|miss)\.?$/i.test(a.title.trim());
  const him = /^(br|fr|dn|mr|rev)\.?$/i.test(a.title.trim());
  const first = a.name.trim().split(/\s+/)[0];
  Object.assign(STUDENT, {
    name: first,
    fullName: [a.title, a.name.trim()].filter(Boolean).join(' '),
    about: a.institution ? `a student of ${a.institution}.` : 'a theology student.',
    him: her ? 'her' : him ? 'him' : 'them',
    his: her ? 'her' : him ? 'his' : 'their',
  });
}

async function cloudSync() {
  if (!cloudOn() || !getAccount()) return;
  try {
    const { account, fresh } = await sync();
    applyAccount(account);
    if (fresh.length) {
      if (!current.messages.length) renderAll();
      if (document.hidden) notify(fresh[0].title, fresh[0].body, 'chat', 3000);
    }
    const up = await checkUpdate();
    if (up) showUpdate(up);
  } catch {
    /* offline or the server is asleep: try again later */
  }
}

function showUpdate(r: { version: string; notes: string; apk_url: string; exe_url: string; platform: string }) {
  if (document.getElementById('update-sheet')) return;
  const url = r.platform === 'android' ? r.apk_url : r.exe_url;
  if (!url) return;
  const el = document.createElement('div');
  el.id = 'update-sheet';
  el.className = 'sheet update-sheet';
  el.innerHTML = `<div class="update-card" role="dialog" aria-modal="true" aria-labelledby="up-h">
      <span class="update-ico">${icons.download}</span>
      <h2 id="up-h">A new version is ready</h2>
      <p class="muted">Theo AI ${escapeHtml(r.version)} is available.</p>
      ${r.notes ? `<div class="update-notes">${md(r.notes)}</div>` : ''}
      <p class="small muted">${r.platform === 'android' ? 'Tap Update, open the downloaded file and tap Install. Your chats and files are kept.' : 'Click Update and run the downloaded installer. Your chats and files are kept.'}</p>
      <div class="row-btns"><button class="btn ghost" id="up-later">Later</button>
      <a class="btn primary" id="up-go" href="${escapeHtml(url)}" target="_blank" rel="noopener">Update</a></div>
    </div>`;
  document.body.append(el);
  el.querySelector<HTMLButtonElement>('#up-later')!.onclick = () => {
    localStorage.setItem('ta-update-later', String(Date.now() + 86400000));
    el.remove();
  };
  el.querySelector<HTMLAnchorElement>('#up-go')!.addEventListener('click', () => setTimeout(() => el.remove(), 500));
}

// ---------------- Chat state ----------------
let chats: Chat[] = [];
let current: Chat = newChat();
let controller: AbortController | null = null;

const messagesEl = () => $('messages');

function md(text: string): string {
  const html = DOMPurify.sanitize(marked.parse(text, { async: false }) as string);
  // Library citations like [L2] become small badges.
  return html.replace(/\[L(\d{1,2})\]/g, '<sup class="lref">L$1</sup>');
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function hostOf(url: string, title: string): string {
  // Gemini source links are redirect links; the title usually holds the site name.
  if (title && !title.startsWith('http')) return title;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return title || url;
  }
}

function messageNode(m: StoredMessage): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = `msg ${m.role}${m.error ? ' error-msg' : ''}`;
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  if (m.role === 'user') {
    bubble.textContent = m.display ?? m.content;
    if (m.thumb?.startsWith('data:image/')) {
      const img = document.createElement('img');
      img.className = 'msg-thumb';
      img.src = m.thumb;
      img.alt = 'Scanned photo';
      bubble.prepend(img);
    }
  } else bubble.innerHTML = md(m.content);
  wrap.appendChild(bubble);
  if (m.role === 'assistant') wrap.appendChild(metaNode(m));
  return wrap;
}

function libraryNode(refs: LibraryRef[], label: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'library';
  box.innerHTML =
    (label ? `<span class="sources-label">${icons.book} ${label}</span>` : '') +
    refs
      .map(
        (r) => `
      <details class="lib-item">
        <summary><span class="lnum">L${r.n}</span><span class="lib-title"><b>${escapeHtml(r.author)}</b> · <i>${escapeHtml(r.work)}</i><br><span class="lib-sec">${escapeHtml(r.section)}</span>
          <span class="trad">${escapeHtml(r.tradition)}</span></span><span class="lib-chev">${icons.chevron}</span></summary>
        <blockquote>${escapeHtml(r.text)}</blockquote>
        ${r.url ? `<a class="src-link" href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">Open the source ${icons.external}</a>` : ''}
      </details>`,
      )
      .join('');
  return box;
}

function metaNode(m: StoredMessage): HTMLElement {
  const meta = document.createElement('div');
  meta.className = 'meta';
  const cited = m.library?.filter((r) => r.cited) ?? [];
  const related = m.library?.filter((r) => !r.cited) ?? [];
  if (cited.length) meta.appendChild(libraryNode(cited, 'From the library'));
  if (related.length) {
    const more = document.createElement('details');
    more.className = 'more-related';
    more.innerHTML = `<summary>${icons.chevron} ${related.length} ${cited.length ? 'more ' : ''}related passage${related.length > 1 ? 's' : ''} in the library</summary>`;
    more.appendChild(libraryNode(related, ''));
    meta.appendChild(more);
  }
  if (m.sources?.length) {
    const s = document.createElement('div');
    s.className = 'sources';
    s.innerHTML =
      `<span class="sources-label">${icons.globe} Web sources</span>` +
      m.sources
        .slice(0, 8)
        .map(
          (src, i) =>
            `<a class="chip" href="${escapeHtml(src.url)}" target="_blank" rel="noopener noreferrer">${i + 1}. ${escapeHtml(hostOf(src.url, src.title))}</a>`,
        )
        .join('');
    meta.appendChild(s);
  }
  if (m.warnings?.length) {
    const w = document.createElement('button');
    w.className = 'key-warn small';
    w.textContent = `⚠ ${m.warnings.join(' ')} Tap to open Settings.`;
    w.onclick = () => openSettings();
    meta.appendChild(w);
  }
  const row = document.createElement('div');
  row.className = 'meta-row';
  if (m.provider) {
    const p = document.createElement('span');
    p.className = 'badge';
    p.textContent = m.provider;
    row.appendChild(p);
  }
  if (m.role === 'assistant' && m.content && !m.error) {
    const wc = document.createElement('span');
    wc.className = 'badge ghost';
    wc.textContent = `${countWords(m.content)} words`;
    row.appendChild(wc);
  }
  if (m.content && !m.error) {
    const copy = document.createElement('button');
    copy.className = 'act-btn';
    copy.setAttribute('aria-label', 'Copy answer');
    copy.title = 'Copy';
    copy.innerHTML = icons.copy;
    copy.onclick = async () => {
      await navigator.clipboard.writeText(m.content);
      copy.innerHTML = icons.check;
      setTimeout(() => (copy.innerHTML = icons.copy), 1500);
    };
    row.prepend(copy);
    const add = document.createElement('button');
    add.className = 'act-btn add-pdf';
    add.title = 'Add this answer to your PDF assignment';
    add.innerHTML = `${icons.filePlus}<span>Add to PDF</span>`;
    add.onclick = async () => {
      const i = current.messages.indexOf(m);
      const q = i > 0 ? current.messages[i - 1] : undefined;
      const heading = (q?.display ?? q?.content ?? '').split('\n')[0].replace(/^📷\s*/, '');
      const n = await addPart(heading, m.content);
      add.innerHTML = `${icons.check}<span>Added</span>`;
      add.disabled = true;
      toast(`Added to your PDF (${n} part${n > 1 ? 's' : ''}). Open Tools → PDF maker to make it.`);
    };
    copy.after(add);
  }
  meta.appendChild(row);
  if (m.followups?.length) {
    const f = document.createElement('div');
    f.className = 'followups';
    f.innerHTML =
      `<span class="sources-label">${icons.sparkle} Go deeper</span>` +
      m.followups
        .map((q, i) => `<button class="followup" style="--i:${i}"><span>${escapeHtml(q)}</span>${icons.arrowUp}</button>`)
        .join('');
    f.querySelectorAll<HTMLButtonElement>('.followup').forEach((b) =>
      b.addEventListener('click', () => send(b.querySelector('span')?.textContent || '')),
    );
    meta.appendChild(f);
  }
  return meta;
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Example questions on the start screen, by topic. */
const TOPICS: { name: string; qs: string[] }[] = [
  { name: 'Doctrine', qs: ['Explain the Trinity in simple words.', 'What is transubstantiation?', 'What is the difference between dogma and doctrine?'] },
  { name: 'Scripture', qs: ['Explain the parable of the Prodigal Son (Luke 15).', 'What does John 1:1 mean by “the Word”?', 'How do Catholics read Genesis 1–3?'] },
  { name: 'Church Fathers', qs: ['What does St Augustine teach about grace?', 'Who was St Ignatius of Antioch and what did he write?', 'What did the Fathers say about Peter as the rock?'] },
  { name: 'Church documents', qs: ['What does Vatican II teach about the Church (Lumen Gentium)?', 'Summarise Laudato Si’ and Fratelli Tutti.', 'What does Pastores Dabo Vobis say about priestly formation?'] },
  { name: 'Church today', qs: ['What does the Church say about artificial intelligence?', 'What is synodality and why does it matter today?', 'What are the biggest challenges young Catholics face today?'] },
  { name: 'Eastern Fathers', qs: ['Who was St Ephrem the Syrian and what did he teach?', 'What is special about Syriac Christianity?', 'Explain the Syro-Malabar liturgy in simple words.'] },
  { name: 'Philosophy', qs: ['What are Aquinas’s five ways?', 'Explain Plato’s allegory of the cave.', 'What is virtue according to Aristotle?'] },
  { name: 'World religions', qs: ['What does the Bhagavad Gita teach about duty?', 'What does the Quran say about Jesus and Mary?', 'Compare Buddhist and Christian ideas of suffering.'] },
  { name: 'Liturgy & prayer', qs: ['Explain the parts of the Mass and their meaning.', 'What is lectio divina and how do I pray it?', 'What are the liturgical seasons?'] },
];
let topic = 0;

function renderMessages() {
  const el = messagesEl();
  el.innerHTML = '';
  if (current.messages.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.innerHTML = `
      <span class="empty-logo" data-logo="mark"></span>
      <h2>${greeting()}, ${escapeHtml(STUDENT.name)}.<br><span class="h2-sub">What shall we study today?</span></h2>
      <p class="empty-sub">Scripture, doctrine, liturgy, the Fathers East and West, Church history, philosophy and world religions, with sources from a built-in library.</p>
      ${annHtml()}
      ${calendarCard()}
      ${hasBrain(withShared(loadSettings())) ? '' : '<p class="notice">First, add a free API key in <button class="link-btn" id="go-settings">Settings</button></p>'}
      <div class="topic-tabs" role="tablist">${TOPICS.map(
        (t, i) => `<button role="tab" class="topic-tab" aria-selected="${i === topic}" data-t="${i}" style="--i:${i}">${t.name}</button>`,
      ).join('')}</div>
      <div class="suggestions" id="suggestions"></div>
      <div class="quick-tools">
        <button class="quick-tool" data-view="homily">${icons.cross} Write a homily</button>
        <button class="quick-tool" data-view="summary">${icons.list} Summarize</button>
        <button class="quick-tool" data-view="files">${icons.file} My files</button>
      </div>`;
    el.appendChild(empty);
    fillLogos(empty);
    const fill = () => {
      const box = el.querySelector<HTMLElement>('#suggestions')!;
      box.innerHTML = TOPICS[topic].qs
        .map((q, i) => `<button class="suggestion" style="--i:${i}"><span>${escapeHtml(q)}</span>${icons.arrowUp}</button>`)
        .join('');
      box.querySelectorAll<HTMLButtonElement>('.suggestion').forEach((b) =>
        b.addEventListener('click', () => send(b.querySelector('span')?.textContent || '')),
      );
    };
    fill();
    el.querySelectorAll<HTMLButtonElement>('.topic-tab').forEach((b) =>
      b.addEventListener('click', () => {
        topic = Number(b.dataset.t);
        el.querySelectorAll('.topic-tab').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
        fill();
      }),
    );
    el.querySelectorAll<HTMLButtonElement>('.quick-tool, .cal-today').forEach((b) =>
      b.addEventListener('click', () => openTools(b.dataset.view as any)),
    );
    el.querySelector('#go-settings')?.addEventListener('click', openSettings);
    return;
  }
  for (const m of current.messages) el.appendChild(messageNode(m));
  el.scrollTop = el.scrollHeight;
}

function renderChatList() {
  const list = $('chat-list');
  list.innerHTML = '';
  for (const c of chats) {
    const row = document.createElement('div');
    row.className = 'chat-item' + (c.id === current.id ? ' active' : '');
    const btn = document.createElement('button');
    btn.className = 'chat-title';
    btn.textContent = c.title;
    btn.onclick = () => {
      current = c;
      renderAll();
      closeDrawer();
    };
    const del = document.createElement('button');
    del.className = 'chat-del';
    del.setAttribute('aria-label', 'Delete chat');
    del.innerHTML = icons.trash;
    del.onclick = async () => {
      if (!confirm(`Delete "${c.title}"?`)) return;
      chats = chats.filter((x) => x.id !== c.id);
      await saveChats(chats);
      if (current.id === c.id) current = newChat();
      renderAll();
    };
    row.append(btn, del);
    list.appendChild(row);
  }
  if (chats.length === 0) list.innerHTML = '<p class="muted small pad">Your chats will appear here.</p>';
}

function renderAll() {
  renderMessages();
  renderChatList();
}

async function persist() {
  current.updated = Date.now();
  if (!chats.includes(current)) chats.unshift(current);
  chats.sort((a, b) => b.updated - a.updated);
  await saveChats(chats);
  renderChatList();
}

function setBusy(busy: boolean) {
  $('send').hidden = busy;
  $('stop').hidden = !busy;
  updateSendState();
}

function brief(t: string, max: number): string {
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t;
}

/** Online answers end with "FOLLOWUPS: q1 | q2 | q3". Split that off so it can be shown as buttons. */
function splitFollowups(content: string): { text: string; followups: string[] } {
  const m = content.match(/\n?[ \t*_#]*follow-?ups?[*_]*\s*:/i);
  if (!m || m.index === undefined) return { text: content, followups: [] };
  const tail = content.slice(m.index + m[0].length);
  const followups = tail
    .split(/\s*\|\s*|\n+/)
    .map((q) => q.replace(/^[\s\-*\d.)]+/, '').replace(/[*_]+/g, '').trim())
    .filter((q) => q.length > 3)
    .slice(0, 3);
  return { text: content.slice(0, m.index).trimEnd(), followups };
}

/** Small chips showing which passages were found, shown above the answer while it is written. */
function sourceStrip(refs: LibraryRef[]): HTMLElement {
  const strip = document.createElement('div');
  strip.className = 'src-strip';
  strip.innerHTML = refs
    .map(
      (r, i) =>
        `<span class="src-pill" style="--i:${i}"><span class="lnum">L${r.n}</span>${escapeHtml(r.author === 'My file' ? `${r.work} · ${r.section}` : `${r.author.replace(/\s*\(.*?\)/, '')} · ${r.section.split(':')[0]}`)}</span>`,
    )
    .join('');
  return strip;
}

// ---------------- Sending a question ----------------
/** New announcements from the institution / app creator, shown on the welcome screen until closed. */
/** Once a day (after 6 am): an alert for today's feast, solemnity or fast. On the phone app the background checker does this. */
function feastAlert() {
  const s = calSettings();
  const today = todayDate().toISOString().slice(0, 10);
  if (!s.alerts || isAndroidApp() || new Date().getHours() < 6 || localStorage.getItem('ta-cal-alerted') === today) return;
  localStorage.setItem('ta-cal-alerted', today);
  const lines = alertLines(churchDay(todayDate(), s.rite), s);
  if (lines.length) notify('Today in the Church', lines.join(' · '), 'chat', 998);
}

function annHtml(): string {
  const list = unseenAnnouncements().slice(0, 2);
  if (!list.length) return '';
  return `<div class="ann-box" role="status">${list
    .map((a) => `<div class="ann"><b>📢 ${escapeHtml(a.title)}</b>${a.body ? `<div class="small">${md(a.body)}</div>` : ''}</div>`)
    .join('')}<button class="link-btn small" id="ann-close">Close</button></div>`;
}
document.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).id === 'ann-close') {
    markAnnouncementsSeen();
    document.querySelector('.ann-box')?.remove();
  }
});

async function send(text: string, opts: SendOptions = { searchText: text }) {
  text = text.trim();
  if (!text || controller) return;
  if (!hasBrain(withShared(loadSettings()))) {
    openSettings();
    return;
  }
  const input = $<HTMLTextAreaElement>('input');
  input.value = '';
  autoGrow();
  bump(opts.compact || opts.passages?.length ? 't' : 'q'); // a number only, never the question

  const shown = (opts.display ?? text).split('\n')[0];
  if (current.messages.length === 0) current.title = shown.length > 48 ? shown.slice(0, 48) + '…' : shown;
  const userMsg: StoredMessage = { role: 'user', content: text };
  if (opts.display) userMsg.display = opts.display;
  if (opts.image) userMsg.thumb = opts.image.thumb;
  current.messages.push(userMsg);
  if (current.messages.length === 1) messagesEl().innerHTML = '';
  const userNode = messageNode(userMsg);
  userNode.classList.add('enter');
  messagesEl().appendChild(userNode);

  const answer: StoredMessage = { role: 'assistant', content: '' };
  const node = document.createElement('div');
  node.className = 'msg assistant enter';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
  const status = document.createElement('div');
  status.className = 'status muted small';
  node.append(bubble, status);
  messagesEl().appendChild(node);
  messagesEl().scrollTop = messagesEl().scrollHeight;

  controller = new AbortController();
  setBusy(true);
  // Keep writing even if he switches to another app (phone shows a quiet "Writing…" alert).
  startWork();
  askNotify();

  // Leave out failed answers AND the question that failed, so user/assistant turns always alternate.
  const clean: StoredMessage[] = [];
  for (const m of current.messages) {
    if (m.error) {
      if (clean.at(-1)?.role === 'user') clean.pop();
      continue;
    }
    if (m.role === 'user' && clean.at(-1)?.role === 'user') clean.pop();
    clean.push(m);
  }
  // Older tool requests are sent in their short form, so long pasted texts are not repeated every turn.
  const recent = clean.slice(-HISTORY_TURNS);
  const history: ChatMessage[] = recent.map((m, i) => ({
    role: m.role,
    content: m.role === 'user' && m.display && i < recent.length - 1 ? m.display : m.content,
  }));
  if (history[0]?.role === 'assistant') history.shift();
  // A scanned photo goes only with this question (it is not saved or sent again later).
  if (opts.image) history[history.length - 1] = { ...history[history.length - 1], image: { mime: opts.image.mime, data: opts.image.data } };
  // Small local models (LM Studio / offline) get a shorter request: 4 turns and 2 passages.
  const compact = history.slice(-4);
  if (compact[0]?.role === 'assistant') compact.shift();
  const compactText = opts.compact ?? text;
  compact[compact.length - 1] = { role: 'user', content: compactText };

  // Search the library and the user's files, and add the best passages to the question we send (not to saved history).
  if (opts.searchText && libraryState() !== 'ready') {
    status.textContent = 'Library is still loading — answering without it this time.';
    loadLibrary();
  }
  try {
    let passages: Passage[] = opts.passages ?? [];
    if (opts.searchText) {
      const [mine, lib] = await Promise.all([
        searchBooks(opts.searchText, 2).catch(() => []),
        searchLibrary(opts.searchText),
      ]);
      passages = [...passages, ...mine, ...lib].slice(0, 5);
    }
    if (passages.length) {
      history[history.length - 1] = { ...history[history.length - 1], content: text + passagesPrompt(passages) };
      compact[compact.length - 1] = { role: 'user', content: compactText + passagesPrompt(passages.slice(0, 2)) };
      answer.library = passages.map((p, i) => ({
        n: i + 1, author: p.author, work: p.work, section: p.section,
        tradition: p.tradition, url: p.url, text: p.text, cited: false,
      }));
    }
  } catch (e) {
    console.warn('Library search failed', e);
  }

  // The offline brain gets a very short request (phones read long requests slowly):
  // the previous exchange in brief, the question, and at most one short passage.
  // Tools (homily, summary…) and questions that ask for an assignment or essay get a long answer.
  const pick = localStorage.getItem('ta-len') ?? 'auto';
  const rule = lengthRule((opts.display ?? text) + (pick === 'auto' ? '' : ' ' + pick), !!opts.compact || !!opts.passages?.length);
  const long = !rule.max;
  const offlineMessages: { role: 'user' | 'assistant'; content: string }[] = [];
  const prevA = recent.at(-2);
  const prevU = recent.at(-3);
  if (prevU?.role === 'user' && prevA?.role === 'assistant') {
    offlineMessages.push({ role: 'user', content: brief(prevU.display ?? prevU.content, 200) });
    offlineMessages.push({ role: 'assistant', content: brief(prevA.content, 300) });
  }
  // Small offline models copy old-fashioned library text instead of answering, so they only get a passage
  // when a tool chose it on purpose (for example the reading for a homily).
  // Church-document summaries and the liturgy guide are written in plain modern English, so they help the small model too.
  const first = answer.library?.[0];
  const plain = first?.tradition === 'Magisterium' || first?.tradition === 'Liturgy guide';
  const top = opts.passages?.length || plain ? first : undefined;
  offlineMessages.push({
    role: 'user',
    content:
      brief(compactText, 2500) +
      (top ? `\n\nA passage that may help (${top.author}, ${top.work}, ${top.section}):\n"${brief(top.text, 600)}"` : ''),
  });

  // Show the sources first while the answer is being written.
  if (answer.library?.length) {
    node.insertBefore(sourceStrip(answer.library), bubble);
    status.textContent = `Found ${answer.library.length} passage${answer.library.length > 1 ? 's' : ''} in the library. Thinking…`;
  }

  let pending = false;
  const paint = () => {
    pending = false;
    const nearBottom = messagesEl().scrollHeight - messagesEl().scrollTop - messagesEl().clientHeight < 120;
    bubble.innerHTML = md(splitFollowups(answer.content).text);
    bubble.classList.add('streaming');
    if (nearBottom) messagesEl().scrollTop = messagesEl().scrollHeight;
  };

  try {
    const result = await ask({
      system: `${systemPrompt()}\n\n${STYLE_NOTES}\n\n${THEOLOGY_NOTES}\n\n${currentFacts()}\n\n${FOLLOWUP_NOTE}\n\n${rule.note}`,
      messages: history,
      compactMessages: compact,
      offlineSystem: offlineSystem(rule),
      offlineLong: long,
      offlineMessages,
      signal: controller.signal,
      onToken: (t) => {
        answer.content += t;
        status.textContent = '';
        if (!pending) {
          pending = true;
          requestAnimationFrame(paint);
        }
      },
      onStatus: (s) => (status.textContent = s),
      onReplace: (t) => {
        answer.content = t;
        requestAnimationFrame(paint);
      },
    });
    answer.sources = result.sources;
    answer.provider = result.providerLabel;
    if (result.warnings.length) answer.warnings = result.warnings;
    setModeBadge(result.mode);
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      answer.content += answer.content ? '\n\n*(stopped)*' : '*(stopped)*';
    } else if (e?.message === 'NO_KEY') {
      answer.content = 'Please add a free API key in Settings first.';
      answer.error = true;
    } else if (e?.message === 'SCAN_NEEDS_ONLINE') {
      answer.content =
        '**Scan needs the internet and a Gemini key.** The offline brain cannot see pictures. ' +
        'Connect to the internet, tap the **Offline** badge at the top to switch to Online, and try again.';
      answer.error = true;
    } else if (e?.message === 'OFFLINE_NO_BRAIN') {
      answer.content =
        "**You're offline.** To answer without internet, download the offline brain in Settings (once, while online).";
      answer.error = true;
    } else {
      answer.error = !answer.content;
      answer.content +=
        (answer.content ? '\n\n' : '') +
        `**Sorry, I could not get an answer right now.**\n\n${String(e?.message ?? e)
          .split('\n')
          .map((l) => '- ' + l)
          .join('\n')}\n\nTips: wait a minute and try again, or add a second free key (Groq or OpenRouter) in Settings so the app can switch automatically.`;
    }
  } finally {
    controller = null;
    setBusy(false);
    stopWork();
  }
  // Tell him the answer is ready if he has left the app.
  if (document.hidden && answer.content && !answer.error) {
    const q = (opts.display ?? text).split(/\n/)[0].replace(/^📷\s*/, '').slice(0, 60);
    notify('Your answer is ready', `${q}: ${answer.content.replace(/[#*_>\[\]]/g, '').replace(/`/g, '').slice(0, 160)}`, 'ai', 7);
  }

  const split = splitFollowups(answer.content);
  // Length rules are strict: if the AI wrote too much, cut back to the last full sentence that fits.
  answer.content = answer.error ? split.text : trimToWords(split.text, rule.max);
  if (split.followups.length && !answer.error) answer.followups = split.followups;
  if (answer.library) {
    const used = new Set([...answer.content.matchAll(/\[L(\d{1,2})\]/g)].map((m) => Number(m[1])));
    answer.library.forEach((r) => (r.cited = used.has(r.n)));
    if (answer.error) answer.library = undefined;
  }
  current.messages.push(answer);
  const finalNode = messageNode(answer);
  finalNode.classList.add('settle');
  node.replaceWith(finalNode);
  messagesEl().scrollTop = messagesEl().scrollHeight;
  await persist();
}

// ---------------- Answer length buttons ----------------
function setupLength() {
  const box = $('len-pick');
  const paint = () => {
    const cur = localStorage.getItem('ta-len') ?? 'auto';
    box.querySelectorAll<HTMLButtonElement>('[data-len]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.len === cur)));
  };
  box.querySelectorAll<HTMLButtonElement>('[data-len]').forEach(
    (b) =>
      (b.onclick = () => {
        localStorage.setItem('ta-len', b.dataset.len!);
        paint();
      }),
  );
  paint();
}

// ---------------- Speak instead of typing ----------------
function setupMic() {
  const btn = $<HTMLButtonElement>('mic-btn');
  const input = $<HTMLTextAreaElement>('input');
  if (!canSpeak()) return;
  btn.hidden = false;
  let rec: Awaited<ReturnType<typeof startListening>> | null = null;
  let busy = false;
  const hint = input.placeholder;
  const reset = () => {
    btn.classList.remove('listening', 'working');
    btn.setAttribute('aria-pressed', 'false');
    btn.style.removeProperty('--lvl');
    input.placeholder = hint;
  };
  btn.onclick = async () => {
    if (busy) return;
    if (!rec) {
      try {
        busy = true;
        rec = await startListening((v) => btn.style.setProperty('--lvl', v.toFixed(2)));
        btn.classList.add('listening');
        btn.setAttribute('aria-pressed', 'true');
        input.placeholder = 'Listening… tap the microphone again when you finish';
      } catch (e: any) {
        rec = null;
        reset();
        alert(e?.name === 'NotAllowedError' ? 'Please allow the microphone to speak your question.' : String(e?.message ?? e));
      } finally {
        busy = false;
      }
      return;
    }
    const r = rec;
    rec = null;
    busy = true;
    btn.classList.remove('listening');
    btn.classList.add('working');
    input.placeholder = 'Writing down what you said…';
    try {
      const text = await r.stop();
      if (text) {
        input.value = (input.value.trim() ? input.value.trim() + ' ' : '') + text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      } else input.placeholder = "I didn't hear anything. Tap the microphone and try again.";
    } catch (e: any) {
      alert(String(e?.message ?? e));
    } finally {
      busy = false;
      const keep = !input.value && input.placeholder.startsWith("I didn't");
      reset();
      if (keep) input.placeholder = "I didn't hear anything. Tap the microphone and try again.";
    }
  };
}

// ---------------- Mode badge (Online / LM Studio / Offline) ----------------
const MODE_TEXT: Record<Mode, string> = { online: 'Online', lmstudio: 'LM Studio', offline: 'Offline' };
function setModeBadge(mode?: Mode) {
  const s = withShared(loadSettings());
  if (!mode) {
    if (navigator.onLine && hasAnyKey(s) && s.mode !== 'offline') mode = 'online';
    else if (s.lmstudio.enabled && !isAndroidApp()) mode = 'lmstudio';
    else if (s.offline.ready) mode = 'offline';
  }
  const b = $('mode-badge');
  b.querySelector('.mode-text')!.textContent = mode ? MODE_TEXT[mode] : navigator.onLine ? 'Not set up' : 'Offline';
  b.dataset.mode = mode ?? 'none';
  b.dataset.pref = s.mode;
  b.title =
    s.mode === 'offline'
      ? 'Offline mode: answers come only from this device. Tap to use online AI again.'
      : 'Online first. Tap to answer only from this device (offline).';
}

/** Tap the badge: switch between "online first" and "offline only". */
function toggleMode() {
  const s = loadSettings();
  const b = $('mode-badge');
  if (s.mode !== 'offline') {
    if (!s.offline.ready && !(s.lmstudio.enabled && !isAndroidApp())) {
      toast('To use Offline mode, first download the offline brain in Settings.');
      openSettings();
      setTimeout(() => document.getElementById('local-brains')?.scrollIntoView({ behavior: 'smooth' }), 150);
      return;
    }
    s.mode = 'offline';
    toast('Offline mode: answers come only from this device. Nothing is sent online.');
  } else {
    s.mode = 'auto';
    toast(navigator.onLine ? 'Online mode: the best online AI answers first.' : "Online mode — but there's no internet now, so the offline brain will answer.");
  }
  saveSettings(s);
  b.classList.remove('flip');
  void b.offsetWidth;
  b.classList.add('flip');
  setModeBadge();
}

let toastTimer = 0;
function toast(text: string) {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.className = 'toast';
    t.setAttribute('role', 'status');
    document.body.appendChild(t);
  }
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t!.classList.remove('show'), 3200);
}
$('mode-badge').addEventListener('click', toggleMode);
window.addEventListener('online', () => setModeBadge());
window.addEventListener('offline', () => setModeBadge());

// ---------------- Layout helpers ----------------
function updateSendState() {
  const send = $<HTMLButtonElement>('send');
  send.disabled = !$<HTMLTextAreaElement>('input').value.trim();
}

function autoGrow() {
  updateSendState();
  const t = $<HTMLTextAreaElement>('input');
  t.style.height = 'auto';
  t.style.height = Math.min(t.scrollHeight, 180) + 'px';
}

function openDrawer() {
  document.body.classList.add('drawer-open');
}
function closeDrawer() {
  document.body.classList.remove('drawer-open');
}

function openSettings() {
  closeDrawer();
  $('settings').hidden = false;
  $('app').hidden = true;
  renderSettings($('settings-body'), { onLock: lockApp, onClearChats: clearChats });
}
function closeSettings() {
  $('settings').hidden = true;
  $('app').hidden = false;
  renderMessages();
  setModeBadge();
}

async function clearChats() {
  chats = [];
  current = newChat();
  await saveChats(chats);
  renderAll();
}

function startNewChat() {
  if (controller) return;
  current = newChat();
  renderAll();
  closeDrawer();
  $<HTMLTextAreaElement>('input').focus();
}

let started = false;
async function startApp() {
  $('app').hidden = false;
  if (started) return;
  started = true;
  chats = await loadChats();
  renderAll();
  setModeBadge();
  // Start downloading the library search index quietly in the background.
  setTimeout(() => loadLibrary(), 1500);

  const input = $<HTMLTextAreaElement>('input');
  input.addEventListener('input', autoGrow);
  input.addEventListener('keydown', (e) => {
    // Enter sends on a computer; on a phone the Enter key makes a new line.
    if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches) {
      e.preventDefault();
      send(input.value);
    }
  });
  $('composer').addEventListener('submit', (e) => {
    e.preventDefault();
    send(input.value);
  });
  $('stop').addEventListener('click', () => controller?.abort());
  $('new-chat').addEventListener('click', startNewChat);
  $('new-chat-2').addEventListener('click', startNewChat);
  $('menu').addEventListener('click', openDrawer);
  $('scrim').addEventListener('click', closeDrawer);
  $('open-settings').addEventListener('click', openSettings);
  $('open-settings-2').addEventListener('click', openSettings);
  $('close-settings').addEventListener('click', closeSettings);
  initTools({ send: (t, o) => send(t, o), busy: () => !!controller });
  $('tools-btn').addEventListener('click', () => openTools());
  $('scan-btn').addEventListener('click', () => openTools('scan'));
  setupMic();
  setupLength();
  // Private chat: a dot in the menu when a teacher has written.
  const dot = $('pchat-dot');
  onChatUnread((n) => (dot.hidden = n === 0));
  $('open-pchat').addEventListener('click', () => {
    closeDrawer();
    openTools('chat');
  });
  let checking = false;
  const checkChats = async () => {
    const chat = await import('./chat/chat');
    feastAlert();
    const fw = feastWatch();
    if (!(await chat.getRooms()).length) return setWatch({ device: '', rooms: [], tasks: [], feasts: fw.feasts }, fw.on);
    import('./chat/call').then((c) => c.watchCalls(`Br. ${STUDENT.name}`)).catch(() => {});
    if (checking || (toolsOpen() && !document.hidden)) return;
    checking = true;
    try {
      const me = await chat.getMe(`Br. ${STUDENT.name}`);
      const { unread, fresh } = await chat.pollAll(me);
      dot.hidden = unread === 0;
      // Alert for new messages and tasks (the phone's background checker covers the time the app is closed).
      for (const { room, msg } of fresh.slice(-3)) {
        notify(room.label || msg.name, `${room.label && room.label !== msg.name ? msg.name + ': ' : ''}${chat.preview(msg)}`, 'chat', 1000);
      }
      const rooms = await chat.getRooms();
      for (const r of rooms) if (r.lastId) markSeen(r.code, r.lastId);
      setWatch({ ...(await chat.watchData(me)), feasts: fw.feasts }, rooms.length > 0 || fw.on);
    } finally {
      checking = false;
    }
  };
  if (cloudOn()) {
    setTimeout(cloudSync, 3000);
    setInterval(cloudSync, 30 * 60_000);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && cloudSync());
  }
  setTimeout(() => checkChats().catch(() => {}), 2500);
  // Feast-day alerts need permission to show notifications (the website asks when the first question is sent).
  if (calSettings().alerts && (isAndroidApp() || isDesktopApp())) setTimeout(() => askNotify(), 4000);
  setInterval(() => checkChats().catch(() => {}), 60_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && checkChats().catch(() => {}));
}

// ---------------- Opening animation ----------------
fillLogos();
{
  const intro = document.getElementById('intro');
  if (cloudOn()) applyAccount(getAccount());
  const hello = document.getElementById('intro-hello');
  if (hello) hello.textContent = `${greeting()}, ${STUDENT.name}`;
  const lockHello = document.getElementById('lock-hello');
  if (lockHello) lockHello.textContent = `Welcome back, ${STUDENT.name}. Enter your passcode to continue.`;
  const quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => intro?.classList.add('done'), quick ? 0 : 1900);
  setTimeout(() => intro?.remove(), quick ? 300 : 2500);
}

// ---------------- Boot ----------------
if (cloudOn()) {
  applyAccount(getAccount());
  if (isRecoveryLink()) client().then(() => showAccount($('lock'), startApp, 'recovery'));
  else if (getAccount()) enterAccount(getAccount()!.id).then((moved) => (moved ? location.reload() : startApp()));
  else
    showAccount($('lock'), async () => {
      if (await enterAccount(getAccount()!.id)) return location.reload();
      applyAccount(getAccount());
      startApp();
    });
} else if (localStorage.getItem(UNLOCK_KEY) === PASSCODE_HASH) startApp();
else showLock();

// ---------------- Android back button ----------------
// Back closes Settings or the chat list first; on the main screen it leaves the app (keeping it in memory).
if (isAndroidApp()) {
  import('@capacitor/app').then(({ App }) => {
    App.addListener('backButton', () => {
      if (toolsOpen()) closeTools();
      else if (!$('settings').hidden) closeSettings();
      else if (document.body.classList.contains('drawer-open')) closeDrawer();
      else App.minimizeApp();
    });
  });
}
