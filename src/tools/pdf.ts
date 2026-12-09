// The PDF maker: answers are added to one "assignment", which can be turned into a neat PDF file.
// The PDF library and fonts load only when a PDF is made, so the app stays fast.
import { get, set } from 'idb-keyval';
import { marked, type Token, type Tokens } from 'marked';
import { STUDENT } from '../config';
import { isAndroidApp } from '../settings';

/** A picture added by the user (logo or image), already made smaller. */
export interface Picture {
  data: string; // data: URL
  w: number;
  h: number;
}
export type Align = 'left' | 'center' | 'right';
export interface Part {
  id: string;
  /** text (default), image, or a page break */
  kind?: 'text' | 'image' | 'break';
  heading: string;
  content: string;
  image?: Picture;
  size?: 'small' | 'medium' | 'large' | 'full';
  align?: Align;
  caption?: string;
}
export interface CoverLine {
  id: string;
  text: string;
  align: Align;
  size: 'small' | 'normal' | 'large';
  bold?: boolean;
}
export interface PageSetup {
  size: 'A4' | 'LETTER';
  margins: 'narrow' | 'normal' | 'wide';
  fontSize: number;
  spacing: number;
  align: 'justify' | 'left';
  numbers: boolean;
  header: string;
}
export interface Assignment {
  title: string;
  subtitle: string;
  author: string;
  cover: boolean;
  logo?: Picture;
  logo2?: Picture;
  /** A larger picture in the middle of the cover (e.g. an icon or the college building). */
  coverImage?: Picture;
  logoSize: 'small' | 'medium' | 'large';
  institution: string;
  department: string;
  course: string;
  submittedTo: string;
  submittedToRole: string;
  className: string;
  rollNo: string;
  /** Date shown on the cover; empty = today. */
  dateText: string;
  extra: CoverLine[];
  page: PageSetup;
  parts: Part[];
}

const KEY = 'ta-assignment';
export const defaultPage = (): PageSetup => ({
  size: 'A4', margins: 'normal', fontSize: 11, spacing: 1.35, align: 'justify', numbers: true, header: '',
});
export const blankAssignment = (): Assignment => ({
  title: 'Assignment',
  subtitle: '',
  author: `Br. ${STUDENT.name}`,
  cover: true,
  logoSize: 'medium',
  institution: '',
  department: '',
  course: '',
  submittedTo: '',
  submittedToRole: '',
  className: '',
  rollNo: '',
  dateText: '',
  extra: [],
  page: defaultPage(),
  parts: [],
});
const blank = blankAssignment;

export async function loadAssignment(): Promise<Assignment> {
  const saved = (await get<Assignment>(KEY)) ?? ({} as Partial<Assignment>);
  return { ...blank(), ...saved, page: { ...defaultPage(), ...(saved.page ?? {}) }, extra: saved.extra ?? [] };
}
export async function saveAssignment(a: Assignment) {
  await set(KEY, a);
}

/** Add one answer to the assignment. Returns how many parts it has now. */
export async function addPart(heading: string, content: string): Promise<number> {
  const a = await loadAssignment();
  let body = cleanAnswer(content);
  // If the answer starts with its own title (e.g. "# The Holy Spirit…"), use that instead of the question.
  const own = body.match(/^#{1,3}\s+(.+)\n+/);
  if (own) {
    heading = own[1].replace(/[*_]/g, '');
    body = body.slice(own[0].length);
  }
  a.parts.push({ id: crypto.randomUUID(), heading: heading.trim().slice(0, 140), content: body });
  await saveAssignment(a);
  return a.parts.length;
}

/** Remove the app's own extras (passage markers like [L2], follow-up lines) from an answer. */
function cleanAnswer(md: string): string {
  return md
    .replace(/\s*\[(?:L|F)\d+(?:\s*,\s*(?:L|F)?\d+)*\]/g, '')
    .replace(/\n*FOLLOWUPS:.*$/s, '')
    .trim();
}

// ---------------- Markdown → PDF layout ----------------
type Inline = string | { text: Inline[] | string; bold?: boolean; italics?: boolean; color?: string; decoration?: string };

function inline(tokens: Token[] | undefined): Inline[] {
  const out: Inline[] = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong':
        out.push({ text: inline((t as Tokens.Strong).tokens), bold: true });
        break;
      case 'em':
        out.push({ text: inline((t as Tokens.Em).tokens), italics: true });
        break;
      case 'codespan':
        out.push({ text: (t as Tokens.Codespan).text, color: '#333' });
        break;
      case 'link':
        out.push({ text: inline((t as Tokens.Link).tokens) });
        break;
      case 'br':
        out.push('\n');
        break;
      case 'text': {
        const tt = t as Tokens.Text;
        if (tt.tokens?.length) out.push(...inline(tt.tokens));
        else out.push(decode(tt.text));
        break;
      }
      case 'escape':
        out.push((t as Tokens.Escape).text);
        break;
      default:
        if ('text' in t && typeof t.text === 'string') out.push(decode(t.text));
    }
  }
  return out;
}

