// Quick check that library search finds the right passages (no API key needed).
// Run with:  npm run test:library
import { readFileSync, existsSync } from 'node:fs';
import MiniSearch from 'minisearch';
import { INDEX_OPTIONS, searchOptionsFor, expandQuery } from '../src/library/search-options.ts';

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
  // New books
  ['What does the Bhagavad Gita say about duty and action?', (p) => p.t === 'Hinduism'],
  ['What does the Quran say about Jesus son of Mary?', (p) => p.t === 'Islam'],
  ['Buddhism and the Dhammapada on desire', (p) => p.t === 'Buddhism'],
  ['Ephrem the Syrian hymn on the Nativity', (p) => p.t === 'Eastern (Syriac) Fathers'],
  ['Augustine City of God two cities earthly heavenly', (p) => p.w.startsWith('The City of God')],
  ['sacrament of baptism matter and form', (p) => /ST III/.test(p.s) || /Baltimore/.test(p.w)],
  ['Plato allegory of the cave', (p) => p.w.startsWith('The Republic')],
  ['What does the Church teach about artificial intelligence?', (p) => /Magnifica|Antiqua/.test(p.w)],
  ['Immaculate Conception of Mary dogma', (p) => /Ineffabilis/.test(p.w) || p.s === "Mary's Immaculate Conception"],
  ['What does Lumen Gentium teach?', (p) => p.w === 'Lumen Gentium'],
  ['Where does the Church teach the real presence in the Eucharist?', (p) => p.t === 'Magisterium' || /ST III/.test(p.s)],
  ['priestly formation seminary', (p) => /Pastores|Optatam|Priestly Vocation|Holy Orders/.test(p.w + p.s)],
  ['Syro-Malabar Eastern Catholic Churches', (p) => p.t === 'Magisterium'],
  // Library phase 2: liturgy, philosophy, history, encyclopedia
  ['Explain the parts of the Syro-Malabar Holy Qurbana', (p) => p.t === 'Liturgy guide' && /Syro-Malabar/.test(p.w)],
  ['What are the seasons of the Syro-Malabar liturgical year?', (p) => p.t === 'Liturgy guide'],
  ['Order of Mass in the Roman Rite', (p) => p.t === 'Liturgy guide' || /Mass|Roman Rite/.test(p.w)],
  ['Latin Mass and Syro-Malabar Qurbana compared', (p) => p.t === 'Liturgy guide'],
  ['Synod of Diamper St Thomas Christians history', (p) => /Liturgy guide|Encyclopedia/.test(p.t)],
  ['Catena Aurea Gospel of John In the beginning was the Word', (p) => p.w === 'Catena Aurea on St. John' && p.s.startsWith('John 1')],
  ['Catena Aurea Luke annunciation Hail full of grace', (p) => p.w === 'Catena Aurea on St. Luke' && p.s.startsWith('Luke 1')],
  ['Aristotle Metaphysics all men by nature desire to know', (p) => p.w.startsWith('Metaphysics')],
  ['Indian philosophy Samkhya and Nyaya schools', (p) => p.t === 'Indian philosophy'],
  ['History of the Dark Ages Odoacer Charlemagne', (p) => p.t === 'Church history' || /Middle Ages|Charlemagne/.test(p.w)],
  ['What is scholasticism in medieval philosophy?', (p) => /Scholasticism|Philosophy|Thomism/.test(p.w) || p.t === 'Philosophy'],
  ['Socrates apology trial death', (p) => /Apology|Phaedo/.test(p.w) || p.t === 'Philosophy'],
  ['Thérèse little way story of a soul', (p) => p.w === 'The Story of a Soul'],
  ['Catholic dictionary meaning of the word tract gradual', (p) => p.t === 'Dictionary' || /Tract|Gradual/.test(p.s)],
  ['What are the evangelical counsels?', (p) => /Counsels/.test(p.s) || /counsel/i.test(p.x)],
  ['Nestorius Nestorianism Council of Ephesus', (p) => p.t === 'Catholic Encyclopedia (1913)' || /Ephesus|Nestor/.test(p.w + p.s)],
];

// "Mainly Christianity": ordinary questions must not bring up other religions' books.
for (const q of ['What is grace?', 'What is the meaning of suffering?', 'How should I pray?', 'What is prayer and meditation?', 'What is the soul?', 'How do I meditate and control my mind?']) {
  const hits = ms.search(expandQuery(q), searchOptionsFor(q)).slice(0, 5).map((h) => get(h.id));
  const other = hits.filter((p) => ['Hinduism', 'Buddhism', 'Taoism', 'Confucianism', 'Islam'].includes(p.t));
  tests.push([q, () => false]);
  tests.at(-1).check = other.length === 0;
  tests.at(-1).info = hits.map((p) => p.w).join(' | ');
}

let pass = 0;
for (const t of tests) {
  const [q, ok] = t;
  if ('check' in t) {
    if (t.check) pass++;
    console.log(`${t.check ? 'PASS' : 'FAIL'} (no other religions in top 5)  ${q}`);
    if (!t.check) console.log(`        got: ${t.info}`);
    continue;
  }
  const hits = ms.search(expandQuery(q), searchOptionsFor(q)).slice(0, 5);
  const passages = hits.map((h) => get(h.id));
  const rank = passages.findIndex(ok);
  if (rank >= 0) pass++;
  console.log(`${rank >= 0 ? 'PASS' : 'FAIL'} (rank ${rank + 1 || '-'})  ${q}`);
  if (rank < 0) passages.slice(0, 3).forEach((p) => console.log(`        got: ${p.w} | ${p.s}`));
}
console.log(`\n${pass}/${tests.length} passed`);
if (!existsSync('public/library/refs.json')) process.exit(1);
