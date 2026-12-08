// Find a Bible reading (and Catena Aurea comments on it) in the built-in library.
// The library uses the Douay-Rheims book names, so common modern names are mapped to them.
import { LIBRARY_BASE, getPassagesByIds, type Passage } from '../library/library';

type Ref = [id: number, book: string, chapter: number, vs: number, ve: number, kind: 'b' | 'c'];

const ALIASES: Record<string, string> = {
  gen: 'Genesis', ex: 'Exodus', exod: 'Exodus', lev: 'Leviticus', num: 'Numbers', deut: 'Deuteronomy', dt: 'Deuteronomy',
  joshua: 'Josue', josh: 'Josue', judg: 'Judges',
  '1 samuel': '1 Kings', '2 samuel': '2 Kings', '1 sam': '1 Kings', '2 sam': '2 Kings',
  '1 kings': '3 Kings', '2 kings': '4 Kings', '1 kgs': '3 Kings', '2 kgs': '4 Kings',
  '1 chronicles': '1 Paralipomenon', '2 chronicles': '2 Paralipomenon', '1 chr': '1 Paralipomenon', '2 chr': '2 Paralipomenon',
  ezra: '1 Esdras', nehemiah: '2 Esdras', neh: '2 Esdras', tobit: 'Tobias', tob: 'Tobias', esth: 'Esther',
  psalm: 'Psalms', ps: 'Psalms', psa: 'Psalms', prov: 'Proverbs', eccl: 'Ecclesiastes', qoheleth: 'Ecclesiastes',
  'song of songs': 'Canticle of Canticles', 'song of solomon': 'Canticle of Canticles', song: 'Canticle of Canticles',
  wis: 'Wisdom', sirach: 'Ecclesiasticus', sir: 'Ecclesiasticus',
  isaiah: 'Isaias', isa: 'Isaias', is: 'Isaias', jeremiah: 'Jeremias', jer: 'Jeremias', lam: 'Lamentations', bar: 'Baruch',
  ezekiel: 'Ezechiel', ezek: 'Ezechiel', dan: 'Daniel', hosea: 'Osee', hos: 'Osee', obadiah: 'Abdias', jonah: 'Jonas',
  micah: 'Micheas', mic: 'Micheas', habakkuk: 'Habacuc', hab: 'Habacuc', zephaniah: 'Sophonias', zeph: 'Sophonias',
  haggai: 'Aggeus', hag: 'Aggeus', zechariah: 'Zacharias', zech: 'Zacharias', malachi: 'Malachias', mal: 'Malachias',
  '1 maccabees': '1 Machabees', '2 maccabees': '2 Machabees', '1 macc': '1 Machabees', '2 macc': '2 Machabees',
  mt: 'Matthew', matt: 'Matthew', mk: 'Mark', mar: 'Mark', lk: 'Luke', jn: 'John', joh: 'John',
  rom: 'Romans', '1 cor': '1 Corinthians', '2 cor': '2 Corinthians', gal: 'Galatians', eph: 'Ephesians',
  phil: 'Philippians', col: 'Colossians', '1 thess': '1 Thessalonians', '2 thess': '2 Thessalonians',
  '1 tim': '1 Timothy', '2 tim': '2 Timothy', tit: 'Titus', philem: 'Philemon', heb: 'Hebrews', jas: 'James',
  '1 pet': '1 Peter', '2 pet': '2 Peter', '1 jn': '1 John', '2 jn': '2 John', '3 jn': '3 John',
  revelation: 'Apocalypse', revelations: 'Apocalypse', rev: 'Apocalypse', apoc: 'Apocalypse',
};

let refsPromise: Promise<Ref[]> | null = null;
function loadRefs(): Promise<Ref[]> {
  refsPromise ??= fetch(`${LIBRARY_BASE}refs.json`).then((r) => {
    if (!r.ok) throw new Error('refs ' + r.status);
    return r.json();
  });
  refsPromise.catch(() => (refsPromise = null));
  return refsPromise;
}

export interface Reading {
  book: string;
  chapter: number;
  endChapter: number;
  vs: number; // 0 = whole chapter
  ve: number;
}

/** Understand "Luke 15:11-32", "Lk 15", "1 Cor 13:1-13", "John 1:1-2:5". Returns null if it is not a reference. */
export function parseReading(input: string, books: string[]): Reading | null {
  const m = input
    .trim()
    .match(/^([1-4]?\s*[A-Za-z][A-Za-z .]*?)\.?\s*(\d+)(?:\s*[:.,]\s*(\d+)(?:\s*[-–]\s*(?:(\d+)\s*[:.]\s*)?(\d+))?)?\s*$/);
  if (!m) return null;
  const name = m[1].toLowerCase().replace(/\./g, '').replace(/^([1-4])\s*/, '$1 ').replace(/\s+/g, ' ').trim();
  const lower = new Map(books.map((b) => [b.toLowerCase(), b]));
  const book =
    ALIASES[name] ?? lower.get(name) ?? books.find((b) => b.toLowerCase().startsWith(name) && name.length >= 3);
  if (!book) return null;
  const chapter = Number(m[2]);
  const vs = m[3] ? Number(m[3]) : 0;
  const endChapter = m[4] ? Number(m[4]) : chapter;
  const ve = m[5] ? Number(m[5]) : vs ? vs : 0;
  return { book, chapter, endChapter, vs, ve: endChapter > chapter ? ve : Math.max(ve, vs) };
}

function overlaps(r: Ref, q: Reading): boolean {
  const [, book, ch, vs, ve] = r;
  if (book !== q.book || ch < q.chapter || ch > q.endChapter) return false;
  if (!q.vs) return true;
  if (!vs) return false; // chapter-wide note; only used when nothing else fits
  const start = ch === q.chapter ? q.vs : 1;
  const end = ch === q.endChapter ? q.ve : 999;
  return ve >= start && vs <= end;
}

export interface FoundReading {
  label: string; // e.g. "Luke 15:11-32 (Douay-Rheims: Luke)"
  bible: Passage[];
  catena: Passage[];
}

/** Look up a reading. Returns null when the text is not a Bible reference or the book is not in the library. */
export async function findReading(input: string): Promise<FoundReading | null> {
  const refs = await loadRefs();
  const books = [...new Set(refs.filter((r) => r[5] === 'b').map((r) => r[1]))];
  const q = parseReading(input, books);
  if (!q) return null;
  const bibleIds = refs.filter((r) => r[5] === 'b' && overlaps(r, q)).map((r) => r[0]).slice(0, 4);
  if (!bibleIds.length) return null;
  let catenaRefs = refs.filter((r) => r[5] === 'c' && overlaps(r, q));
  if (!catenaRefs.length) catenaRefs = refs.filter((r) => r[5] === 'c' && r[1] === q.book && r[2] === q.chapter && !r[3]);
  const catenaIds = catenaRefs.map((r) => r[0]).slice(0, 2);
  const [bible, catena] = await Promise.all([getPassagesByIds(bibleIds), getPassagesByIds(catenaIds)]);
  const verses = q.vs ? `:${q.vs}${q.endChapter > q.chapter ? `-${q.endChapter}:${q.ve}` : q.ve > q.vs ? `-${q.ve}` : ''}` : '';
  return { label: `${q.book} ${q.chapter}${verses}`, bible, catena };
}