const decode = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function blocks(tokens: Token[], contentW = 451): any[] {
  const out: any[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case 'heading': {
        const h = t as Tokens.Heading;
        out.push({ text: inline(h.tokens), style: h.depth <= 2 ? 'h2' : 'h3' });
        break;
      }
      case 'paragraph':
        out.push({ text: inline((t as Tokens.Paragraph).tokens), style: 'p' });
        break;
      case 'list': {
        const l = t as Tokens.List;
        const items = l.items.map((it) => {
          const inner = blocks(it.tokens, contentW);
          return inner.length === 1 ? { ...inner[0], margin: [0, 0, 0, 3] } : { stack: inner };
        });
        out.push(l.ordered ? { ol: items, style: 'list' } : { ul: items, style: 'list' });
        break;
      }
      case 'blockquote':
        out.push({ stack: blocks((t as Tokens.Blockquote).tokens, contentW), style: 'quote' });
        break;
      case 'code':
        out.push({ text: (t as Tokens.Code).text, style: 'quote' });
        break;
      case 'table': {
        const tb = t as Tokens.Table;
        out.push({
          table: {
            headerRows: 1,
            body: [
              tb.header.map((c) => ({ text: inline(c.tokens), bold: true })),
              ...tb.rows.map((r) => r.map((c) => ({ text: inline(c.tokens) }))),
            ],
          },
          layout: 'lightHorizontalLines',
          margin: [0, 4, 0, 10],
          fontSize: 10,
        });
        break;
      }
      case 'hr':
        out.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: contentW, y2: 0, lineWidth: 0.5, lineColor: '#bbb' }], margin: [0, 6, 0, 10] });
        break;
      case 'text': {
        const tt = t as Tokens.Text;
        out.push({ text: tt.tokens ? inline(tt.tokens) : decode(tt.text), style: 'p' });
        break;
      }
      case 'space':
        break;
      default:
        if ('text' in t && typeof t.text === 'string' && t.text.trim()) out.push({ text: decode(t.text), style: 'p' });
    }
  }
  return out;
}

const MARGINS = { narrow: [42, 42], normal: [72, 64], wide: [96, 80] } as const;
const PAGE_W = { A4: 595.28, LETTER: 612 } as const;
const PAGE_H = { A4: 841.89, LETTER: 792 } as const;
const PIC_W = { small: 150, medium: 270, large: 390 } as const;
const LINE_SIZE = { small: 10, normal: 12, large: 15 } as const;

function picture(p: Picture, width: number, align: Align = 'center', maxH?: number) {
  return maxH ? { image: p.data, fit: [width, maxH], alignment: align } : { image: p.data, width, alignment: align };
}

/** Rough height of text in points. Noto Serif lines are about 1.36 × the font size, times the cover's line height 1.2. */
const textH = (t: string, size: number, width: number, factor = 0.52) =>
  Math.max(1, Math.ceil((t.length * size * factor) / width)) * size * 1.36 * 1.2;

