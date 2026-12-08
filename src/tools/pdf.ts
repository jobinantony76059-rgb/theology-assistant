// The PDF maker: answers are added to one "assignment", which can be turned into a neat PDF file.
// The PDF library and fonts load only when a PDF is made, so the app stays fast.
import { get, set } from 'idb-keyval';
import { marked, type Token, type Tokens } from 'marked';
import { STUDENT } from '../config';
import { isAndroidApp } from '../settings';

export interface Part {
  id: string;
  heading: string;
  content: string;
}
export interface Assignment {
  title: string;
  author: string;
  subtitle: string;
  cover: boolean;
  parts: Part[];
}

const KEY = 'ta-assignment';
const blank = (): Assignment => ({
  title: 'Assignment',
  author: `Br. ${STUDENT.name}`,
  subtitle: '',
  cover: true,
  parts: [],
});

export async function loadAssignment(): Promise<Assignment> {
  return { ...blank(), ...((await get<Assignment>(KEY)) ?? {}) };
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

function blocks(tokens: Token[]): any[] {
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
          const inner = blocks(it.tokens);
          return inner.length === 1 ? { ...inner[0], margin: [0, 0, 0, 3] } : { stack: inner };
        });
        out.push(l.ordered ? { ol: items, style: 'list' } : { ul: items, style: 'list' });
        break;
      }
      case 'blockquote':
        out.push({ stack: blocks((t as Tokens.Blockquote).tokens), style: 'quote' });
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
        out.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 451, y2: 0, lineWidth: 0.5, lineColor: '#bbb' }], margin: [0, 6, 0, 10] });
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

function docDefinition(a: Assignment) {
  const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const content: any[] = [];
  if (a.cover) {
    content.push(
      { text: '', margin: [0, 170, 0, 0] },
      { text: a.title || 'Assignment', style: 'coverTitle' },
      a.subtitle ? { text: a.subtitle, style: 'coverSub' } : '',
      { canvas: [{ type: 'line', x1: 175, y1: 0, x2: 276, y2: 0, lineWidth: 1, lineColor: '#111' }], margin: [0, 18, 0, 18] },
      { text: a.author, style: 'coverAuthor' },
      { text: today, style: 'coverDate' },
      { text: '', pageBreak: 'after' },
    );
  } else {
    content.push({ text: a.title || 'Assignment', style: 'title' }, { text: `${a.author} · ${today}`, style: 'byline' });
  }
  a.parts.forEach((p, i) => {
    if (p.heading) content.push({ text: p.heading, style: 'h1', margin: [0, i === 0 ? 0 : 16, 0, 8] });
    content.push(...blocks(marked.lexer(p.content)));
  });
  return {
    pageSize: 'A4',
    pageMargins: [72, 64, 72, 64],
    info: { title: a.title, author: a.author, creator: 'Theo AI' },
    defaultStyle: { font: 'NotoSerif', fontSize: 11, lineHeight: 1.35, color: '#111' },
    footer: (page: number, pages: number) =>
      a.cover && page === 1
        ? ''
        : { text: `${page - (a.cover ? 1 : 0)} / ${pages - (a.cover ? 1 : 0)}`, alignment: 'center', fontSize: 9, color: '#888', margin: [0, 24, 0, 0] },
    styles: {
      coverTitle: { fontSize: 26, bold: true, alignment: 'center', lineHeight: 1.2 },
      coverSub: { fontSize: 14, italics: true, alignment: 'center', margin: [0, 10, 0, 0], color: '#444' },
      coverAuthor: { fontSize: 13, alignment: 'center' },
      coverDate: { fontSize: 11, alignment: 'center', color: '#555', margin: [0, 4, 0, 0] },
      title: { fontSize: 20, bold: true, margin: [0, 0, 0, 4] },
      byline: { fontSize: 10, color: '#666', margin: [0, 0, 0, 18] },
      h1: { fontSize: 16, bold: true },
      h2: { fontSize: 13.5, bold: true, margin: [0, 10, 0, 5] },
      h3: { fontSize: 12, bold: true, italics: true, margin: [0, 8, 0, 4] },
      p: { margin: [0, 0, 0, 8], alignment: 'justify' },
      list: { margin: [0, 0, 0, 8] },
      quote: { italics: true, color: '#333', margin: [18, 2, 18, 10] },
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
