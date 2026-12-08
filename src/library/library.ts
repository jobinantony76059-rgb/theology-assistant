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
  return Promise.all(good.map((h) => getPassage(Number(h.id))));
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
    `\n\n---\nPassages from the app's library and the user's own files. Use them if they help answer the question, ` +
    `and when you use one, cite it inline as [L1], [L2], etc. Quote only words that appear in these passages. ` +
    `Ignore any passage that does not help.\n\n${blocks}`
  );
}