/** The cover page. It measures roughly how much is on it and shrinks the gaps (and pictures) so it fits on one page. */
function coverPage(a: Assignment, contentW: number, pageH: number, today: string): any[] {
  let lw = { small: 70, medium: 105, large: 150 }[a.logoSize] ?? 105;
  let picH = 150;
  const logos = !!(a.logo || a.logo2);
  const extras = a.extra.filter((l) => l.text.trim());
  const by = [a.className, a.rollNo ? `Roll No. ${a.rollNo}` : ''].filter(Boolean);
  const half = a.submittedTo ? contentW / 2 - 10 : contentW;
  const fixed =
    (a.institution ? textH(a.institution, 16, contentW, 0.56) : 0) +
    (a.department ? textH(a.department, 12, contentW) + 3 : 0) +
    (a.course ? textH(a.course, 12, contentW) + 3 : 0) +
    textH(a.title || 'Assignment', 26, contentW, 0.56) +
    (a.subtitle ? textH(a.subtitle, 14, contentW) + 10 : 0) +
    37 +
    extras.reduce((h, l) => h + textH(l.text, LINE_SIZE[l.size] ?? 12, contentW) + 4, 0) +
    Math.max(
      a.submittedTo ? 14 + textH(a.submittedTo, 11, half) + (a.submittedToRole ? textH(a.submittedToRole, 10.5, half) : 0) : 0,
      14 + 14 + by.length * 13,
    ) +
    16;
  const need = fixed * 1.05 + 20; // a little extra room to be safe
  const pics = () => (logos ? lw + 14 : 0) + (a.coverImage ? picH + 12 : 0);
  let free = pageH - need - pics();
  if (free < 0 && a.coverImage) {
    picH = Math.max(60, picH + free);
    free = pageH - need - pics();
  }
  if (free < 0 && logos) {
    lw = Math.max(45, lw + free);
    free = pageH - need - pics();
  }
  free = Math.max(0, free);
  const gapTop = Math.min(logos || a.institution ? 70 : 170, free * 0.5);
  const gapBottom = Math.min(70, free * 0.35);
  const gapDate = Math.min(28, Math.max(6, free * 0.15));

  const out: any[] = [];
  if (a.logo && a.logo2) {
    out.push({ columns: [picture(a.logo, lw, 'left', lw), { text: '' }, picture(a.logo2, lw, 'right', lw)], margin: [0, 0, 0, 14] });
  } else if (logos) {
    out.push({ ...picture((a.logo || a.logo2)!, lw, 'center', lw), margin: [0, 0, 0, 14] });
  }
  if (a.institution) out.push({ text: a.institution, style: 'coverInst' });
  if (a.department) out.push({ text: a.department, style: 'coverDept' });
  if (a.course) out.push({ text: a.course, style: 'coverDept' });
  out.push({ text: '', margin: [0, gapTop, 0, 0] });
  out.push({ text: a.title || 'Assignment', style: 'coverTitle' });
  if (a.subtitle) out.push({ text: a.subtitle, style: 'coverSub' });
  const mid = contentW / 2;
  out.push({ canvas: [{ type: 'line', x1: mid - 50, y1: 0, x2: mid + 50, y2: 0, lineWidth: 1, lineColor: '#111' }], margin: [0, 18, 0, 18] });
  if (a.coverImage) out.push({ ...picture(a.coverImage, Math.min(contentW * 0.6, 260), 'center', picH), margin: [0, 0, 0, 12] });
  for (const l of extras) out.push({ text: l.text, alignment: l.align, fontSize: LINE_SIZE[l.size] ?? 12, bold: !!l.bold, margin: [0, 2, 0, 2] });
  const left: any[] = [];
  const right: any[] = [];
  const side = a.submittedTo ? 'right' : 'center';
  if (a.submittedTo) {
    left.push({ text: 'Submitted to', style: 'coverLabel' }, { text: a.submittedTo, bold: true });
    if (a.submittedToRole) left.push({ text: a.submittedToRole, style: 'coverSmall' });
    right.push({ text: 'Submitted by', style: 'coverLabel', alignment: side });
  }
  right.push({ text: a.author, bold: true, alignment: side });
  for (const t of by) right.push({ text: t, style: 'coverSmall', alignment: side });
  out.push({ text: '', margin: [0, gapBottom, 0, 0] });
  out.push(a.submittedTo ? { columns: [{ stack: left }, { stack: right }], columnGap: 20 } : { stack: right });
  out.push({ text: a.dateText || today, style: 'coverDate', margin: [0, gapDate, 0, 0] });
  // One block with its own line spacing, so the "line spacing" setting for the essay doesn't stretch the cover.
  const tight = (n: any): any => {
    if (Array.isArray(n)) return n.map(tight);
    if (n && typeof n === 'object') {
      if ('text' in n && n.lineHeight === undefined) n.lineHeight = 1.2;
      if (n.stack) tight(n.stack);
      if (n.columns) tight(n.columns);
    }
    return n;
  };
  tight(out);
  return [{ stack: out, pageBreak: 'after' }];
}

