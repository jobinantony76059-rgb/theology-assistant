// Builds the colourful PowerPoint file (no screen code here, so it can also be tested on its own).

export interface Slide { title: string; points: string[]; notes: string; quote?: string }
export interface Deck { title: string; subtitle: string; slides: Slide[] }
export interface Theme { name: string; dark: string; accent: string; light: string; ink: string; soft: string }

/** Colour themes: a strong main colour, a bright accent, a light page colour. */
export const THEMES: Record<string, Theme> = {
  royal: { name: 'Royal blue & gold', dark: '14213D', accent: 'FCA311', light: 'F7F7F2', ink: '1B1B1B', soft: '5C6B7A' },
  advent: { name: 'Violet (Advent, Lent)', dark: '3C1A5B', accent: 'E0B1FF', light: 'FAF7FD', ink: '1F1430', soft: '6D5A80' },
  easter: { name: 'Easter gold', dark: '7A5200', accent: 'FFD166', light: 'FFFBF0', ink: '2B2100', soft: '7D6A3C' },
  martyr: { name: 'Crimson (martyrs, Pentecost)', dark: '7B1E3A', accent: 'F4D35E', light: 'FFF8F5', ink: '2A0E16', soft: '8A5A66' },
  emerald: { name: 'Emerald (Ordinary Time)', dark: '0B3D2E', accent: '3DDC97', light: 'F3FBF7', ink: '0F241C', soft: '4F7364' },
  ocean: { name: 'Ocean', dark: '023E8A', accent: '48CAE4', light: 'F2FAFD', ink: '0B1B2E', soft: '4D6A85' },
  sunrise: { name: 'Sunrise', dark: '1D3557', accent: 'FF7A59', light: 'FFF7F3', ink: '1D1D1D', soft: '6B7280' },
  classic: { name: 'Black & white', dark: '000000', accent: 'FFFFFF', light: 'FFFFFF', ink: '000000', soft: '666666' },
};

/** Picks a fitting colour from the topic (liturgical colours where they match). */
export function autoTheme(topic: string): string {
  const t = topic.toLowerCase();
  if (/advent|lent|penance|repent|confession|reconciliation|ash wednesday|purgatory|souls/.test(t)) return 'advent';
  if (/easter|resurrection|christmas|nativity|mary|marian|assumption|immaculate|angel|eucharist|corpus/.test(t)) return 'easter';
  if (/martyr|pentecost|holy spirit|passion|cross|blood|apostle|thomas|dukrana|confirmation/.test(t)) return 'martyr';
  if (/church|ecology|creation|hope|ordinary time|parish|mission|youth/.test(t)) return 'emerald';
  if (/council|history|father|aquinas|augustine|philosoph|doctrine|trinity|christolog|chalcedon|nicaea/.test(t)) return 'royal';
  const keys = ['royal', 'ocean', 'sunrise', 'emerald'];
  return keys[[...t].reduce((n, c) => n + c.charCodeAt(0), 0) % keys.length];
}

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
    } else if ((m = line.match(/^QUOTE:\s*(.+)/i))) {
      if (cur && !/^(none|n\/a|-)$/i.test(m[1].trim())) cur.quote = m[1].replace(/^["“]|["”]$/g, '');
    } else if ((m = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)/))) {
      if (!cur) deck.slides.push((cur = { title: deck.title, points: [], notes: '' }));
      cur.points.push(m[1]);
    }
  }
  deck.slides = deck.slides.filter((s) => s.title || s.points.length);
  return deck;
}

