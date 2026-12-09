// Design studio (like a small Canva): posters, notices, feast cards and quotes in black and white.
// Templates, text, photos, shapes; the AI can write the words. Saves a picture (PNG). Made with Fabric.js (free, MIT).
import { get, set } from 'idb-keyval';
import { icons } from '../icons';
import { aiText, safeName, saveFile } from './ai-text';
import { minipaintDoc } from './minipaint';

type F = typeof import('fabric');
const W = 1080;
const H = 1350;
const KEY = 'ta-design-v1';
const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'system-ui, "Segoe UI", Roboto, Arial, sans-serif';

const TEMPLATES: [string, string][] = [
  ['black', 'Black'],
  ['white', 'White'],
  ['feast', 'Feast'],
  ['notice', 'Notice'],
  ['quote', 'Quote'],
  ['event', 'Event'],
];

async function editorView(body: HTMLElement, plan?: Plan) {
  body.innerHTML = `
    <div class="ds">
      <div class="ds-top">
        <button class="btn sm ghost" type="button" id="ds-home">${icons.back} Design home</button>
        <button class="btn sm ghost" type="button" id="ds-undo" aria-label="Undo">${icons.undo} Undo</button>
        <span class="ds-grow"></span>
        <button class="btn sm primary" type="button" id="ds-export">${icons.download} Save picture</button>
      </div>
      <div class="ds-stage" id="ds-stage"><canvas id="ds-canvas"></canvas></div>
      <div class="ds-ctx" id="ds-ctx" hidden>
        <button type="button" data-a="colour">Colour</button>
        <button type="button" data-a="font">Font</button>
        <button type="button" data-a="bigger" aria-label="Bigger">A+</button>
        <button type="button" data-a="smaller" aria-label="Smaller">A−</button>
        <button type="button" data-a="align">Align</button>
        <button type="button" data-a="front">Front</button>
        <button type="button" data-a="back">Back</button>
        <button type="button" data-a="delete" class="bad">Delete</button>
      </div>
      <div class="ds-tpl" id="ds-tpl" role="list" aria-label="Templates">
        ${TEMPLATES.map(([k, n]) => `<button type="button" role="listitem" class="ds-tpl-${k}" data-tpl="${k}">${n}</button>`).join('')}
      </div>
      <div class="ds-tools">
        <button type="button" class="ds-tool" data-t="text">${icons.text}<span>Text</span></button>
        <label class="ds-tool">${icons.image}<span>Photo</span><input type="file" accept="image/*" id="ds-photo" hidden /></label>
        <button type="button" class="ds-tool" data-t="shapes" aria-expanded="false">${icons.shapes}<span>Shapes</span></button>
        <button type="button" class="ds-tool" data-t="ai">${icons.sparkle}<span>AI write</span></button>
      </div>
      <div class="ds-shapes" id="ds-shapes" hidden>
        <button type="button" data-shape="rect">Rectangle</button><button type="button" data-shape="circle">Circle</button>
        <button type="button" data-shape="line">Line</button><button type="button" data-shape="cross">Cross</button>
        <button type="button" data-shape="frame">Frame</button>
      </div>
      <form class="ds-ai" id="ds-ai" hidden>
        <input id="ds-ai-q" maxlength="200" placeholder="What is it for? e.g. Seminar on Chalcedon, Friday 6 PM, Main Hall" aria-label="What the design is for" />
        <button class="btn primary sm" type="submit">Write</button>
      </form>
      <p class="small muted" id="ds-status" role="status">Tap a text twice to change it. Drag to move, corners to resize.</p>
    </div>`;
  const $ = <T extends HTMLElement>(s: string) => body.querySelector<T>(s)!;
  const status = $('#ds-status');
  status.textContent = 'Opening the design studio…';
  const fabric: F = await import('fabric');
  const { Canvas, Textbox, Rect, Circle, Line, Group, FabricImage } = fabric;
  // Fabric 7 places things by their centre; this studio places them by their top-left corner.
  (fabric.FabricObject as any).ownDefaults.originX = 'left';
  (fabric.FabricObject as any).ownDefaults.originY = 'top';
  const canvas = new Canvas($<HTMLCanvasElement>('#ds-canvas'), { backgroundColor: '#000', preserveObjectStacking: true });
  status.textContent = 'Tap a text twice to change it. Drag to move, corners to resize.';

  // Fit the 1080 × 1350 page to the screen.
  const fit = () => {
    const w = Math.min($('#ds-stage').clientWidth - 8, 520);
    const z = Math.min(w / W, (window.innerHeight * 0.52) / H);
    canvas.setDimensions({ width: W * z, height: H * z });
    canvas.setZoom(z);
  };
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe($('#ds-stage'));

  // ---- history (undo) and autosave ----
  const history: string[] = [];
  let restoring = false;
  const snapshot = () => JSON.stringify(canvas.toObject(['name']));
  const record = () => {
    if (restoring) return;
    history.push(snapshot());
    if (history.length > 40) history.shift();
    set(KEY, history.at(-1)).catch(() => null);
  };
  const load = async (json: string) => {
    restoring = true;
    await canvas.loadFromJSON(JSON.parse(json));
    canvas.requestRenderAll();
    restoring = false;
  };
  canvas.on('object:modified', record);
  canvas.on('text:editing:exited', record);

  // ---- templates ----
  const text = (t: string, o: Record<string, unknown>) =>
    new Textbox(t, { fontFamily: SANS, fill: '#fff', width: 880, left: 100, editable: true, splitByGrapheme: false, ...o } as any);
  const crossShape = (left: number, top: number, size: number, colour: string) =>
    new Group(
      [
        new Rect({ left: size * 0.44, top: 0, width: size * 0.12, height: size, fill: colour }),
        new Rect({ left: size * 0.18, top: size * 0.26, width: size * 0.64, height: size * 0.12, fill: colour }),
      ],
      { left, top },
    );
  const build = (k: string) => {
    canvas.clear();
    const dark = k !== 'white' && k !== 'notice' && k !== 'event';
    const fg = dark ? '#fff' : '#000';
    canvas.backgroundColor = dark ? '#000' : '#fff';
    const add = (...o: any[]) => canvas.add(...o);
    if (k === 'black' || k === 'white') {
      add(text('DHARMARAM · SEMINAR', { name: 'kicker', top: 110, fontSize: 30, charSpacing: 300, fill: fg, opacity: 0.75 }));
      add(new Circle({ left: 100, top: 420, radius: 70, fill: 'transparent', stroke: fg, strokeWidth: 4 }));
      add(crossShape(130, 450, 80, fg));
      add(text('The Two Natures of Christ', { name: 'headline', top: 640, fontSize: 110, fontFamily: SERIF, lineHeight: 1.02, fill: fg }));
      add(text('Friday · 6 PM', { name: 'details', top: 1180, fontSize: 34, width: 420, fill: fg }));
      add(text('Main Hall', { name: 'footer', top: 1180, left: 560, width: 420, fontSize: 34, textAlign: 'right', fill: fg }));
    } else if (k === 'feast') {
      add(new Rect({ left: 50, top: 50, width: W - 100, height: H - 100, fill: 'transparent', stroke: '#fff', strokeWidth: 3 }));
      add(new Rect({ left: 70, top: 70, width: W - 140, height: H - 140, fill: 'transparent', stroke: '#fff', strokeWidth: 1 }));
      add(crossShape(W / 2 - 50, 180, 100, '#fff'));
      add(text('FEAST OF', { name: 'kicker', top: 380, fontSize: 34, charSpacing: 500, textAlign: 'center', opacity: 0.8 }));
      add(text('St. Thomas the Apostle', { name: 'headline', top: 460, fontSize: 104, fontFamily: SERIF, textAlign: 'center', lineHeight: 1.05 }));
      add(text('Dukrana · 3 July', { name: 'details', top: 900, fontSize: 40, textAlign: 'center' }));
      add(text('Holy Qurbana 6:30 AM', { name: 'footer', top: 1120, fontSize: 32, textAlign: 'center', opacity: 0.8 }));
    } else if (k === 'notice') {
      add(new Rect({ left: 0, top: 0, width: W, height: 260, fill: '#000' }));
      add(text('NOTICE', { name: 'kicker', top: 95, fontSize: 64, charSpacing: 600, fontWeight: 'bold', fill: '#fff' }));
      add(text('Library timings change', { name: 'headline', top: 360, fontSize: 84, fontFamily: SERIF, fill: '#000', lineHeight: 1.05 }));
      add(text('From Monday the library is open from 8 AM to 9 PM. Please return borrowed books before Friday.', { name: 'details', top: 640, fontSize: 40, fill: '#000', lineHeight: 1.35 }));
      add(new Line([100, 1150, 980, 1150], { stroke: '#000', strokeWidth: 2 }));
      add(text('Rector · 9 December', { name: 'footer', top: 1180, fontSize: 32, fill: '#000' }));
    } else if (k === 'quote') {
      add(text('“', { top: 120, fontSize: 300, fontFamily: SERIF, opacity: 0.9 }));
      add(text('You have made us for yourself, O Lord, and our heart is restless until it rests in you.', { name: 'headline', top: 430, fontSize: 76, fontFamily: SERIF, fontStyle: 'italic', lineHeight: 1.15 }));
      add(new Line([100, 1030, 260, 1030], { stroke: '#fff', strokeWidth: 3 }));
      add(text('St. Augustine, Confessions I.1', { name: 'footer', top: 1060, fontSize: 36 }));
    } else if (k === 'event') {
      add(new Rect({ left: 0, top: 0, width: W, height: 760, fill: '#000' }));
      add(text('YOUTH RETREAT', { name: 'kicker', top: 120, fontSize: 32, charSpacing: 400, fill: '#fff', opacity: 0.75 }));
      add(text('Called to Serve', { name: 'headline', top: 260, fontSize: 130, fontFamily: SERIF, fill: '#fff', lineHeight: 1 }));
      add(text('14–15 March · Chapel', { name: 'details', top: 840, fontSize: 48, fill: '#000' }));
      add(text('Talks, adoration, music and confession. All are welcome.', { name: 'footer', top: 940, fontSize: 36, fill: '#000', lineHeight: 1.35 }));
    }
    canvas.requestRenderAll();
    record();
  };

  // Start from the AI's plan, the last design, or the black template.
  const last = plan ? undefined : await get<string>(KEY).catch(() => undefined);
  if (last) {
    await load(last);
    history.push(last);
  } else build(plan?.layout ?? 'black');
  if (plan) {
    const [main, accent] = plan.colors;
    canvas.backgroundColor = main;
    const ink = readable(main);
    for (const o of canvas.getObjects() as any[]) {
      const v = o.name && (plan as any)[o.name];
      if (typeof v === 'string' && v) o.set('text', v);
      const k = o.type === 'line' || (o.fill === 'transparent' && o.stroke) ? 'stroke' : 'fill';
      if (o.type === 'group') o.getObjects().forEach((x: any) => x.set('fill', accent));
      else if (o.type === 'rect' && o.fill !== 'transparent' && o.width >= W) o.set('fill', accent);
      else if (o.name === 'kicker') o.set('fill', accent);
      else o.set(k, k === 'stroke' ? accent : ink);
      if (o.type === 'textbox' && o.name === 'headline') o.set('fontFamily', plan.font === 'sans' ? SANS : SERIF);
    }
    canvas.requestRenderAll();
    record();
  }
  $<HTMLButtonElement>('#ds-home').onclick = () => {
    ro.disconnect();
    designView(body);
  };

  // ---- context bar for the selected thing ----
  const ctx = $('#ds-ctx');
  const sel = () => canvas.getActiveObject() as any;
  const showCtx = () => {
    const o = sel();
    ctx.hidden = !o;
    ctx.querySelectorAll<HTMLButtonElement>('[data-a="font"],[data-a="bigger"],[data-a="smaller"],[data-a="align"]').forEach((b) => (b.hidden = !(o && 'text' in o)));
  };
  canvas.on('selection:created', showCtx);
  canvas.on('selection:updated', showCtx);
  canvas.on('selection:cleared', showCtx);
  const cycle = <T>(list: T[], cur: T) => list[(list.indexOf(cur) + 1) % list.length];
  ctx.onclick = (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    const o = sel();
    if (!a || !o) return;
    const colourOf = (x: any) => (x.type === 'line' || (x.fill === 'transparent' && x.stroke) ? 'stroke' : 'fill');
    if (a === 'colour') {
      const apply = (x: any) => {
        const k = colourOf(x);
        const list = [...new Set(['#ffffff', '#000000', ...(plan?.colors ?? []), '#c9a227', '#7b1e3a', '#14213d', '#0b3d2e'].map((c) => c.toLowerCase()))];
        const cur = String(x[k]).toLowerCase().replace(/^#fff$/, '#ffffff').replace(/^#000$/, '#000000');
        x.set(k, cycle(list, list.includes(cur) ? cur : list[list.length - 1]));
      };
      o.type === 'group' ? o.getObjects().forEach(apply) : apply(o);
    }
    if (a === 'font') o.set('fontFamily', o.fontFamily === SERIF ? SANS : SERIF);
    if (a === 'bigger') o.set('fontSize', Math.round(o.fontSize * 1.12));
    if (a === 'smaller') o.set('fontSize', Math.max(12, Math.round(o.fontSize / 1.12)));
    if (a === 'align') o.set('textAlign', cycle(['left', 'center', 'right'], o.textAlign ?? 'left'));
    if (a === 'front') canvas.bringObjectToFront(o);
    if (a === 'back') canvas.sendObjectToBack(o);
    if (a === 'delete') {
      canvas.remove(o);
      canvas.discardActiveObject();
      showCtx();
    }
    canvas.requestRenderAll();
    record();
  };
  document.addEventListener('keydown', function del(e) {
    if (!body.isConnected) return document.removeEventListener('keydown', del);
    const o = sel();
    if (o && !o.isEditing && (e.key === 'Delete' || e.key === 'Backspace') && !(e.target as HTMLElement).closest('input, textarea')) {
      canvas.remove(o);
      canvas.requestRenderAll();
      record();
    }
  });

  // ---- tools ----
  const fgNow = () => readable(String(canvas.backgroundColor));
  const put = (o: any) => {
    canvas.add(o);
    canvas.setActiveObject(o);
    canvas.requestRenderAll();
    record();
    showCtx();
  };
  body.querySelectorAll<HTMLElement>('[data-tpl]').forEach(
    (b) =>
      (b.onclick = () => {
        if (canvas.getObjects().length > 2 && !confirm('Start again with this template? Your current design will be replaced (Undo brings it back).')) return;
        build(b.dataset.tpl!);
      }),
  );
  const shapes = $('#ds-shapes');
  const aiForm = $<HTMLFormElement>('#ds-ai');
  body.querySelector<HTMLElement>('[data-t="text"]')!.onclick = () =>
    put(text('Your text', { top: H / 2 - 60, fontSize: 72, fill: fgNow(), fontFamily: SERIF }));
  body.querySelector<HTMLElement>('[data-t="shapes"]')!.onclick = (e) => {
    shapes.hidden = !shapes.hidden;
    aiForm.hidden = true;
    (e.currentTarget as HTMLElement).setAttribute('aria-expanded', String(!shapes.hidden));
  };
  body.querySelector<HTMLElement>('[data-t="ai"]')!.onclick = () => {
    aiForm.hidden = !aiForm.hidden;
    shapes.hidden = true;
    if (!aiForm.hidden) $<HTMLInputElement>('#ds-ai-q').focus();
  };
  shapes.onclick = (e) => {
    const k = (e.target as HTMLElement).closest<HTMLElement>('[data-shape]')?.dataset.shape;
    if (!k) return;
    const c = fgNow();
    if (k === 'rect') put(new Rect({ left: 340, top: 520, width: 400, height: 260, fill: c, rx: 24, ry: 24 }));
    if (k === 'circle') put(new Circle({ left: 390, top: 520, radius: 150, fill: 'transparent', stroke: c, strokeWidth: 6 }));
    if (k === 'line') put(new Line([240, 675, 840, 675], { stroke: c, strokeWidth: 4 }));
    if (k === 'cross') put(crossShape(440, 520, 200, c));
    if (k === 'frame') put(new Rect({ left: 50, top: 50, width: W - 100, height: H - 100, fill: 'transparent', stroke: c, strokeWidth: 4 }));
    shapes.hidden = true;
  };
  $<HTMLInputElement>('#ds-photo').onchange = async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const url = await new Promise<string>((res) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.readAsDataURL(f);
    });
    const img = await FabricImage.fromURL(await shrink(url, 1400));
    img.scaleToWidth(W * 0.6);
    img.set({ left: W * 0.2, top: H * 0.25 });
    put(img);
    (e.target as HTMLInputElement).value = '';
  };
  aiForm.onsubmit = async (e) => {
    e.preventDefault();
    const q = $<HTMLInputElement>('#ds-ai-q').value.trim();
    if (!q) return;
    status.className = 'small muted';
    status.textContent = 'Writing the words…';
    try {
      const reply = await aiText(
        'You write short, beautiful text for a printed poster or card made by a Catholic seminarian. Be accurate; never invent quotes. ' +
          'Reply ONLY in this format:\nKICKER: <2-4 words, small top line>\nHEADLINE: <at most 7 words>\nDETAILS: <one short line: date, time or a short sentence>\nFOOTER: <one short line: place, name or source>',
        q,
        (s) => (status.textContent = s),
      );
      const pick = (k: string) => reply.match(new RegExp(`^\\s*\\**${k}\\**:\\s*(.+)$`, 'im'))?.[1]?.replace(/\*\*/g, '').trim();
      let changed = 0;
      for (const o of canvas.getObjects() as any[]) {
        const v = o.name && pick(o.name.toUpperCase());
        if (v) {
          o.set('text', v);
          changed++;
        }
      }
      if (!changed) {
        const h = pick('HEADLINE');
        if (h) put(text(h, { top: H / 2 - 80, fontSize: 96, fontFamily: SERIF, fill: fgNow() }));
      }
      canvas.requestRenderAll();
      record();
      status.className = 'small ok';
      status.textContent = 'Done. Tap any text twice to change it.';
      aiForm.hidden = true;
    } catch (err: any) {
      status.className = 'small bad';
      status.textContent = String(err?.message ?? err);
    }
  };
  $<HTMLButtonElement>('#ds-undo').onclick = async () => {
    if (history.length < 2) return;
    history.pop();
    await load(history.at(-1)!);
    set(KEY, history.at(-1)).catch(() => null);
    showCtx();
  };
  $<HTMLButtonElement>('#ds-export').onclick = async () => {
    canvas.discardActiveObject();
    canvas.requestRenderAll();
    const url = canvas.toDataURL({ format: 'png', multiplier: W / canvas.getWidth() });
    const blob = await (await fetch(url)).blob();
    const head = (canvas.getObjects() as any[]).find((o) => o.name === 'headline')?.text ?? 'Design';
    try {
      await saveFile(blob, safeName(head, 'png', 'Design'), 'Save or send the picture');
      status.className = 'small ok';
      status.textContent = 'Saved as a picture (1080 × 1350), ready for WhatsApp, Instagram or printing.';
    } catch (e: any) {
      status.className = 'small bad';
      status.textContent = String(e?.message ?? e);
    }
  };
}