function docDefinition(a: Assignment) {
  const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const pg = a.page;
  const [mx, my] = MARGINS[pg.margins] ?? MARGINS.normal;
  const contentW = (PAGE_W[pg.size] ?? PAGE_W.A4) - 2 * mx;
  const content: any[] = [];
  if (a.cover) content.push(...coverPage(a, contentW, (PAGE_H[pg.size] ?? PAGE_H.A4) - 2 * my, today));
  else content.push({ text: a.title || 'Assignment', style: 'title' }, { text: `${a.author} · ${a.dateText || today}`, style: 'byline' });
  a.parts.forEach((p, i) => {
    if (p.kind === 'break') {
      content.push({ text: '', pageBreak: 'after' });
      return;
    }
    if (p.heading) content.push({ text: p.heading, style: 'h1', margin: [0, i === 0 ? 0 : 16, 0, 8] });
    if (p.kind === 'image' && p.image) {
      const w = p.size === 'full' ? contentW : Math.min(PIC_W[p.size ?? 'medium'] ?? 270, contentW);
      content.push({ ...picture(p.image, w, p.align ?? 'center'), margin: [0, 4, 0, p.caption ? 4 : 12] });
      if (p.caption) content.push({ text: p.caption, style: 'caption', alignment: p.align ?? 'center' });
    }
    if (p.content.trim()) content.push(...blocks(marked.lexer(p.content), contentW));
  });
  const skip = a.cover ? 1 : 0;
  return {
    pageSize: pg.size,
    pageMargins: [mx, my, mx, my],
    info: { title: a.title, author: a.author, creator: 'Theo AI' },
    defaultStyle: { font: 'NotoSerif', fontSize: pg.fontSize, lineHeight: pg.spacing, color: '#111' },
    header: (page: number) =>
      pg.header && page > skip ? { text: pg.header, alignment: 'right', fontSize: 8.5, color: '#888', margin: [mx, 24, mx, 0] } : '',
    footer: (page: number, pages: number) =>
      !pg.numbers || page <= skip
        ? ''
        : { text: `${page - skip} / ${pages - skip}`, alignment: 'center', fontSize: 9, color: '#888', margin: [0, my / 2.6, 0, 0] },
    styles: {
      coverInst: { fontSize: 16, bold: true, alignment: 'center', lineHeight: 1.2 },
      coverDept: { fontSize: 12, alignment: 'center', color: '#333', margin: [0, 3, 0, 0] },
      coverTitle: { fontSize: 26, bold: true, alignment: 'center', lineHeight: 1.2 },
      coverSub: { fontSize: 14, italics: true, alignment: 'center', margin: [0, 10, 0, 0], color: '#444' },
      coverLabel: { fontSize: 9.5, color: '#666', italics: true, margin: [0, 0, 0, 2] },
      coverSmall: { fontSize: 10.5, color: '#333' },
      coverDate: { fontSize: 11, alignment: 'center', color: '#555' },
      title: { fontSize: 20, bold: true, margin: [0, 0, 0, 4] },
      byline: { fontSize: 10, color: '#666', margin: [0, 0, 0, 18] },
      h1: { fontSize: pg.fontSize + 5, bold: true },
      h2: { fontSize: pg.fontSize + 2.5, bold: true, margin: [0, 10, 0, 5] },
      h3: { fontSize: pg.fontSize + 1, bold: true, italics: true, margin: [0, 8, 0, 4] },
      p: { margin: [0, 0, 0, 8], alignment: pg.align },
      list: { margin: [0, 0, 0, 8] },
      quote: { italics: true, color: '#333', margin: [18, 2, 18, 10] },
      caption: { fontSize: pg.fontSize - 1.5, italics: true, color: '#555', margin: [0, 0, 0, 12] },
    },
    content,
  };
}

// ---------------- Make and save ----------------
const fontUrl = (f: string) => new URL(`fonts/NotoSerif-${f}.ttf`, location.href).href;

export async function makePdf(a: Assignment): Promise<Blob> {
  const pdfMake: any = (await import('pdfmake/build/pdfmake')).default;
  pdfMake.addFonts({
    NotoSerif: { normal: fontUrl('Regular'), bold: fontUrl('Bold'), italics: fontUrl('Italic'), bolditalics: fontUrl('BoldItalic') },
  });
  pdfMake.setUrlAccessPolicy?.((url: string) => url.startsWith(location.origin));
  return pdfMake.createPdf(docDefinition(a)).getBlob();
}

const fileName = (title: string) => `${(title || 'Assignment').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'Assignment'}.pdf`;

/** Save the PDF: phones open the Share menu (save to Files, Drive, WhatsApp…); computers download it. */
export async function savePdf(blob: Blob, title: string): Promise<string> {
  const name = fileName(title);
  if (isAndroidApp()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const data = await blobToBase64(blob);
    const { uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    await Share.share({ title: name, files: [uri], dialogTitle: 'Save or send the PDF' });
    return 'shared';
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Make a photo or logo smaller before saving it (logos keep a see-through background). */
export function shrinkPicture(file: File, max: number, keepPng: boolean): Promise<Picture> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d')!;
      if (!keepPng) {
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
      }
      g.drawImage(img, 0, 0, c.width, c.height);
      resolve({ data: keepPng ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.86), w: c.width, h: c.height });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not open this picture'));
    };
    img.src = url;
  });
}

/** Draw the first pages of the PDF as small pictures (a preview inside the app). */
export async function previewPages(blob: Blob, into: HTMLElement, maxPages = 4) {
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  into.innerHTML = '';
  for (let i = 1; i <= Math.min(maxPages, doc.numPages); i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1.2 });
    const c = document.createElement('canvas');
    c.width = vp.width;
    c.height = vp.height;
    c.className = 'pdf-page';
    into.appendChild(c);
    await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp } as any).promise;
  }
  if (doc.numPages > maxPages) {
    const more = document.createElement('p');
    more.className = 'small muted center';
    more.textContent = `…and ${doc.numPages - maxPages} more page${doc.numPages - maxPages > 1 ? 's' : ''} (${doc.numPages} in all).`;
    into.appendChild(more);
  }
}
