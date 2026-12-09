import type MiniSearchType from 'minisearch';
import { INDEX_OPTIONS, searchOptionsFor, expandQuery, processTerm } from './search-options';

/** Where the library files live. (The Android app will point this at the website.) */
export const LIBRARY_BASE = `${import.meta.env.BASE_URL}library/`;

export interface Passage {
  id: number;
  author: string;
  work: string;
  section: string;
  tradition: string;
  url: string;
  text: string;
}

interface Meta {
  version: string;
  count: number;
  shardSize: number;
  works: { author: string; work: string; tradition: string; passages: number }[];
}

type State = 'idle' | 'loading' | 'ready' | 'error';
let state: State = 'idle';
let meta: Meta | null = null;
let index: MiniSearchType | null = null;
let loading: Promise<void> | null = null;
const shards = new Map<number, Promise<any[]>>();

export function libraryState(): State {
  return state;
}

export async function getMeta(): Promise<Meta> {
  if (meta) return meta;
  const res = await fetch(`${LIBRARY_BASE}meta.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error('library meta ' + res.status);
  meta = (await res.json()) as Meta;
  return meta;
}

/** Download the search index in the background (about 1.6 MB, cached after the first time). */
export function loadLibrary(): Promise<void> {
  if (loading) return loading;
  state = 'loading';
  loading = (async () => {
    const m = await getMeta();
    const [{ default: MiniSearch }, res] = await Promise.all([
      import('minisearch'),
      fetch(`${LIBRARY_BASE}index.json?v=${m.version}`),
    ]);
    if (!res.ok) throw new Error('library index ' + res.status);
    index = await MiniSearch.loadJSONAsync(await res.text(), INDEX_OPTIONS);
    state = 'ready';
  })().catch((e) => {
    console.warn('Library failed to load', e);
    state = 'error';
    loading = null;
  });
  return loading;
}

function shard(n: number): Promise<any[]> {
  if (!shards.has(n)) {
    shards.set(
      n,
      fetch(`${LIBRARY_BASE}shards/s${n}.json?v=${meta!.version}`).then((r) => {
        if (!r.ok) throw new Error('shard ' + r.status);
        return r.json();
      }),
    );
  }
  return shards.get(n)!;
}

async function getPassage(id: number): Promise<Passage> {
  const size = meta!.shardSize;
  const p = (await shard(Math.floor(id / size)))[id % size];
  return { id, author: p.a, work: p.w, section: p.s, tradition: p.t, url: p.u, text: p.x };
}

/** Fetch passages by id (used by the homily tool to get the reading itself). */
export async function getPassagesByIds(ids: number[]): Promise<Passage[]> {
  await getMeta();
  return Promise.all(ids.map((id) => getPassage(id)));
}

/**
 * Find up to `max` clearly relevant passages for a question.
 * Weak matches are dropped so that, e.g., "rewrite my email" gets no passages.
 */
export async function searchLibrary(query: string, max = 5): Promise<Passage[]> {
  if (state !== 'ready' || !index) return [];
  const content = [...new Set(query.split(/[^\p{L}\p{N}’']+/u).map((t) => processTerm(t)).filter(Boolean))];
  if (content.length === 0) return [];
  // A long request with only one meaningful word (e.g. "rewrite my email, I will be late") is not a study question.
  if (content.length === 1 && query.trim().split(/\s+/).length > 6) return [];
  const needed = content.length === 1 ? 1 : 2;
  const hits = index.search(expandQuery(query), searchOptionsFor(query));
  if (hits.length === 0) return [];
  const top = hits[0].score;
  const good = hits
    .filter((h) => h.score >= top * 0.4 && new Set(h.queryTerms).size >= needed)
    .slice(0, max);
  const found = await Promise.all(good.map((h) => getPassage(Number(h.id))));
  return found.filter((p) => isAbout(p, content as string[]));
}

/**
 * Keyword search often finds passages that only mention the words in passing (for example a dictionary
 * entry on the "Apostleship of Prayer" for "who are the 12 apostles"). Such passages pull the AI off the
 * question, so a passage is kept only when its title is about the question, or its text uses every
 * question word at least three times.
 */
function isAbout(p: Passage, terms: string[]): boolean {
  if (!p?.text || /[\u0000-\u0008]/.test(p.text)) return false;
  const stems = terms.map((t) => t.slice(0, Math.max(4, Math.min(6, t.length - 1))));
  const title = `${p.work} ${p.section}`.toLowerCase();
  const body = p.text.toLowerCase();
  const inTitle = stems.filter((s) => title.includes(s)).length;
  if (inTitle >= Math.min(2, stems.length) || (inTitle && stems.length === 1)) return true;
  const count = (s: string) => body.split(s).length - 1;
  // Every word must appear often, and the passage must be dense with them (not one long text that mentions them in passing).
  const hits = stems.map(count);
  return hits.every((n) => n >= 3) && hits.reduce((a, b) => a + b, 0) / Math.max(1, body.length / 1000) >= 6;
}

/** Text block added to the question sent to the AI (never stored in chat history). */
export function passagesPrompt(passages: Passage[]): string {
  if (!passages.length) return '';
  const blocks = passages
    .map(
      (p, i) =>
        `[L${i + 1}] ${p.author}, ${p.work}, ${p.section} (${p.tradition})\n"""${p.text}"""`,
    )
    .join('\n\n');
  return (
    `\n\n---\nPassages found automatically by keyword search in the app's library and the user's own files. ` +
    `Some may be off-topic. Use a passage only if it is really about the question above, and then cite it inline as [L1], [L2], etc. ` +
    `Quote only words that appear in these passages. Silently ignore every passage that is not about the question; ` +
    `never let a passage change the subject.\n\n${blocks}\n---\nNow answer the question above.`
  );
}
