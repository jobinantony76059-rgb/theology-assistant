// Slides maker: the AI writes the slides, he checks and edits them, then downloads a PowerPoint file (.pptx).
// The file opens in PowerPoint, Google Slides, WPS or Keynote. Made with PptxGenJS (free, MIT), on the device.
import { icons } from '../icons';
import { aiText, safeName, saveFile } from './ai-text';

type Style = 'dark' | 'light' | 'mix';
interface Slide { title: string; points: string[]; notes: string }
interface Deck { title: string; subtitle: string; slides: Slide[] }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const KEY = 'ta-slides-last';

const SYSTEM =
  'You write clear presentation slides for a Catholic seminarian. Be accurate and faithful to Church teaching; never invent quotes or ' +
  'references. Use short points (at most 12 words each), 3 to 5 points per slide. Reply ONLY in this exact plain format, nothing else:\n' +
  'TITLE: <presentation title>\nSUBTITLE: <one short line>\nSLIDE: <slide title>\n- <point>\n- <point>\nNOTES: <one or two sentences the speaker can say>\n' +
  '(repeat SLIDE blocks)';

/** Reads the AI's reply (also copes with small offline models that use Markdown instead). */
export function parseDeck(text: string, topic: string): Deck {
  const deck: Deck = { title: topic, subtitle: '', slides: [] };
  let cur: Slide | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/\*\*/g, '');
    if (!line) continue;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^TITLE:\s*(.+)/i))) deck.title = m[1];
    else if ((m = line.match(/^SUBTITLE:\s*(.+)/i))) deck.subtitle = m[1];
    else if ((m = line.match(/^(?:SLIDE(?:\s*\d+)?:|#{1,3}\s+(?:Slide\s*\d+[:.]?\s*)?)\s*(.+)/i))) {
      cur = { title: m[1].replace(/^slide\s*\d+[:.]?\s*/i, ''), points: [], notes: '' };
      deck.slides.push(cur);
    } else if ((m = line.match(/^NOTES?:\s*(.+)/i))) {
      if (cur) cur.notes = m[1];
    } else if ((m = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)/))) {
      if (!cur) deck.slides.push((cur = { title: deck.title, points: [], notes: '' }));
      cur.points.push(m[1]);
    }
  }
  deck.slides = deck.slides.filter((s) => s.title || s.points.length);
  return deck;
}

export async function makePptx(deck: Deck, style: Style): Promise<Blob> {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 inches
  p.title = deck.title;
  const SERIF = 'Georgia';
  const SANS = 'Segoe UI';
  const colours = (i: number) => {
    const dark = style === 'dark' || (style === 'mix' && i % 2 === 0);
    return dark ? { bg: '000000', fg: 'FFFFFF', soft: 'A0A0A0', line: 'FFFFFF' } : { bg: 'FFFFFF', fg: '000000', soft: '555555', line: '000000' };
  };

  // Title slide
  const c0 = colours(0);
  const t = p.addSlide();
  t.background = { color: c0.bg };
  t.addShape('line', { x: 0.9, y: 3.05, w: 1.2, h: 0, line: { color: c0.line, width: 2 } });
  t.addText(deck.title, { x: 0.9, y: 3.2, w: 11.5, h: 1.6, fontFace: SERIF, fontSize: 44, color: c0.fg, valign: 'top', fit: 'shrink' });
  if (deck.subtitle) t.addText(deck.subtitle, { x: 0.9, y: 4.9, w: 11.5, h: 0.8, fontFace: SANS, fontSize: 20, color: c0.soft });

  deck.slides.forEach((s, i) => {
    const c = colours(i + 1);
    const sl = p.addSlide();
    sl.background = { color: c.bg };
    sl.addText(s.title, { x: 0.8, y: 0.55, w: 11.7, h: 1.0, fontFace: SERIF, fontSize: 32, color: c.fg, fit: 'shrink' });
    sl.addShape('line', { x: 0.8, y: 1.6, w: 0.9, h: 0, line: { color: c.line, width: 1.5 } });
    if (s.points.length)
      sl.addText(
        s.points.map((pt) => ({ text: pt, options: { bullet: { indent: 22 }, paraSpaceAfter: 14 } })),
        { x: 0.8, y: 1.9, w: 11.7, h: 4.9, fontFace: SANS, fontSize: 22, color: c.fg, valign: 'top', fit: 'shrink' },
      );
    sl.addText(`${i + 2}`, { x: 12.2, y: 6.85, w: 0.7, h: 0.4, fontFace: SANS, fontSize: 11, color: c.soft, align: 'right' });
    sl.addText(deck.title, { x: 0.8, y: 6.85, w: 9, h: 0.4, fontFace: SANS, fontSize: 11, color: c.soft });
    if (s.notes) sl.addNotes(s.notes);
  });
  return (await p.write({ outputType: 'blob' })) as Blob;
}

