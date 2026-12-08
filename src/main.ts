import './style.css';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { PASSCODE_HASH, SYSTEM_PROMPT, STYLE_NOTES, HISTORY_TURNS, currentFacts } from './config';
import { ask, type Mode } from './providers';
import { hasAnyKey, hasBrain, isAndroidApp, isApp, isDesktopApp, loadSettings } from './settings';
import { Chat, LibraryRef, StoredMessage, loadChats, newChat, saveChats } from './storage';
import { libraryState, loadLibrary, passagesPrompt, searchLibrary } from './library/library';
import { renderSettings } from './settings-view';
import { registerSW } from 'virtual:pwa-register';
import { icons } from './icons';
import { initTools, openTools, closeTools, toolsOpen, type SendOptions } from './tools/tools-view';
import { searchBooks } from './tools/books';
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

export function lockApp() {
  localStorage.removeItem(UNLOCK_KEY);
  location.reload();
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
  if (m.role === 'user') bubble.textContent = m.display ?? m.content;
  else bubble.innerHTML = md(m.content);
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
  }
  meta.appendChild(row);
  return meta;
}

const SUGGESTIONS = [
  'Explain the Trinity in simple words.',
  'What are Aquinas’s five ways?',
  'Summarize the main teachings of Vatican II.',
  'How do Catholics and Orthodox differ on the filioque?',
];

function renderMessages() {
  const el = messagesEl();
  el.innerHTML = '';
  if (current.messages.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.innerHTML = `
      <img src="icon.svg" alt="" width="52" height="52" class="empty-logo" />
      <h2>What shall we study today?</h2>
      ${hasBrain(loadSettings()) ? '' : '<p class="notice">First, add a free API key in <button class="link-btn" id="go-settings">Settings</button></p>'}
      <div class="suggestions">${SUGGESTIONS.map((s, i) => `<button class="suggestion" style="--i:${i}"><span>${escapeHtml(s)}</span>${icons.arrowUp}</button>`).join('')}</div>`;
    el.appendChild(empty);
    el.querySelectorAll<HTMLButtonElement>('.suggestion').forEach((b) =>
      b.addEventListener('click', () => send(b.querySelector('span')?.textContent || '')),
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

// ---------------- Sending a question ----------------
async function send(text: string, opts: SendOptions = { searchText: text }) {
  text = text.trim();
  if (!text || controller) return;
  if (!hasBrain(loadSettings())) {
    openSettings();
    return;
  }
  const input = $<HTMLTextAreaElement>('input');
  input.value = '';
  autoGrow();

  const shown = (opts.display ?? text).split('\n')[0];
  if (current.messages.length === 0) current.title = shown.length > 48 ? shown.slice(0, 48) + '…' : shown;
  const userMsg: StoredMessage = { role: 'user', content: text };
  if (opts.display) userMsg.display = opts.display;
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
  const history = recent.map((m, i) => ({
    role: m.role,
    content: m.role === 'user' && m.display && i < recent.length - 1 ? m.display : m.content,
  }));
  if (history[0]?.role === 'assistant') history.shift();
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
      history[history.length - 1] = { role: 'user', content: text + passagesPrompt(passages) };
      compact[compact.length - 1] = { role: 'user', content: compactText + passagesPrompt(passages.slice(0, 2)) };
      answer.library = passages.map((p, i) => ({
        n: i + 1, author: p.author, work: p.work, section: p.section,
        tradition: p.tradition, url: p.url, text: p.text, cited: false,
      }));
    }
  } catch (e) {
    console.warn('Library search failed', e);
  }

  let pending = false;
  const paint = () => {
    pending = false;
    const nearBottom = messagesEl().scrollHeight - messagesEl().scrollTop - messagesEl().clientHeight < 120;
    bubble.innerHTML = md(answer.content);
    bubble.classList.add('streaming');
    if (nearBottom) messagesEl().scrollTop = messagesEl().scrollHeight;
  };

  try {
    const result = await ask({
      system: `${SYSTEM_PROMPT}\n\n${STYLE_NOTES}\n\n${currentFacts()}`,
      messages: history,
      compactMessages: compact,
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
  }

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

// ---------------- Mode badge (Online / LM Studio / Offline) ----------------
const MODE_TEXT: Record<Mode, string> = { online: 'Online', lmstudio: 'LM Studio', offline: 'Offline brain' };
function setModeBadge(mode?: Mode) {
  const s = loadSettings();
  if (!mode) {
    if (navigator.onLine && hasAnyKey(s)) mode = 'online';
    else if (s.lmstudio.enabled && !isAndroidApp()) mode = 'lmstudio';
    else if (s.offline.ready) mode = 'offline';
  }
  const b = $('mode-badge');
  b.textContent = mode ? MODE_TEXT[mode] : navigator.onLine ? 'Not set up' : 'Offline';
  b.dataset.mode = mode ?? 'none';
}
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
}

// ---------------- Boot ----------------
if (localStorage.getItem(UNLOCK_KEY) === PASSCODE_HASH) startApp();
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
