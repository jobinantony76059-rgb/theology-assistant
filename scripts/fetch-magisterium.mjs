// Makes a list of the main Church documents (Vatican II, encyclicals, apostolic exhortations) from vatican.va:
// title, type, pope, date, subtitle and link. Only this information is saved, not the documents themselves
// (their full texts are copyrighted). Output: library-build/magisterium.json
// Run with:  node scripts/fetch-magisterium.mjs   (then: npm run library)
import { writeFileSync } from 'node:fs';

const BASE = 'https://www.vatican.va';
const UA = { 'User-Agent': 'Mozilla/5.0 (theology-assistant library builder)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (r.ok) return await r.text();
    } catch {}
    await sleep(2000);
  }
  return '';
}

const POPES = [
  ['leo-xiv', 'Pope Leo XIV'],
  ['francesco', 'Pope Francis'],
  ['benedict-xvi', 'Pope Benedict XVI'],
  ['john-paul-ii', 'Pope St. John Paul II'],
  ['paul-vi', 'Pope St. Paul VI'],
  ['john-xxiii', 'Pope St. John XXIII'],
  ['pius-xii', 'Pope Pius XII'],
  ['pius-xi', 'Pope Pius XI'],
  ['leo-xiii', 'Pope Leo XIII'],
];
const TYPES = [
  ['encyclicals', 'Encyclical'],
  ['apost_exhortations', 'Apostolic Exhortation'],
];

const decode = (s) =>
  s.replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|&#8217;/g, '’').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/&[a-z]+;/g, '').replace(/\s+/g, ' ').trim();

/** The line "ON THE …" near the top of a document, e.g. "on care for our common home". */
function subtitle(html) {
  const text = decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, '\n'));
  const lines = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ')
    .split(/<br\s*\/?>|<\/p>|<\/h\d>|<\/div>|<\/font>|\n/i)
    .map((l) => decode(l.replace(/<[^>]+>/g, ' ')))
    .filter(Boolean)
    .slice(0, 400);
  const on = lines.find((l) => /^ON [A-Z’' ,.;\-–—]{6,200}$/.test(l));
  void text;
  return on ? on.charAt(0) + on.slice(1).toLowerCase() : '';
}

const docs = [];

// ---- Vatican II (the 16 documents) ----
if (!process.argv[2]) {
  const html = await get(`${BASE}/archive/hist_councils/ii_vatican_council/index.htm`);
  const seen = new Set();
  for (const m of html.matchAll(/href="(documents\/vat-ii_([a-z]+)_(\d{8})_([a-z-]+)_en\.html)"/g)) {
    const [, path, kind, date, slug] = m;
    if (seen.has(slug)) continue;
    seen.add(slug);
    const url = `${BASE}/archive/hist_councils/ii_vatican_council/${path}`;
    const page = await get(url);
    await sleep(700);
    const title = slug.split('-').map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
    const type = { const: 'Constitution', decl: 'Declaration', decree: 'Decree' }[kind] ?? 'Document';
    docs.push({
      title: title.replace(/^(\w)/, (c) => c.toUpperCase()),
      type: `Second Vatican Council, ${type}`,
      author: 'Second Vatican Council',
      date: `${date.slice(6, 8)}.${date.slice(4, 6)}.${date.slice(0, 4)}`,
      year: Number(date.slice(0, 4)),
      subtitle: subtitle(page),
      url,
    });
    console.log('VII', title, '|', docs.at(-1).subtitle);
  }
}

// ---- Popes ----
const only = process.argv.slice(2);
for (const [pope, name] of POPES.filter(([p]) => !only.length || only.includes(p))) {
  for (const [type, label] of TYPES) {
    const html = await get(`${BASE}/content/${pope}/en/${type}.index.html`);
    await sleep(700);
    const re = new RegExp(`href="(/content/${pope}/en/${type}/documents/[^"]+\\.html)">([\\s\\S]*?)</a>`, 'g');
    const seen = new Set();
    for (const m of html.matchAll(re)) {
      const [, path, inner] = m;
      const linkText = decode(inner.replace(/<[^>]+>/g, ' '));
      const dm = linkText.match(/^(.*?)\s*\(([^)]*\d{4})\)\s*$/);
      if (!dm || seen.has(path)) continue;
      seen.add(path);
      const [, title, date] = dm;
      const url = BASE + path;
      const page = await get(url);
      await sleep(700);
      docs.push({
        title: decode(title),
        type: label,
        author: name,
        date: decode(date),
        year: Number(date.match(/\d{4}/)[0]),
        subtitle: subtitle(page),
        url,
      });
      console.log(pope, label, decode(title), '|', docs.at(-1).subtitle);
    }
  }
}

if (only.length) {
  const { readFileSync } = await import('node:fs');
  const old = JSON.parse(readFileSync('library-build/magisterium.json', 'utf8'));
  const names = POPES.filter(([p]) => only.includes(p)).map(([, n]) => n);
  docs.unshift(...old.filter((d) => !names.includes(d.author)));
}
writeFileSync('library-build/magisterium.json', JSON.stringify(docs, null, 1));
console.log(`\n${docs.length} documents -> library-build/magisterium.json`);