export function slidesView(body: HTMLElement) {
  let deck: Deck | null = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  let style: Style = 'dark';
  body.innerHTML = `
    <div class="sl-tool">
      <p class="muted small">Theo AI writes the slides. Check and change the text, then download a PowerPoint file.</p>
      <label class="field">Topic<input id="sl-topic" maxlength="200" placeholder="e.g. The Council of Chalcedon (451)" /></label>
      <div class="sl-row">
        <label class="field">Slides<input id="sl-n" type="number" min="3" max="20" value="8" /></label>
        <label class="field sl-grow">For<input id="sl-for" maxlength="80" placeholder="e.g. Class seminar, parish youth" /></label>
      </div>
      <div class="field">Style
        <div class="sl-seg" role="radiogroup" aria-label="Slide style">
          <button type="button" role="radio" data-s="dark" aria-checked="true">Black</button>
          <button type="button" role="radio" data-s="light" aria-checked="false">White</button>
          <button type="button" role="radio" data-s="mix" aria-checked="false">Mixed</button>
        </div>
      </div>
      <button class="btn primary wide" id="sl-make" type="button">${icons.sparkle} Make slides</button>
      <p class="small muted" id="sl-status" role="status"></p>
      <div class="sl-thumbs" id="sl-thumbs"></div>
      <div class="sl-row" id="sl-actions" hidden>
        <button class="btn" type="button" id="sl-add">${icons.plus} Add slide</button>
        <button class="btn primary sl-grow" type="button" id="sl-dl">Download .pptx</button>
      </div>
      <p class="small muted" id="sl-hint" hidden>Tap any text on a slide to change it. Speaker notes go into the file too.</p>
    </div>`;
  const $ = <T extends HTMLElement>(s: string) => body.querySelector<T>(s)!;
  const status = $('#sl-status');
  const thumbs = $('#sl-thumbs');

  const cls = (i: number) => (style === 'dark' || (style === 'mix' && i % 2 === 0) ? 'dark' : 'light');
  const save = () => deck && localStorage.setItem(KEY, JSON.stringify(deck));
  const draw = () => {
    if (!deck) return;
    $('#sl-actions').hidden = $('#sl-hint').hidden = false;
    thumbs.innerHTML =
      `<div class="sl-card ${cls(0)} is-title" style="--i:0"><b contenteditable="true" data-k="title">${esc(deck.title)}</b>
        <span contenteditable="true" data-k="subtitle">${esc(deck.subtitle || 'Subtitle')}</span></div>` +
      deck.slides
        .map(
          (s, i) => `<div class="sl-card ${cls(i + 1)}" style="--i:${i + 1}" data-i="${i}">
          <span class="sl-num">${i + 2}</span>
          <button type="button" class="sl-del" data-del="${i}" aria-label="Remove slide ${i + 2}">${icons.trash}</button>
          <b contenteditable="true" data-k="t">${esc(s.title)}</b>
          <div class="sl-pts" contenteditable="true" data-k="p">${s.points.map((p) => `<div>${esc(p)}</div>`).join('') || '<div>New point</div>'}</div>
        </div>`,
        )
        .join('');
  };
  // Read edits back from the cards.
  thumbs.addEventListener('input', (e) => {
    if (!deck) return;
    const el = e.target as HTMLElement;
    const card = el.closest<HTMLElement>('.sl-card')!;
    const k = el.dataset.k;
    if (k === 'title') deck.title = el.innerText.trim();
    else if (k === 'subtitle') deck.subtitle = el.innerText.trim();
    else {
      const s = deck.slides[Number(card.dataset.i)];
      if (k === 't') s.title = el.innerText.trim();
      if (k === 'p') s.points = el.innerText.split('\n').map((x) => x.trim()).filter(Boolean);
    }
    save();
  });
  thumbs.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-del]');
    if (!b || !deck) return;
    deck.slides.splice(Number(b.dataset.del), 1);
    save();
    draw();
  });
  body.querySelectorAll<HTMLButtonElement>('.sl-seg [data-s]').forEach(
    (b) =>
      (b.onclick = () => {
        style = b.dataset.s as Style;
        body.querySelectorAll('.sl-seg [data-s]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        draw();
      }),
  );
  $<HTMLButtonElement>('#sl-make').onclick = async () => {
    const topic = $<HTMLInputElement>('#sl-topic').value.trim();
    if (!topic) return $<HTMLInputElement>('#sl-topic').focus();
    const n = Math.max(3, Math.min(20, Number($<HTMLInputElement>('#sl-n').value) || 8));
    const who = $<HTMLInputElement>('#sl-for').value.trim();
    const btn = $<HTMLButtonElement>('#sl-make');
    btn.disabled = true;
    status.className = 'small muted';
    status.textContent = 'Writing your slides…';
    try {
      const reply = await aiText(SYSTEM, `Make ${n} content slides (after the title slide) on: ${topic}.${who ? ` Audience: ${who}.` : ''}`, (s) => (status.textContent = s));
      const d = parseDeck(reply, topic);
      if (!d.slides.length) throw new Error('The AI did not write slides this time. Please try again.');
      deck = d;
      save();
      draw();
      status.textContent = `${d.slides.length + 1} slides ready. Check them below.`;
    } catch (e: any) {
      status.className = 'small bad';
      status.textContent = String(e?.message ?? e);
    } finally {
      btn.disabled = false;
    }
  };
  $<HTMLButtonElement>('#sl-add').onclick = () => {
    deck?.slides.push({ title: 'New slide', points: ['New point'], notes: '' });
    save();
    draw();
    thumbs.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  $<HTMLButtonElement>('#sl-dl').onclick = async () => {
    if (!deck) return;
    status.className = 'small muted';
    status.textContent = 'Making the PowerPoint file…';
    try {
      await saveFile(await makePptx(deck, style), safeName(deck.title, 'pptx', 'Slides'), 'Save or send the slides');
      status.className = 'small ok';
      status.textContent = 'Done. Open it in PowerPoint, Google Slides or WPS.';
    } catch (e: any) {
      status.className = 'small bad';
      status.textContent = 'Could not make the file: ' + String(e?.message ?? e);
    }
  };
  if (deck) {
    draw();
    $<HTMLInputElement>('#sl-topic').value = deck.title;
  }
}