export async function makePptx(deck: Deck, themeKey: string, outputType: 'blob' | 'nodebuffer' = 'blob'): Promise<any> {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const T = THEMES[themeKey] ?? THEMES.royal;
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 inches
  p.title = deck.title;
  const HEAD = 'Georgia';
  const BODY = 'Segoe UI';
  const W = 13.33;
  const H = 7.5;
  const onDark = T.dark === '000000' ? 'FFFFFF' : 'FFFFFF';
  const footer = (s: any, n: number, dark = false) => {
    s.addText(deck.title, { x: 0.6, y: H - 0.5, w: 9, h: 0.3, fontFace: BODY, fontSize: 10, color: dark ? 'D9D9D9' : T.soft });
    s.addText(String(n), { x: W - 1.1, y: H - 0.5, w: 0.5, h: 0.3, fontFace: BODY, fontSize: 10, color: dark ? 'D9D9D9' : T.soft, align: 'right' });
  };

  // 1. Title slide: full colour, big title, accent bar and soft circles.
  const t = p.addSlide();
  t.background = { color: T.dark };
  t.addShape('ellipse', { x: 8.6, y: -1.6, w: 6.5, h: 6.5, fill: { color: 'FFFFFF', transparency: 90 }, line: { type: 'none' } });
  t.addShape('ellipse', { x: 10.4, y: 3.9, w: 4.2, h: 4.2, fill: { color: T.accent, transparency: 30 }, line: { type: 'none' } });
  t.addShape('rect', { x: 0.8, y: 2.55, w: 1.4, h: 0.12, fill: { color: T.accent }, line: { type: 'none' } });
  t.addText(deck.title, { x: 0.8, y: 2.8, w: 9.6, h: 2.0, fontFace: HEAD, fontSize: 46, bold: true, color: onDark, valign: 'top', fit: 'shrink' });
  if (deck.subtitle) t.addText(deck.subtitle, { x: 0.8, y: 4.9, w: 9.6, h: 0.9, fontFace: BODY, fontSize: 20, color: T.accent === 'FFFFFF' ? 'CCCCCC' : T.accent });

  // 2. Overview: the slide titles as numbered cards.
  const o = p.addSlide();
  o.background = { color: T.light };
  o.addShape('rect', { x: 0, y: 0, w: 0.25, h: H, fill: { color: T.dark }, line: { type: 'none' } });
  o.addText('Overview', { x: 0.8, y: 0.5, w: 11, h: 0.9, fontFace: HEAD, fontSize: 34, bold: true, color: T.dark });
  const items = deck.slides.slice(0, 8);
  const cols = items.length > 4 ? 2 : 1;
  const rows = Math.ceil(items.length / cols);
  const cw = cols === 2 ? 5.7 : 11.5;
  const rh = Math.min(1.15, 5.3 / rows);
  items.forEach((s, i) => {
    const x = 0.8 + (i % cols) * 6.0;
    const y = 1.65 + Math.floor(i / cols) * rh;
    o.addShape('ellipse', { x, y: y + 0.08, w: 0.6, h: 0.6, fill: { color: T.accent === 'FFFFFF' ? T.dark : T.accent }, line: { type: 'none' } });
    o.addText(String(i + 1), { x, y: y + 0.08, w: 0.6, h: 0.6, align: 'center', valign: 'middle', fontFace: BODY, fontSize: 16, bold: true, color: T.accent === 'FFFFFF' ? 'FFFFFF' : T.dark });
    o.addText(s.title, { x: x + 0.8, y, w: cw - 0.9, h: 0.76, valign: 'middle', fontFace: BODY, fontSize: 20, color: T.ink, fit: 'shrink' });
  });
  footer(o, 2);

  // 3. Content slides, with three layouts in turn so the deck does not look the same on every page.
  deck.slides.forEach((s, i) => {
    const n = i + 3;
    const sl = p.addSlide();
    if (s.notes) sl.addNotes(s.notes);
    const layout = s.quote ? 'quote' : i % 3 === 1 && s.points.length >= 2 && s.points.length <= 4 ? 'cards' : 'band';

    if (layout === 'quote') {
      // Quote slide: colour page, large quotation, then the points underneath.
      sl.background = { color: T.dark };
      sl.addText(s.title, { x: 0.8, y: 0.5, w: 11.7, h: 0.8, fontFace: HEAD, fontSize: 28, bold: true, color: 'FFFFFF', fit: 'shrink' });
      sl.addText('“', { x: 0.6, y: 1.2, w: 1.2, h: 1.4, fontFace: HEAD, fontSize: 96, color: T.accent === 'FFFFFF' ? 'BBBBBB' : T.accent });
      const [q, src] = s.quote!.split(/\s+[—–-]\s+(?=[^—–-]+$)/);
      sl.addText(
        [
          { text: q, options: { fontFace: HEAD, fontSize: 34, italic: true, color: 'FFFFFF', breakLine: true } },
          ...(src ? [{ text: '— ' + src, options: { fontFace: BODY, fontSize: 18, color: T.accent === 'FFFFFF' ? 'CCCCCC' : T.accent } }] : []),
        ],
        { x: 1.7, y: 1.5, w: 10.6, h: 2.8, valign: 'top', paraSpaceAfter: 12, fit: 'shrink' },
      );
      if (s.points.length)
        sl.addText(
          s.points.map((pt) => ({ text: pt, options: { bullet: { indent: 18 }, paraSpaceAfter: 8 } })),
          { x: 1.7, y: 4.5, w: 10.6, h: 2.3, fontFace: BODY, fontSize: 20, color: 'E8E8E8', valign: 'top', fit: 'shrink' },
        );
      footer(sl, n, true);
    } else if (layout === 'cards') {
      // Cards: each point in its own coloured box.
      sl.background = { color: T.light };
      sl.addText(s.title, { x: 0.8, y: 0.5, w: 11.7, h: 0.9, fontFace: HEAD, fontSize: 32, bold: true, color: T.dark, fit: 'shrink' });
      sl.addShape('rect', { x: 0.8, y: 1.45, w: 1.0, h: 0.08, fill: { color: T.accent === 'FFFFFF' ? T.dark : T.accent }, line: { type: 'none' } });
      const k = s.points.length;
      const gap = 0.3;
      const w = (11.7 - gap * (k - 1)) / k;
      s.points.forEach((pt, j) => {
        const x = 0.8 + j * (w + gap);
        const fill = j % 2 === 0 ? T.dark : T.accent === 'FFFFFF' ? '333333' : T.accent;
        const ink = j % 2 === 0 || T.accent === 'FFFFFF' ? 'FFFFFF' : T.dark;
        sl.addShape('roundRect', { x, y: 2.0, w, h: 4.4, fill: { color: fill }, line: { type: 'none' }, rectRadius: 0.15 });
        sl.addText(String(j + 1).padStart(2, '0'), { x: x + 0.3, y: 2.25, w: w - 0.6, h: 0.8, fontFace: HEAD, fontSize: 32, bold: true, color: ink, transparency: 30 });
        sl.addText(pt, { x: x + 0.3, y: 3.1, w: w - 0.6, h: 3.1, fontFace: BODY, fontSize: k <= 3 ? 24 : 21, color: ink, valign: 'top', fit: 'shrink' });
      });
      footer(sl, n);
    } else {
      // Band: colour strip on the left, title, numbered points.
      sl.background = { color: T.light };
      sl.addShape('rect', { x: 0, y: 0, w: 3.6, h: H, fill: { color: T.dark }, line: { type: 'none' } });
      sl.addShape('ellipse', { x: -1.4, y: H - 2.2, w: 3.4, h: 3.4, fill: { color: 'FFFFFF', transparency: 92 }, line: { type: 'none' } });
      sl.addText(String(i + 1).padStart(2, '0'), { x: 0.5, y: 0.6, w: 2.6, h: 1.0, fontFace: HEAD, fontSize: 44, bold: true, color: T.accent === 'FFFFFF' ? 'FFFFFF' : T.accent });
      sl.addText(s.title, { x: 0.5, y: 1.7, w: 2.8, h: 3.6, fontFace: HEAD, fontSize: 26, bold: true, color: 'FFFFFF', valign: 'top', fit: 'shrink' });
      s.points.forEach((pt, j) => {
        const y = 0.9 + j * Math.min(1.25, 5.6 / Math.max(1, s.points.length));
        sl.addShape('ellipse', { x: 4.2, y: y + 0.1, w: 0.42, h: 0.42, fill: { color: T.accent === 'FFFFFF' ? T.dark : T.accent }, line: { type: 'none' } });
        sl.addText(pt, { x: 4.9, y, w: 7.9, h: 0.8, valign: 'middle', fontFace: BODY, fontSize: 24, color: T.ink, fit: 'shrink' });
      });
      sl.addText(String(n), { x: W - 1.1, y: H - 0.5, w: 0.5, h: 0.3, fontFace: BODY, fontSize: 10, color: T.soft, align: 'right' });
    }
  });

  // 4. Closing slide.
  const c = p.addSlide();
  c.background = { color: T.dark };
  c.addShape('ellipse', { x: -1.5, y: 3.5, w: 6, h: 6, fill: { color: 'FFFFFF', transparency: 92 }, line: { type: 'none' } });
  c.addShape('ellipse', { x: 10.6, y: -1.2, w: 3.6, h: 3.6, fill: { color: T.accent, transparency: 30 }, line: { type: 'none' } });
  c.addText('Thank you', { x: 0.8, y: 2.4, w: 11.7, h: 1.4, fontFace: HEAD, fontSize: 54, bold: true, color: 'FFFFFF', align: 'center' });
  c.addText('Questions and discussion', { x: 0.8, y: 3.9, w: 11.7, h: 0.8, fontFace: BODY, fontSize: 22, color: T.accent === 'FFFFFF' ? 'CCCCCC' : T.accent, align: 'center' });
  return p.write({ outputType });
}