/** Make big photos smaller so the design stays light. */
function shrink(url: string, max: number): Promise<string> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      if (s === 1) return res(url);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.88));
    };
    img.src = url;
  });
}

// ---------------- Design home: AI writes the design, then a free designer (or the quick editor) makes it ----------------
interface Plan { kind: string; headline: string; kicker: string; details: string; footer: string; colors: string[]; font: 'serif' | 'sans'; tip: string; layout: string }

const KINDS: [string, string, string][] = [
  // [name, Canva page, quick-editor layout]
  ['Poster', 'posters', 'black'],
  ['Instagram post', 'instagram-posts', 'quote'],
  ['Invitation', 'invitations', 'feast'],
  ['Notice', 'flyers', 'notice'],
  ['Certificate', 'certificates', 'feast'],
  ['Event flyer', 'flyers', 'event'],
  ['Presentation cover', 'presentations', 'white'],
];

const DESIGNERS = (canvaPage: string): { name: string; url: string; note: string; tag: string }[] => [
  { name: 'Canva', url: `https://www.canva.com/create/${canvaPage}/`, note: 'Thousands of colourful templates. Free account.', tag: 'Free' },
  { name: 'Adobe Express', url: 'https://new.express.adobe.com/', note: 'Templates, photos and fonts. Free account.', tag: 'Free' },
  { name: 'Polotno Studio', url: 'https://studio.polotno.com/', note: 'Canva-style editor. No sign-in needed.', tag: 'Open source' },
  { name: 'Penpot', url: 'https://design.penpot.app/', note: 'Professional design tool. Free account.', tag: 'Open source' },
];

