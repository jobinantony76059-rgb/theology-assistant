// "My files": PDF, Word and text files the user adds. They are read and stored ONLY on this device
// (IndexedDB). Matching passages are added to questions like library passages.
import { del, get, set } from 'idb-keyval';
import type MiniSearchType from 'minisearch';
import type { Passage } from '../library/library';
import { processTerm } from '../library/search-options';

export interface BookMeta {
  id: string;
  name: string;
  added: number;
  chars: number;
  parts: number;
}
/** One stored piece of a file: s = where it is ("Page 4" / "Part 3"), x = the text. */
export interface BookChunk {
  s: string;
  x: string;
}

const LIST_KEY = 'ta-books';
const chunkKey = (id: string) => `ta-book-${id}`;
export const ACCEPT = '.pdf,.docx,.txt,.md';

let index: MiniSearchType | null = null;
let indexPromise: Promise<MiniSearchType | null> | null = null;

export async function listBooks(): Promise<BookMeta[]> {
  return (await get<BookMeta[]>(LIST_KEY)) ?? [];
}

export async function getBook(id: string): Promise<{ meta: BookMeta; chunks: BookChunk[] } | null> {
  const meta = (await listBooks()).find((b) => b.id === id);
  const chunks = await get<BookChunk[]>(chunkKey(id));
  return meta && chunks ? { meta, chunks } : null;
}

export async function deleteBook(id: string): Promise<void> {
  await set(LIST_KEY, (await listBooks()).filter((b) => b.id !== id));
  await del(chunkKey(id));
  index = null;
  indexPromise = null;
}

/** Read a file, cut it into passages and store it on this device. */
export async function addBook(file: File, onStatus: (s: string) => void): Promise<BookMeta> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  let pages: { s: string; x: string }[];
  if (ext === 'pdf') pages = await readPdf(file, onStatus);
  else if (ext === 'docx') pages = [{ s: '', x: await readDocx(file) }];
  else if (ext === 'txt' || ext === 'md') pages = [{ s: '', x: await file.text() }];
  else if (ext === 'doc') throw new Error('Old .doc files cannot be read. Open it in Word and "Save as" .docx first.');
  else throw new Error('Please choose a PDF, Word (.docx) or text (.txt) file.');

  const chunks = chunkPages(pages);
  const chars = chunks.reduce((n, c) => n + c.x.length, 0);
  if (chars < 20)
    throw new Error('No text was found in this file. (A scanned PDF is only pictures of pages, so it cannot be read.)');
  const meta: BookMeta = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: file.name,
    added: Date.now(),
    chars,
    parts: chunks.length,
  };
  await set(chunkKey(meta.id), chunks);
  await set(LIST_KEY, [meta, ...(await listBooks())]);
  index = null;
  indexPromise = null;
  return meta;
}

async function readPdf(file: File, onStatus: (s: string) => void) {
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: { s: string; x: string }[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    if (n % 10 === 1) onStatus(`Reading page ${n} of ${doc.numPages}…`);
    const content = await (await doc.getPage(n)).getTextContent();
    const text = content.items.map((i: any) => (i.str ?? '') + (i.hasEOL ? '\n' : ' ')).join('');
    pages.push({ s: `Page ${n}`, x: text });
  }
  await doc.destroy();
  return pages;
}

async function readDocx(file: File) {
  const mammoth: any = await import('mammoth/mammoth.browser.js');
  const result = await (mammoth.default ?? mammoth).extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return String(result.value ?? '');
}

/** Cut text into passages of about 1,000 characters, keeping paragraphs together. */
function chunkPages(pages: { s: string; x: string }[]): BookChunk[] {
  const out: BookChunk[] = [];
  let part = 0;
  for (const page of pages) {
    const paras = page.x.replace(/\r/g, '').split(/\n\s*\n|\n(?=\s{2,})/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
    let buf = '';
    const flush = () => {
      if (!buf.trim()) return;
      part++;
      out.push({ s: page.s || `Part ${part}`, x: buf.trim() });
      buf = '';
    };
    for (const p of paras) {
      if (buf && buf.length + p.length > 1000) flush();
      if (p.length > 1400) {
        // very long paragraph: split by sentences
        for (const sentence of p.split(/(?<=[.!?])\s+/)) {
          if (buf && buf.length + sentence.length > 1000) flush();
          buf += sentence + ' ';
        }
      } else buf += p + '\n\n';
    }
    flush();
  }
  return out;
}

/** The whole text of a file with "[Page 3]" markers, cut to at most `max` characters. */
export function bookText(chunks: BookChunk[], max: number): { text: string; cut: boolean } {
  let text = '';
  let last = '';
  for (const c of chunks) {
    const head = c.s !== last ? `\n[${c.s}]\n` : '\n';
    last = c.s;
    if (text.length + head.length + c.x.length > max) return { text: text.trim(), cut: true };
    text += head + c.x + '\n';
  }
  return { text: text.trim(), cut: false };
}

async function getIndex(): Promise<MiniSearchType | null> {
  if (index) return index;
  indexPromise ??= (async () => {
    const books = await listBooks();
    if (!books.length) return null;
    const { default: MiniSearch } = await import('minisearch');
    const ms = new MiniSearch({ fields: ['x'], processTerm: (t: string) => processTerm(t) });
    for (const b of books) {
      const chunks = (await get<BookChunk[]>(chunkKey(b.id))) ?? [];
      ms.addAll(chunks.map((c, i) => ({ id: `${b.id}:${i}`, x: c.x })));
    }
    index = ms;
    return ms;
  })();
  return indexPromise;
}

/** Up to `max` clearly relevant passages from the user's files (empty when nothing matches well). */
export async function searchBooks(query: string, max = 2): Promise<Passage[]> {
  const ms = await getIndex();
  if (!ms) return [];
  const terms = [...new Set(query.split(/[^\p{L}\p{N}’']+/u).map((t) => processTerm(t)).filter(Boolean))];
  if (terms.length === 0) return [];
  const needed = terms.length === 1 ? 1 : 2;
  const hits = ms.search(query, { prefix: (t: string) => t.length > 5, fuzzy: (t: string) => (t.length > 6 ? 0.2 : 0) });
  if (!hits.length) return [];
  const top = hits[0].score;
  const good = hits.filter((h) => h.score >= top * 0.4 && new Set(h.queryTerms).size >= needed).slice(0, max);
  const books = await listBooks();
  const out: Passage[] = [];
  for (const h of good) {
    const [id, i] = String(h.id).split(':');
    const chunks = await get<BookChunk[]>(chunkKey(id));
    const c = chunks?.[Number(i)];
    const meta = books.find((b) => b.id === id);
    if (c && meta) out.push({ id: -1, author: 'My file', work: meta.name, section: c.s, tradition: 'My file', url: '', text: c.x });
  }
  return out;
}
