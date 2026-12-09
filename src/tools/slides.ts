// Slides maker: type a topic and Theo AI writes the slides and makes a colourful PowerPoint (.pptx) straight away.
// He can change any text on the preview and download again. The file opens in PowerPoint, Google Slides, WPS or Keynote.
// Made with PptxGenJS (free, MIT), on the device.
import { icons } from '../icons';
import { aiText, safeName, saveFile } from './ai-text';
import { autoTheme, makePptx, parseDeck, THEMES, type Deck } from './slides-pptx';

export { makePptx, parseDeck } from './slides-pptx';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const KEY = 'ta-slides-last';

const SYSTEM =
  'You write clear, interesting presentation slides for a Catholic seminarian. Be accurate and faithful to Church teaching; never invent ' +
  'quotes or references (only quote Scripture, the Catechism, councils or saints when you are sure, with the source). Points are short ' +
  '(at most 12 words), 3 to 5 per slide. Reply ONLY in this exact plain format, nothing else:\n' +
  'TITLE: <presentation title>\nSUBTITLE: <one short line>\nSLIDE: <slide title>\n- <point>\n- <point>\nQUOTE: <optional: one short, sure quotation — Source>\nNOTES: <one or two sentences the speaker can say>\n' +
  '(repeat SLIDE blocks; give a QUOTE on about one slide in three)';

export function slidesView(body: HTMLElement) {
  let deck: Deck | null = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  let theme = localStorage.getItem(KEY + '-theme') ?? 'auto';
  body.innerHTML = `
    <div class="sl-tool">
      <p class="muted small">Type a topic: Theo AI writes the slides and makes a colourful PowerPoint file for you.</p>
      <label class="field">Topic<input id="sl-topic" maxlength="200" placeholder="e.g. The Council of Chalcedon (451)" /></label>
      <div class="sl-row">
        <label class="field">Slides<input id="sl-n" type="number" min="3" max="20" value="8" /></label>
        <label class="field sl-grow">For<input id="sl-for" maxlength="80" placeholder="e.g. Class seminar, parish youth" /></label>
      </div>
      <div class="field">Colours
        <div class="sl-themes" role="radiogroup" aria-label="Colours">
          <button type="button" role="radio" data-th="auto" class="sl-th-auto"><span></span>Auto</button>
          ${Object.entries(THEMES)
            .map(([k, t]) => `<button type="button" role="radio" data-th="${k}" title="${t.name}"><span style="background:linear-gradient(135deg,#${t.dark} 55%,#${t.accent} 55%)"></span>${t.name.split(' (')[0]}</button>`)
            .join('')}
        </div>
      </div>
      <button class="btn primary wide" id="sl-make" type="button">${icons.sparkle} Make my PowerPoint</button>
      <p class="small muted" id="sl-status" role="status"></p>
      <div class="sl-thumbs" id="sl-thumbs"></div>
      <div class="sl-row" id="sl-actions" hidden>
        <button class="btn" type="button" id="sl-add">${icons.plus} Add slide</button>
        <button class="btn primary sl-grow" type="button" id="sl-dl">${icons.download} Download again</button>
      </div>
      <p class="small muted" id="sl-hint" hidden>Tap any text on a slide to change it, then press Download again. The file also has an overview, a thank-you slide and speaker notes.</p>
    </div>`;
  const $ = <T extends HTMLElement>(s: string) => body.querySelector<T>(s)!;
  const status = $('#sl-status');
  const thumbs = $('#sl-thumbs');
  const topicEl = $<HTMLInputElement>('#sl-topic');
  const themeNow = () => (theme === 'auto' ? autoTheme(deck?.title || topicEl.value) : theme);
  const save = () => deck && localStorage.setItem(KEY, JSON.stringify(deck));

  const draw = () => {
    if (!deck) return;
    const T = THEMES[themeNow()];
    thumbs.style.setProperty('--sl-dark', '#' + T.dark);
    thumbs.style.setProperty('--sl-accent', '#' + T.accent);
    thumbs.style.setProperty('--sl-light', '#' + T.light);
    thumbs.style.setProperty('--sl-ink', '#' + T.ink);
    $('#sl-actions').hidden = $('#sl-hint').hidden = false;
    thumbs.innerHTML =
      `<div class="sl-card is-title" style="--i:0"><i class="sl-dot"></i><b contenteditable="true" data-k="title">${esc(deck.title)}</b>
        <span contenteditable="true" data-k="subtitle">${esc(deck.subtitle || 'Subtitle')}</span></div>` +
      deck.slides
        .map(
          (s, i) => `<div class="sl-card ${s.quote ? 'is-quote' : 'is-band'}" style="--i:${i + 1}" data-i="${i}">
          <span class="sl-num">${i + 3}</span>
          <button type="button" class="sl-del" data-del="${i}" aria-label="Remove slide ${i + 3}">${icons.trash}</button>
          <b contenteditable="true" data-k="t">${esc(s.title)}</b>
          ${s.quote ? `<em contenteditable="true" data-k="q">${esc(s.quote)}</em>` : ''}
          <div class="sl-pts" contenteditable="true" data-k="p">${s.points.map((p) => `<div>${esc(p)}</div>`).join('') || '<div>New point</div>'}</div>
        </div>`,
        )
        .join('');
  };
  const paintThemes = () =>
    body.querySelectorAll<HTMLElement>('[data-th]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.th === theme)));
  paintThemes();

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
      if (k === 'q') s.quote = el.innerText.trim() || undefined;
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
  body.querySelectorAll<HTMLButtonElement>('[data-th]').forEach(
    (b) =>
      (b.onclick = () => {
        theme = b.dataset.th!;
        localStorage.setItem(KEY + '-theme', theme);
        paintThemes();
        draw();
      }),
  );

  const download = async () => {
    if (!deck) return;
    status.className = 'small muted';
    status.textContent = 'Making the PowerPoint file…';
    try {
      await saveFile(await makePptx(deck, themeNow()), safeName(deck.title, 'pptx', 'Slides'), 'Save or send the slides');
      status.className = 'small ok';
      status.textContent = `Your PowerPoint is ready (${deck.slides.length + 3} slides, ${THEMES[themeNow()].name}). Open it in PowerPoint, Google Slides or WPS.`;
    } catch (e: any) {
      status.className = 'small bad';
      status.textContent = 'Could not make the file: ' + String(e?.message ?? e);
    }
  };

  $<HTMLButtonElement>('#sl-make').onclick = async () => {
    const topic = topicEl.value.trim();
    if (!topic) return topicEl.focus();
    const n = Math.max(3, Math.min(20, Number($<HTMLInputElement>('#sl-n').value) || 8));
    const who = $<HTMLInputElement>('#sl-for').value.trim();
    const btn = $<HTMLButtonElement>('#sl-make');
    btn.disabled = true;
    status.className = 'small muted';
    status.textContent = 'Writing your slides…';
    try {
      const reply = await aiText(SYSTEM, `Make ${n} content slides on: ${topic}.${who ? ` Audience: ${who}.` : ''}`, (s) => (status.textContent = s));
      const d = parseDeck(reply, topic);
      if (!d.slides.length) throw new Error('The AI did not write slides this time. Please try again.');
      deck = d;
      save();
      draw();
      await download(); // made automatically: no extra step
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
  $<HTMLButtonElement>('#sl-dl').onclick = download;
  if (deck) {
    topicEl.value = deck.title;
    draw();
  }
}
