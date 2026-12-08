// The Tools panel (the + button next to the message box): Homily, Summarize, Writing & tone, My files, PDF maker, Scan.
import { icons } from '../icons';
import type { Passage } from '../library/library';
import { ACCEPT, addBook, bookText, deleteBook, getBook, listBooks, type BookMeta } from './books';
import { findReading } from './bible';
import { loadAssignment, saveAssignment, makePdf, savePdf, type Assignment } from './pdf';
import { shrinkImage, SCAN_PROMPT, type ScanImage } from './scan';
import { LIBRARY_BASE } from '../library/library';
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
  /** A photo for the AI to look at (Scan). Only online AI can see pictures. */
  image?: ScanImage;
}
type Send = (text: string, opts: SendOptions) => void;

type View = 'home' | 'homily' | 'summary' | 'tone' | 'files' | 'pdf' | 'scan' | 'sources';
const TITLES: Record<View, string> = {
  home: 'Tools',
  homily: 'Homily builder',
  summary: 'Summarize',
  tone: 'Writing & tone',
  files: 'My files',
  pdf: 'PDF maker',
  scan: 'Scan',
  sources: 'Source library',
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
  ({ home, homily, summary, tone, files, pdf, scan, sources })[view](body);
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
    ['sources', 'book', 'Source library', 'Browse Church documents, the Bible, Fathers and books in the app'],
    ['scan', 'camera', 'Scan', 'Photo of a church object, icon, vestment or symbol: what is it?'],
    ['pdf', 'pdf', 'PDF maker', 'Put answers together into an assignment PDF'],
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

// ---------------- PDF maker ----------------
async function pdf(body: HTMLElement) {
  const a = await loadAssignment();
  const save = () => saveAssignment(a);
  body.innerHTML = `
    <form class="tool-form" id="pdf-form">
      <label class="field">Title
        <input id="p-title" value="${esc(a.title)}" placeholder="e.g. The Holy Spirit in the Life of the Church" /></label>
      <label class="field">Subtitle (optional)
        <input id="p-sub" value="${esc(a.subtitle)}" placeholder="e.g. Assignment for Pneumatology, St. Joseph's" /></label>
      <label class="field">Your name
        <input id="p-author" value="${esc(a.author)}" /></label>
      <label class="check"><input type="checkbox" id="p-cover" ${a.cover ? 'checked' : ''}/> Add a cover page</label>
      <div class="field">Parts <span class="small muted">(tap “Add to PDF” under any answer to add it here)</span></div>
      <div class="part-list" id="p-list"></div>
      <p class="small muted" id="p-status" role="status"></p>
      <button class="btn primary wide" type="submit" id="p-make">${icons.download} Make PDF</button>
      <button class="btn wide" type="button" id="p-clear">Start a new assignment</button>
    </form>`;
  const list = $('#p-list', body);
  const status = $('#p-status', body);
  const bind = (id: string, key: 'title' | 'subtitle' | 'author') =>
    ($<HTMLInputElement>(id, body).oninput = (e) => {
      a[key] = (e.target as HTMLInputElement).value;
      save();
    });
  bind('#p-title', 'title');
  bind('#p-sub', 'subtitle');
  bind('#p-author', 'author');
  $<HTMLInputElement>('#p-cover', body).onchange = (e) => {
    a.cover = (e.target as HTMLInputElement).checked;
    save();
  };
  const render = () => {
    list.innerHTML = a.parts.length
      ? a.parts
          .map(
            (p, i) => `<div class="part-row" data-i="${i}">
          <span class="part-n">${i + 1}</span>
          <span class="part-txt"><input class="part-head" value="${esc(p.heading)}" aria-label="Heading of part ${i + 1}" />
            <span class="small muted">${esc(p.content.replace(/[#*_>`]/g, '').replace(/\s+/g, ' ').slice(0, 90))}… · ${p.content.split(/\s+/).length} words</span></span>
          <span class="part-btns">
            <button type="button" class="icon-btn" data-up aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${icons.up}</button>
            <button type="button" class="icon-btn" data-down aria-label="Move down" ${i === a.parts.length - 1 ? 'disabled' : ''}>${icons.down}</button>
            <button type="button" class="icon-btn" data-del aria-label="Remove part ${i + 1}">${icons.trash}</button>
          </span></div>`,
          )
          .join('')
      : `<p class="small muted center">Nothing added yet. Ask Theo AI a question, then tap <b>Add to PDF</b> under the answer.</p>`;
    $<HTMLButtonElement>('#p-make', body).disabled = !a.parts.length;
    list.querySelectorAll<HTMLElement>('.part-row').forEach((row) => {
      const i = Number(row.dataset.i);
      $<HTMLInputElement>('.part-head', row).oninput = (e) => {
        a.parts[i].heading = (e.target as HTMLInputElement).value;
        save();
      };
      const move = (d: number) => {
        const [p] = a.parts.splice(i, 1);
        a.parts.splice(i + d, 0, p);
        save();
        render();
      };
      $<HTMLButtonElement>('[data-up]', row).onclick = () => move(-1);
      $<HTMLButtonElement>('[data-down]', row).onclick = () => move(1);
      $<HTMLButtonElement>('[data-del]', row).onclick = () => {
        a.parts.splice(i, 1);
        save();
        render();
      };
    });
  };
  render();
  $<HTMLButtonElement>('#p-clear', body).onclick = async () => {
    if (a.parts.length && !confirm('Start a new assignment? The parts added so far will be removed.')) return;
    Object.assign(a, { title: 'Assignment', subtitle: '', parts: [] } satisfies Partial<Assignment>);
    await save();
    pdf(body);
  };
  $<HTMLFormElement>('#pdf-form', body).onsubmit = async (e) => {
    e.preventDefault();
    if (!a.parts.length) return;
    const btn = $<HTMLButtonElement>('#p-make', body);
    btn.disabled = true;
    status.className = 'small muted';
    status.textContent = 'Making the PDF…';
    try {
      const blob = await makePdf(a);
      const how = await savePdf(blob, a.title);
      status.className = 'small ok';
      status.textContent =
        how === 'shared' ? 'PDF ready. Choose where to save or send it.' : 'PDF saved to your Downloads folder.';
    } catch (err: any) {
      status.className = 'small bad';
      status.textContent = `Could not make the PDF: ${err?.message ?? err}`;
    } finally {
      btn.disabled = false;
    }
  };
}

// ---------------- Scan ----------------
function scan(body: HTMLElement) {
  let picked: ScanImage | null = null;
  body.innerHTML = `
    <p class="small muted">Take a photo of something in a church — a vestment, statue, icon, symbol, altar object or
      window — and Theo AI will tell you what it is and what it means. Scan needs the internet.</p>
    <div class="scan-pick">
      <label class="btn primary">${icons.camera} Take photo
        <input type="file" accept="image/*" capture="environment" hidden data-pick /></label>
      <label class="btn">${icons.image} Choose photo
        <input type="file" accept="image/*" hidden data-pick /></label>
    </div>
    <form class="tool-form" id="scan-form" hidden>
      <img class="scan-preview" id="sc-img" alt="Your photo" />
      <label class="field">Question (optional)
        <input id="sc-q" placeholder="What is this, and what does it mean?" /></label>
      <button class="btn primary wide" type="submit">${icons.sparkle} Tell me what this is</button>
    </form>
    <p class="small muted" id="sc-status" role="status"></p>`;
  const status = $('#sc-status', body);
  body.querySelectorAll<HTMLInputElement>('[data-pick]').forEach(
    (inp) =>
      (inp.onchange = async () => {
        const file = inp.files?.[0];
        inp.value = '';
        if (!file) return;
        status.className = 'small muted';
        status.textContent = 'Preparing the photo…';
        try {
          picked = await shrinkImage(file);
          $<HTMLImageElement>('#sc-img', body).src = `data:${picked.mime};base64,${picked.data}`;
          $('#scan-form', body).hidden = false;
          status.textContent = '';
        } catch {
          status.className = 'small bad';
          status.textContent = 'Could not open this photo. Please try another one.';
        }
      }),
  );
  $<HTMLFormElement>('#scan-form', body).onsubmit = (e) => {
    e.preventDefault();
    if (!picked) return;
    const q = $<HTMLInputElement>('#sc-q', body).value.trim();
    submit(SCAN_PROMPT + (q ? `\n\nMy question: ${q}` : ''), {
      display: `📷 ${q || 'What is this?'}`,
      image: picked,
    });
  };
}

// ---------------- Source library ----------------
interface SourceRow { w: string; a: string; t: string; s: string; u: string; n: number }
let sourceRows: SourceRow[] | null = null;
const GROUPS: [string, string, (r: SourceRow) => boolean][] = [
  ['all', 'All', () => true],
  ['church', 'Church documents', (r) => r.t === 'Magisterium'],
  ['bible', 'Bible & Aquinas', (r) => r.t === 'Catholic' && /Bible|Summa|Catena/.test(r.w)],
  ['fathers', 'Fathers', (r) => /Fathers/.test(r.t)],
  ['spirit', 'Spiritual classics', (r) => r.t === 'Catholic' && !/Bible|Summa|Catena/.test(r.w)],
  ['philo', 'Philosophy', (r) => r.t === 'Philosophy'],
  ['rel', 'World religions', (r) => ['Hinduism', 'Buddhism', 'Taoism', 'Confucianism', 'Islam'].includes(r.t)],
];
let sourceGroup = 'all';

async function sources(body: HTMLElement) {
  body.innerHTML = `
    <label class="field">Search by title, author or type
      <input id="src-q" type="search" placeholder="e.g. Lumen Gentium, John Paul II, encyclical, Ephrem…" /></label>
    <div class="seg src-groups" role="radiogroup">${GROUPS.map(
      ([k, label]) => `<button type="button" role="radio" aria-checked="${k === sourceGroup}" data-g="${k}">${label}</button>`,
    ).join('')}</div>
    <p class="small muted" id="src-count" role="status">Loading…</p>
    <div class="src-list" id="src-list"></div>`;
  try {
    sourceRows ??= (await (await fetch(`${LIBRARY_BASE}sources.json`)).json()) as SourceRow[];
  } catch {
    $('#src-count', body).textContent = 'Could not load the source list.';
    return;
  }
  const list = $('#src-list', body);
  const input = $<HTMLInputElement>('#src-q', body);
  const render = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const test = GROUPS.find(([k]) => k === sourceGroup)![2];
    const rows = sourceRows!
      .filter(test)
      .filter((r) => {
        const hay = `${r.w} ${r.a} ${r.s} ${r.t}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .sort((x, y) => (x.t === 'Magisterium' && y.t === 'Magisterium' ? yearOf(y) - yearOf(x) : 0));
    $('#src-count', body).textContent = `${rows.length} source${rows.length === 1 ? '' : 's'}`;
    list.innerHTML = rows
      .slice(0, 150)
      .map(
        (r, i) => `<div class="src-row">
          <span class="src-txt"><b>${esc(r.w)}</b>
            <span class="small muted">${esc(r.a)}${r.s ? ' · ' + esc(r.s) : ''}${r.t !== 'Magisterium' ? ' · ' + esc(r.t) + ' · ' + r.n + ' passages' : ''}</span></span>
          <span class="src-btns">
            <button type="button" class="btn sm" data-ask="${i}">Ask</button>
            ${r.u ? `<a class="icon-btn" href="${esc(r.u)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${esc(r.w)}">${icons.external}</a>` : ''}
          </span></div>`,
      )
      .join('');
    list.querySelectorAll<HTMLButtonElement>('[data-ask]').forEach((b) => {
      const r = rows[Number(b.dataset.ask)];
      b.onclick = () => {
        const q = r.t === 'Magisterium'
          ? `Explain the main teaching of “${r.w}” (${r.a}${r.s ? ', ' + r.s : ''}) and why it matters for a seminarian today.`
          : `Give me an overview of “${r.w}” by ${r.a}: its main ideas and why it matters for a Catholic seminarian.`;
        submit(q, { searchText: `${r.w} ${r.a}` });
      };
    });
  };
  input.oninput = render;
  body.querySelectorAll<HTMLButtonElement>('.src-groups button').forEach(
    (b) =>
      (b.onclick = () => {
        sourceGroup = b.dataset.g!;
        body.querySelectorAll('.src-groups button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        render();
      }),
  );
  render();
}
const yearOf = (r: SourceRow) => Number(r.s.match(/(\d{4})(?!.*\d{4})/)?.[1] ?? 0);
