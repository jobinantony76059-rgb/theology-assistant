// The Tools panel (the + button next to the message box): Homily, Summarize, Writing & tone, My files.
import { icons } from '../icons';
import type { Passage } from '../library/library';
import { ACCEPT, addBook, bookText, deleteBook, getBook, listBooks, type BookMeta } from './books';
import { findReading } from './bible';
import { AUDIENCES, COMPACT_MAX, FULL_MAX, MINUTES, STYLES, homilyPrompt, summaryPrompt, tonePrompt } from './prompts';

export interface SendOptions {
  /** What the chat shows instead of the long instructions. */
  display?: string;
  /** Shorter version of the request for small offline models. */
  compact?: string;
  /** Passages to give the AI (instead of searching). */
  passages?: Passage[];
  /** Text to search the library and files with; omit to skip searching. */
  searchText?: string;
}
type Send = (text: string, opts: SendOptions) => void;

type View = 'home' | 'homily' | 'summary' | 'tone' | 'files';
const TITLES: Record<View, string> = {
  home: 'Tools',
  homily: 'Homily builder',
  summary: 'Summarize',
  tone: 'Writing & tone',
  files: 'My files',
};

let sendFn: Send;
let isBusy: () => boolean;
const state = { minutes: 8, audience: AUDIENCES[0], style: 'Formal' as string };

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const size = (n: number) => (n > 1e6 ? (n / 1e6).toFixed(1) + 'M' : Math.max(1, Math.round(n / 1000)) + 'k') + ' characters';

export function initTools(opts: { send: Send; busy: () => boolean }) {
  sendFn = opts.send;
  isBusy = opts.busy;
  const sheet = document.createElement('div');
  sheet.id = 'tools-sheet';
  sheet.className = 'sheet';
  sheet.hidden = true;
  sheet.innerHTML = `
    <div class="sheet-scrim" data-close></div>
    <section class="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <header class="sheet-head">
        <button class="icon-btn" id="sheet-back" aria-label="Back" hidden>${icons.back}</button>
        <h2 id="sheet-title">Tools</h2>
        <button class="icon-btn" data-close aria-label="Close">${icons.close}</button>
      </header>
      <div class="sheet-body" id="sheet-body"></div>
    </section>`;
  document.body.appendChild(sheet);
  sheet.addEventListener('click', (e) => {
    if ((e.target as Element).closest('[data-close]')) closeTools();
  });
  $('#sheet-back', sheet).onclick = () => show('home');
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sheet.hidden) closeTools();
  });
}

export function openTools(view: View = 'home') {
  $('#tools-sheet').hidden = false;
  document.body.classList.add('sheet-open');
  show(view);
}

export function closeTools() {
  $('#tools-sheet').hidden = true;
  document.body.classList.remove('sheet-open');
}

export function toolsOpen() {
  return !$('#tools-sheet').hidden;
}

function show(view: View) {
  $('#sheet-title').textContent = TITLES[view];
  $('#sheet-back').hidden = view === 'home';
  const body = $('#sheet-body');
  body.className = `sheet-body view-${view}`;
  ({ home, homily, summary, tone, files })[view](body);
  body.scrollTop = 0;
}

function submit(text: string, opts: SendOptions) {
  if (isBusy()) return;
  closeTools();
  sendFn(text, opts);
}

// ---------------- Home ----------------
function home(body: HTMLElement) {
  const items: [View, string, string, string][] = [
    ['homily', 'cross', 'Homily builder', 'From a reading: 5, 8 or 10 minutes, for any audience'],
    ['summary', 'list', 'Summarize', 'Thesis, key points, terms and questions'],
    ['tone', 'wand', 'Writing & tone', 'Formal, casual, concise, persuasive, or fix grammar'],
    ['files', 'file', 'My files', 'Add PDF, Word or text files to ask about them'],
  ];
  body.innerHTML = `<div class="tool-grid">${items
    .map(
      ([v, ic, t, d], i) => `<button class="tool-card" data-view="${v}" style="--i:${i}">
        <span class="tool-ico">${icons[ic as keyof typeof icons]}</span>
        <span class="tool-txt"><b>${t}</b><span>${d}</span></span></button>`,
    )
    .join('')}</div>`;
  body.querySelectorAll<HTMLButtonElement>('.tool-card').forEach((b) => (b.onclick = () => show(b.dataset.view as View)));
}

const segmented = (name: string, values: readonly (string | number)[], current: string | number, fmt = (v: string | number) => String(v)) =>
  `<div class="seg" role="radiogroup" data-name="${name}">${values
    .map((v) => `<button type="button" role="radio" aria-checked="${v === current}" data-v="${v}">${esc(fmt(v))}</button>`)
    .join('')}</div>`;

