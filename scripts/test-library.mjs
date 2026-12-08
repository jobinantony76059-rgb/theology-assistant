// Quick check that library search finds the right passages (no API key needed).
// Run with:  npm run test:library
import { readFileSync, existsSync } from 'node:fs';
import MiniSearch from 'minisearch';
import { INDEX_OPTIONS, SEARCH_OPTIONS, expandQuery } from '../src/library/search-options.ts';

const ms = MiniSearch.loadJSON(readFileSync('public/library/index.json', 'utf8'), INDEX_OPTIONS);
const meta = JSON.parse(readFileSync('public/library/meta.json', 'utf8'));
const shard = (n) => JSON.parse(readFileSync(`public/library/shards/s${n}.json`, 'utf8'));
const get = (id) => shard(Math.floor(id / meta.shardSize))[id % meta.shardSize];

const tests = [
  ['What are Aquinas’s five ways?', (p) => p.s.startsWith('ST I, Q.2, A.3')],
  ['Is God simple?', (p) => p.s.startsWith('ST I, Q.3')],
  ['Explain the Trinity in simple words.', (p) => /Trinity/.test(p.s)],
  ['What are the five ways Aquinas proves God exists?', (p) => p.s.startsWith('ST I, Q.2, A.3')],
  ['Blessed are the poor in spirit', (p) => p.s.startsWith('Matthew 5')],
  ['Catena poor in spirit beatitudes', (p) => p.w.startsWith('Catena') && p.s.startsWith('Matthew 5')],
  ['our heart is restless until it rests in thee', (p) => p.w.startsWith('Confessions') && p.s === 'Book I'],
  ['Ignatius I am the wheat of God ground by the teeth of wild beasts', (p) => p.a.startsWith('Ignatius') && /Romans/.test(p.w)],
  ['Thou art Peter, and upon this rock I will build my church', (p) => p.s.startsWith('Matthew 16')],
  ['wise men from the east star Herod Bethlehem', (p) => p.s.startsWith('Matthew 2')],
  ['render to Caesar the things that are Caesar', (p) => p.s.startsWith('Matthew 22')],
  ['Is God simple? divine simplicity', (p) => p.s.startsWith('ST I, Q.3')],
  ['The Lord is my shepherd ruleth me', (p) => p.s.startsWith('Psalms 22')],
];

let pass = 0;
for (const [q, ok] of tests) {
  const hits = ms.search(expandQuery(q), SEARCH_OPTIONS).slice(0, 5);
  const passages = hits.map((h) => get(h.id));
  const rank = passages.findIndex(ok);
  if (rank >= 0) pass++;
  console.log(`${rank >= 0 ? 'PASS' : 'FAIL'} (rank ${rank + 1 || '-'})  ${q}`);
  if (rank < 0) passages.slice(0, 3).forEach((p) => console.log(`        got: ${p.w} | ${p.s}`));
}
console.log(`\n${pass}/${tests.length} passed`);
if (!existsSync('public/library/refs.json')) process.exit(1);