/** Black or white text, whichever reads better on this colour. */
function readable(hex: string): string {
  const h = hex.replace('#', '');
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) || 0);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000000' : '#ffffff';
}

export function parsePlan(reply: string, kind: string): Plan {
  const pick = (k: string) => reply.match(new RegExp(`^\\s*\\**${k}\\**:\\s*(.+)$`, 'im'))?.[1]?.replace(/\*\*/g, '').trim() ?? '';
  const colors = (reply.match(/#[0-9a-f]{6}\b/gi) ?? []).slice(0, 3);
  while (colors.length < 2) colors.push(colors.length ? '#fca311' : '#14213d');
  const layout = KINDS.find((k) => k[0] === kind)?.[2] ?? 'black';
  return {
    kind, layout, colors,
    headline: pick('HEADLINE'), kicker: pick('KICKER'), details: pick('DETAILS'), footer: pick('FOOTER'),
    font: /sans/i.test(pick('FONT')) ? 'sans' : 'serif', tip: pick('LAYOUT'),
  };
}

const PLAN_KEY = 'ta-design-plan';

export async function designView(body: HTMLElement) {
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  let plan: Plan | null = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null');
  body.innerHTML = `
    <div class="dh">
      <section class="dh-step">
        <h3><span>1</span> Tell Theo AI what you need</h3>
        <div class="dh-kinds" role="radiogroup" aria-label="What to design">
          ${KINDS.map(([k], i) => `<button type="button" role="radio" data-kind="${k}" aria-checked="${(plan?.kind ?? 'Poster') === k}" style="--i:${i}">${k}</button>`).join('')}
        </div>
        <form class="dh-ask" id="dh-ask">
          <input id="dh-q" maxlength="240" placeholder="e.g. Seminar on Chalcedon, Friday 6 PM, Main Hall, Dharmaram" aria-label="What the design is for" />
          <button class="btn primary" type="submit">${icons.sparkle} Write my design</button>
        </form>
        <p class="small muted" id="dh-status" role="status"></p>
        <div class="dh-plan" id="dh-plan"></div>
      </section>
      <section class="dh-step">
        <h3><span>2</span> Make it in a free designer</h3>
        <button class="dh-card dh-mp" type="button" id="dh-mp">
          <b>miniPaint</b><span class="dh-tag">Open source · inside Theo AI</span>
          <small>Opens with your design already in it: every word, shape and colour is a layer you can move and change. Save the picture when done.</small><i>${icons.brush}</i>
        </button>
        <p class="small muted">Or use a website. Your words are copied first, so you can paste them into the design (long-press or Ctrl+V).</p>
        <div class="dh-designers" id="dh-designers"></div>
      </section>
      <section class="dh-step">
        <h3><span>3</span> Or make it here, even offline</h3>
        <button class="btn wide" type="button" id="dh-quick">${icons.brush} Open the quick editor${plan ? ' with your design' : ''}</button>
      </section>
    </div>`;
  const $ = <T extends HTMLElement>(q: string) => body.querySelector<T>(q)!;
  const status = $('#dh-status');
  let kind = plan?.kind ?? 'Poster';
  const planText = (p: Plan) => [p.kicker, p.headline, p.details, p.footer].filter(Boolean).join('\n');
  const drawPlan = () => {
    const box = $('#dh-plan');
    if (!plan) return (box.innerHTML = '');
    box.innerHTML = `
      <div class="dh-preview" style="--bg:${plan.colors[0]};--ac:${plan.colors[1]};--ink:${readable(plan.colors[0])}">
        <small>${esc(plan.kicker)}</small><b class="${plan.font}">${esc(plan.headline)}</b><span>${esc(plan.details)}</span><em>${esc(plan.footer)}</em>
      </div>
      <div class="dh-info">
        <div class="dh-sw">${plan.colors.map((c) => `<button type="button" data-copy="${c}" style="background:${c}" title="Copy ${c}"></button>`).join('')}<span class="small muted">Colours: tap to copy</span></div>
        ${plan.tip ? `<p class="small">${esc(plan.tip)}</p>` : ''}
        <button class="btn sm" type="button" id="dh-copy">${icons.copy} Copy the words</button>
      </div>`;
    box.querySelectorAll<HTMLElement>('[data-copy]').forEach((b) => (b.onclick = () => copy(b.dataset.copy!, 'Colour copied.')));
    $<HTMLButtonElement>('#dh-copy').onclick = () => copy(planText(plan!), 'Words copied. Paste them into your design.');
  };
  const copy = async (t: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(t);
      status.className = 'small ok';
      status.textContent = msg;
    } catch {
      /* the clipboard may be blocked: nothing to do */
    }
  };
  const drawDesigners = () => {
    const page = KINDS.find((k) => k[0] === kind)?.[1] ?? 'posters';
    $('#dh-designers').innerHTML = DESIGNERS(page)
      .map(
        (d, i) => `<a class="dh-card" href="${d.url}" target="_blank" rel="noopener noreferrer" style="--i:${i}">
          <b>${d.name}</b><span class="dh-tag">${d.tag}</span><small>${d.note}</small><i>${icons.external}</i></a>`,
      )
      .join('');
    body.querySelectorAll<HTMLAnchorElement>('.dh-card').forEach((a) =>
      a.addEventListener('click', () => {
        if (plan) navigator.clipboard?.writeText(planText(plan)).catch(() => null);
      }),
    );
  };
  body.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach(
    (b) =>
      (b.onclick = () => {
        kind = b.dataset.kind!;
        body.querySelectorAll('[data-kind]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        drawDesigners();
      }),
  );
  $<HTMLFormElement>('#dh-ask').onsubmit = async (e) => {
    e.preventDefault();
    const q = $<HTMLInputElement>('#dh-q').value.trim();
    if (!q) return $<HTMLInputElement>('#dh-q').focus();
    status.className = 'small muted';
    status.textContent = 'Writing your design…';
    try {
      const reply = await aiText(
        `You are a graphic designer helping a Catholic seminarian make a ${kind}. Write short, beautiful wording and choose a colourful, ` +
          'tasteful colour pair (a main background colour and a contrasting accent; liturgical colours suit Church events). Be accurate; never invent quotes. ' +
          'Reply ONLY in this format:\nKICKER: <2-4 words, small top line>\nHEADLINE: <at most 7 words>\nDETAILS: <one short line: date, time or a short sentence>\n' +
          'FOOTER: <one short line: place, name or source>\nCOLOURS: <main #RRGGBB>, <accent #RRGGBB>\nFONT: <serif or sans>\nLAYOUT: <one sentence of layout advice>',
        q,
        (t) => (status.textContent = t),
      );
      plan = parsePlan(reply, kind);
      if (!plan.headline) throw new Error('The AI did not write a design this time. Please try again.');
      localStorage.setItem(PLAN_KEY, JSON.stringify(plan));
      drawPlan();
      status.className = 'small ok';
      status.textContent = 'Here is your design. Open it in a designer below, or in the quick editor.';
      $('#dh-quick').innerHTML = `${icons.brush} Open the quick editor with your design`;
    } catch (err: any) {
      status.className = 'small bad';
      status.textContent = String(err?.message ?? err);
    }
  };
  $<HTMLButtonElement>('#dh-quick').onclick = () => editorView(body, plan ?? undefined);
  $<HTMLButtonElement>('#dh-mp').onclick = () => minipaintView(body, plan);
  drawPlan();
  drawDesigners();
}

/** miniPaint (free, open source) inside Theo AI, opened with the AI's design as editable layers. */
function minipaintView(body: HTMLElement, plan: Plan | null) {
  const p = plan ?? { kicker: 'Theo AI', headline: 'Your headline here', details: 'Date · Time', footer: 'Place', colors: ['#14213d', '#fca311'], font: 'serif' as const };
  body.innerHTML = `
    <div class="mp">
      <div class="mp-bar">
        <button class="btn sm ghost" type="button" id="mp-back">${icons.back} Design home</button>
        <span class="small muted" id="mp-status" role="status">Opening miniPaint…</span>
        <button class="btn sm primary" type="button" id="mp-save">${icons.download} Save picture</button>
      </div>
      <iframe class="mp-frame" id="mp-frame" title="miniPaint editor" src="${import.meta.env.BASE_URL}minipaint/index.html"></iframe>
      <p class="small muted">Tip: pick the arrow tool to move things, the T tool to change words, and Layer → to add more. miniPaint is made by ViliusL (MIT licence).</p>
    </div>`;
  const frame = body.querySelector<HTMLIFrameElement>('#mp-frame')!;
  const status = body.querySelector<HTMLElement>('#mp-status')!;
  const win = () => frame.contentWindow as any;
  frame.onload = async () => {
    for (let i = 0; i < 50 && !win()?.FileOpen; i++) await new Promise((r) => setTimeout(r, 100));
    try {
      await win().FileOpen.load_json(minipaintDoc(p), false);
      await new Promise((r) => setTimeout(r, 300));
      // Fit the whole design in the window.
      const fit = [...win().document.querySelectorAll('button')].find((b: HTMLButtonElement) => /fit/i.test(b.textContent + (b.title || '') + (b.getAttribute('aria-label') || '')));
      fit?.click();
      status.textContent = plan ? 'Your design is ready to edit.' : 'A sample design is ready. Write your design first to fill in your words.';
    } catch {
      status.textContent = 'miniPaint opened, but the design could not be loaded. You can still draw.';
    }
  };
  body.querySelector<HTMLButtonElement>('#mp-back')!.onclick = () => designView(body);
  body.querySelector<HTMLButtonElement>('#mp-save')!.onclick = async () => {
    const L = win()?.Layers;
    if (!L) return;
    const dim = L.get_dimensions();
    const c = document.createElement('canvas');
    c.width = dim.width;
    c.height = dim.height;
    L.convert_layers_to_canvas(c.getContext('2d'));
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    if (!blob) return;
    await saveFile(blob, safeName(p.headline, 'png', 'theo-design'), 'Save your design');
    status.textContent = 'Picture saved.';
  };
}