function wireSeg(root: HTMLElement, onPick: (name: string, v: string) => void) {
  root.querySelectorAll<HTMLElement>('.seg').forEach((seg) =>
    seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.onclick = () => {
        seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        onPick(seg.dataset.name!, b.dataset.v!);
      };
    }),
  );
}

// ---------------- Homily ----------------
function homily(body: HTMLElement) {
  body.innerHTML = `
    <form class="tool-form" id="homily-form">
      <label class="field">Reading
        <input id="h-reading" required placeholder="e.g. Luke 15:11-32 — or paste the reading" autocomplete="off" />
      </label>
      <div class="field">Length ${segmented('minutes', MINUTES, state.minutes, (v) => `${v} min`)}</div>
      <label class="field">Audience
        <select id="h-audience">${AUDIENCES.map((a) => `<option${a === state.audience ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select>
      </label>
      <label class="field"><span>Notes <span class="opt">(optional)</span></span>
        <textarea id="h-notes" rows="2" placeholder="Feast day, theme, a story to include…"></textarea>
      </label>
      <p class="small muted" id="h-status"></p>
      <button class="btn primary wide" type="submit">${icons.sparkle} Write homily</button>
    </form>`;
  wireSeg(body, (_, v) => (state.minutes = Number(v)));
  const form = $<HTMLFormElement>('#homily-form', body);
  setTimeout(() => $<HTMLInputElement>('#h-reading', body).focus(), 50);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const reading = $<HTMLInputElement>('#h-reading', body).value.trim();
    const notes = $<HTMLTextAreaElement>('#h-notes', body).value.trim();
    state.audience = $<HTMLSelectElement>('#h-audience', body).value;
    if (!reading) return;
    const status = $('#h-status', body);
    status.textContent = 'Finding the reading in the library…';
    let found = null;
    try {
      found = reading.length < 40 ? await findReading(reading) : null;
    } catch {
      /* library not reachable: write without the text */
    }
    const pasted = reading.length >= 40;
    const label = found?.label ?? (pasted ? 'the reading below' : reading);
    const base = { minutes: state.minutes, audience: state.audience, notes };
    let full = homilyPrompt({ ...base, reading: label, haveText: !!found });
    let compact = full;
    if (pasted) {
      full += `\n\nThe reading:\n"""\n${reading.slice(0, FULL_MAX)}\n"""`;
      compact += `\n\nThe reading:\n"""\n${reading.slice(0, COMPACT_MAX)}\n"""`;
    }
    const passages = found ? [...found.bible.slice(0, 3), ...found.catena].slice(0, 5) : undefined;
    const shown = pasted ? reading.slice(0, 60).replace(/\s+/g, ' ') + '…' : label;
    submit(full, {
      display: `Homily · ${shown} · ${state.minutes} min · ${state.audience}${notes ? `\n${notes}` : ''}`,
      compact,
      passages,
      searchText: found ? undefined : pasted ? reading.slice(0, 300) : reading,
    });
  };
}

// ---------------- Summarize ----------------
async function summary(body: HTMLElement) {
  const books = await listBooks();
  body.innerHTML = `
    <form class="tool-form" id="sum-form">
      ${
        books.length
          ? `<label class="field">From my files
              <select id="s-file"><option value="">— Paste text instead —</option>${books
                .map((b) => `<option value="${b.id}">${esc(b.name)}</option>`)
                .join('')}</select></label>`
          : ''
      }
      <label class="field" id="s-text-wrap">Text to summarize
        <textarea id="s-text" rows="8" placeholder="Paste an article, chapter or notes…"></textarea>
      </label>
      <p class="small muted" id="s-status"></p>
      <button class="btn primary wide" type="submit">${icons.list} Summarize</button>
    </form>`;
  const fileSel = $<HTMLSelectElement>('#s-file', body);
  if (fileSel) fileSel.onchange = () => ($('#s-text-wrap', body).hidden = !!fileSel.value);
  $<HTMLFormElement>('#sum-form', body).onsubmit = async (e) => {
    e.preventDefault();
    if (fileSel?.value) return summarizeFile(fileSel.value);
    const text = $<HTMLTextAreaElement>('#s-text', body).value.trim();
    if (text.length < 40) {
      $('#s-status', body).textContent = 'Please paste a longer text (at least a few sentences).';
      return;
    }
    submit(summaryPrompt('', text, FULL_MAX), {
      display: `Summarize: “${text.slice(0, 80).replace(/\s+/g, ' ')}${text.length > 80 ? '…' : ''}”`,
      compact: summaryPrompt('', text, COMPACT_MAX),
    });
  };
}

async function summarizeFile(id: string) {
  const book = await getBook(id);
  if (!book) return;
  const full = bookText(book.chunks, FULL_MAX);
  const small = bookText(book.chunks, COMPACT_MAX);
  submit(summaryPrompt(book.meta.name, full.text, FULL_MAX), {
    display: `Summarize my file: ${book.meta.name}${full.cut ? '\n(Long file: the first part was summarized.)' : ''}`,
    compact: summaryPrompt(book.meta.name, small.text, COMPACT_MAX),
  });
}

// ---------------- Writing & tone ----------------
function tone(body: HTMLElement) {
  body.innerHTML = `
    <form class="tool-form" id="tone-form">
      <label class="field">Your text
        <textarea id="t-text" rows="8" placeholder="Paste a letter, email, essay paragraph…" required></textarea>
      </label>
      <div class="field">Make it ${segmented('style', STYLES, state.style)}</div>
      <button class="btn primary wide" type="submit">${icons.wand} Rewrite</button>
    </form>`;
  wireSeg(body, (_, v) => (state.style = v));
  setTimeout(() => $<HTMLTextAreaElement>('#t-text', body).focus(), 50);
  $<HTMLFormElement>('#tone-form', body).onsubmit = (e) => {
    e.preventDefault();
    const text = $<HTMLTextAreaElement>('#t-text', body).value.trim();
    if (!text) return;
    submit(tonePrompt(state.style, text, FULL_MAX), {
      display: `${state.style === 'Fix grammar' ? 'Fix grammar' : `Make it ${state.style.toLowerCase()}`}: “${text
        .slice(0, 80)
        .replace(/\s+/g, ' ')}${text.length > 80 ? '…' : ''}”`,
      compact: tonePrompt(state.style, text, COMPACT_MAX),
    });
  };
}

// ---------------- My files ----------------
async function files(body: HTMLElement) {
  body.innerHTML = `
    <p class="small muted">Files stay on this device. When you ask a question, the app searches them, and only the few
      matching passages are sent with your question (just like library passages).</p>
    <label class="btn primary wide upload-btn">${icons.upload} Add PDF, Word or text file
      <input type="file" id="f-input" accept="${ACCEPT}" multiple hidden />
    </label>
    <p class="small muted" id="f-status" role="status"></p>
    <div class="file-list" id="f-list"></div>`;
  const list = $('#f-list', body);
  const status = $('#f-status', body);
  const render = async () => {
    const books = await listBooks();
    list.innerHTML = books.length
      ? books.map((b) => fileRow(b)).join('')
      : `<p class="small muted center">No files yet.</p>`;
    list.querySelectorAll<HTMLButtonElement>('[data-sum]').forEach((b) => (b.onclick = () => summarizeFile(b.dataset.sum!)));
    list.querySelectorAll<HTMLButtonElement>('[data-del]').forEach(
      (b) =>
        (b.onclick = async () => {
          const name = books.find((x) => x.id === b.dataset.del)?.name ?? 'this file';
          if (!confirm(`Remove "${name}" from this device?`)) return;
          await deleteBook(b.dataset.del!);
          render();
        }),
    );
  };
  $<HTMLInputElement>('#f-input', body).onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    for (const file of Array.from(input.files ?? [])) {
      status.className = 'small muted';
      status.textContent = `Reading ${file.name}…`;
      try {
        const meta = await addBook(file, (s) => (status.textContent = `${file.name}: ${s}`));
        status.className = 'small ok';
        status.textContent = `Added ${meta.name} (${meta.parts} ${meta.parts === 1 ? "passage" : "passages"}).`;
      } catch (err: any) {
        status.className = 'small bad';
        status.textContent = `${file.name}: ${err?.message ?? err}`;
      }
      await render();
    }
    input.value = '';
  };
  await render();
}

function fileRow(b: BookMeta) {
  return `<div class="file-row">
    <span class="file-ico">${icons.file}</span>
    <span class="file-txt"><b>${esc(b.name)}</b><span class="small muted">${size(b.chars)} · added ${new Date(b.added).toLocaleDateString()}</span></span>
    <button class="btn sm" data-sum="${b.id}">Summarize</button>
    <button class="icon-btn" data-del="${b.id}" aria-label="Remove ${esc(b.name)}">${icons.trash}</button>
  </div>`;
}
