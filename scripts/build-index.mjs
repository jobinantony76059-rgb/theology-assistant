// Turns library-build/out/chunks.jsonl into static files the app loads:
//   public/library/meta.json        small: version + list of works
//   public/library/index.json       keyword search index (MiniSearch)
//   public/library/shards/sN.json   passage text, 100 passages per file (loaded only when needed)
//   public/library/refs.json        Bible/Catena chapter+verse lookup (for the homily tool)
// Run with:  npm run library   (after the Python script)
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import MiniSearch from 'minisearch';
import { INDEX_OPTIONS, sourceCode } from '../src/library/search-options.ts';

const SHARD = 100;
const OUT = 'public/library';

const chunks = readFileSync('library-build/out/chunks.jsonl', 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l))
  .filter((c) => c.text.split(/\s+/).length >= 25);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/shards`, { recursive: true });

// Passage text, in shards
for (let s = 0; s * SHARD < chunks.length; s++) {
  const part = chunks.slice(s * SHARD, (s + 1) * SHARD).map((c) => ({
    a: c.author, w: c.work, s: c.section, u: c.url, t: c.tradition, x: c.text,
  }));
  writeFileSync(`${OUT}/shards/s${s}.json`, JSON.stringify(part));
}

// Search index
const ms = new MiniSearch(INDEX_OPTIONS);
ms.addAll(chunks.map((c, id) => ({ id, text: c.text, section: c.section, work: c.work, author: c.author, g: sourceCode(c.tradition, c.work) })));
const indexJson = JSON.stringify(ms);
writeFileSync(`${OUT}/index.json`, indexJson);

// Chapter/verse lookup: [id, book, chapter, verseStart, verseEnd, kind]  kind: b = Bible, c = Catena
const refs = [];
chunks.forEach((c, id) => {
  if (c.book && c.chapter) refs.push([id, c.book, c.chapter, c.vs ?? 0, c.ve ?? 0, c.work.startsWith('Catena') ? 'c' : 'b']);
});
writeFileSync(`${OUT}/refs.json`, JSON.stringify(refs));

const version = createHash('sha256').update(indexJson).digest('hex').slice(0, 10);
const works = {};
for (const c of chunks) {
  const k = `${c.author}|${c.work}|${c.tradition}`;
  works[k] = (works[k] || 0) + 1;
}
writeFileSync(
  `${OUT}/meta.json`,
  JSON.stringify({
    version,
    count: chunks.length,
    shardSize: SHARD,
    works: Object.entries(works).map(([k, n]) => {
      const [author, work, tradition] = k.split('|');
      return { author, work, tradition, passages: n };
    }),
  }),
);

// Source Library: one row per book or Church document (title, author, kind, date, link).
const sources = new Map();
for (const c of chunks) {
  const key = `${c.author}|${c.work}`;
  if (!sources.has(key))
    sources.set(key, { w: c.work, a: c.author, t: c.tradition, s: c.tradition === 'Magisterium' ? c.section : '', u: c.url, n: 0 });
  sources.get(key).n++;
}
writeFileSync(`${OUT}/sources.json`, JSON.stringify([...sources.values()]));

const mb = (n) => (n / 1048576).toFixed(2) + ' MB';
const shardTotal = chunks.reduce((n, c) => n + c.text.length, 0);
console.log(`passages: ${chunks.length}`);
console.log(`index.json: ${mb(indexJson.length)} (gzip ${mb(gzipSync(indexJson).length)})`);
console.log(`shards text: ~${mb(shardTotal)} in ${Math.ceil(chunks.length / SHARD)} files`);
console.log(`version: ${version}`);
