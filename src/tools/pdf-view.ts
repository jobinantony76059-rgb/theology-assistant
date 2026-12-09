// The PDF maker screen: edit the cover page (logos, college, submitted to/by, extra lines), the page layout,
// and the content (answers, your own text, pictures, page breaks), then preview and save the PDF.
import { icons } from '../icons';
import {
  blankAssignment, loadAssignment, makePdf, previewPages, saveAssignment, savePdf, shrinkPicture,
  type Align, type Assignment, type CoverLine, type Part,
} from './pdf';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode) => root.querySelector(sel) as T;
const uid = () => crypto.randomUUID();

/** Small row of choice buttons. */
const seg = (name: string, values: [string, string][], current: string) =>
  `<div class="seg" role="radiogroup" data-seg="${name}">${values
    .map(([v, label]) => `<button type="button" role="radio" aria-checked="${v === current}" data-v="${v}">${label}</button>`)
    .join('')}</div>`;
const ALIGN: [string, string][] = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']];

let saveTimer: number | undefined;

export async function pdfEditor(body: HTMLElement) {
  const a = await loadAssignment();
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => saveAssignment(a), 250);
  };
  const field = (id: string, label: string, value: string, ph = '') =>
    `<label class="field">${label}<input id="${id}" value="${esc(value)}" placeholder="${esc(ph)}" /></label>`;

  body.innerHTML = `
    <div class="pdf-editor">
      <details class="pdf-card" open>
        <summary>${icons.file} Cover page</summary>
        <label class="check"><input type="checkbox" id="p-cover" ${a.cover ? 'checked' : ''}/> Add a cover page</label>
        <div id="cover-fields" ${a.cover ? '' : 'hidden'}>
          <div class="field">Logos <span class="small muted">(college, seminary or congregation; up to two)</span></div>
          <div class="logo-slots">
            ${['logo', 'logo2'].map((k, i) => `<div class="logo-slot" data-slot="${k}">
              <div class="logo-box">${a[k as 'logo'] ? `<img src="${a[k as 'logo']!.data}" alt="Logo ${i + 1}" />` : `<span class="small muted">${i ? 'Right logo (optional)' : 'Main logo'}</span>`}</div>
              <label class="btn sm">${icons.upload} ${a[k as 'logo'] ? 'Change' : 'Upload'}<input type="file" accept="image/*" hidden data-logo-input="${k}" /></label>
              ${a[k as 'logo'] ? `<button type="button" class="btn sm" data-logo-del="${k}">Remove</button>` : ''}
            </div>`).join('')}
          </div>
          <div class="field">Cover picture <span class="small muted">(optional, shown under the title: an icon, the chapel, etc.)</span></div>
          <div class="logo-slots"><div class="logo-slot" data-slot="coverImage">
            <div class="logo-box">${a.coverImage ? `<img src="${a.coverImage.data}" alt="Cover picture" />` : '<span class="small muted">Cover picture</span>'}</div>
            <label class="btn sm">${icons.upload} ${a.coverImage ? 'Change' : 'Upload'}<input type="file" accept="image/*" hidden data-logo-input="coverImage" /></label>
            ${a.coverImage ? '<button type="button" class="btn sm" data-logo-del="coverImage">Remove</button>' : ''}
          </div></div>
          <div class="field">Logo size ${seg('logoSize', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']], a.logoSize)}</div>
          ${field('c-inst', 'College / seminary', a.institution, "e.g. St. Joseph's Pontifical Seminary")}
          ${field('c-dept', 'Department', a.department, 'e.g. Department of Theology')}
          ${field('c-course', 'Course / subject', a.course, 'e.g. Pneumatology (TH 204)')}
          ${field('c-title', 'Title', a.title, 'e.g. The Holy Spirit in the Life of the Church')}
          ${field('c-sub', 'Subtitle', a.subtitle, 'optional')}
          <div class="two">
            ${field('c-to', 'Submitted to', a.submittedTo, 'e.g. Rev. Dr. Thomas')}
            ${field('c-torole', 'Their title / role', a.submittedToRole, 'e.g. Professor of Dogmatic Theology')}
          </div>
          <div class="two">
            ${field('c-by', 'Submitted by', a.author)}
            ${field('c-class', 'Class / year', a.className, 'e.g. II B.Th.')}
          </div>
          <div class="two">
            ${field('c-roll', 'Roll no.', a.rollNo, 'optional')}
            ${field('c-date', 'Date', a.dateText, 'blank = today')}
          </div>
          <div class="field">Extra lines <span class="small muted">(anything else for the cover)</span></div>
          <div id="extra-lines" class="extra-lines"></div>
          <button type="button" class="btn sm" id="add-line">${icons.plus} Add a line</button>
        </div>
      </details>

      <details class="pdf-card">
        <summary>${icons.list} Page layout</summary>
        <div class="field">Paper ${seg('size', [['A4', 'A4'], ['LETTER', 'Letter']], a.page.size)}</div>
        <div class="field">Margins ${seg('margins', [['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']], a.page.margins)}</div>
        <div class="field">Text size ${seg('fontSize', [['10', '10'], ['11', '11'], ['12', '12'], ['13', '13']], String(a.page.fontSize))}</div>
        <div class="field">Line spacing ${seg('spacing', [['1.15', 'Single'], ['1.35', '1.3'], ['1.6', '1.5'], ['2', 'Double']], String(a.page.spacing))}</div>
        <div class="field">Text alignment ${seg('align', [['justify', 'Justified'], ['left', 'Left']], a.page.align)}</div>
        <label class="check"><input type="checkbox" id="pg-num" ${a.page.numbers ? 'checked' : ''}/> Page numbers</label>
        ${field('pg-head', 'Header on every page (optional)', a.page.header, 'e.g. Pneumatology Assignment · Br. Sonu')}
      </details>

      <details class="pdf-card" open>
        <summary>${icons.book} Content</summary>
        <p class="small muted">Tap <b>Add to PDF</b> under any answer to bring it here. You can edit every part, add your own text, pictures and page breaks.</p>
        <div class="part-list" id="p-list"></div>
        <div class="add-bar">
          <label class="field">Add new part
            <select id="add-where"></select></label>
          <div class="add-btns">
            <button type="button" class="btn sm" data-add="text">${icons.newChat} Text</button>
            <label class="btn sm">${icons.image} Picture<input type="file" accept="image/*" hidden id="add-image" /></label>
            <button type="button" class="btn sm" data-add="break">${icons.file} Page break</button>
          </div>
        </div>
      </details>

      <p class="small muted" id="p-status" role="status"></p>
      <div class="pdf-actions">
        <button class="btn wide" type="button" id="p-preview">${icons.sparkle} Preview</button>
        <button class="btn primary wide" type="button" id="p-make">${icons.download} Make PDF</button>
      </div>
      <div class="pdf-preview" id="p-pages"></div>
      <button class="btn wide" type="button" id="p-clear">Start a new assignment</button>
    </div>`;

  const status = $('#p-status', body);
  const setStatus = (t: string, cls = 'muted') => {
    status.className = `small ${cls}`;
    status.textContent = t;
  };

  // ---- text fields ----
  const bind = (id: string, set: (v: string) => void) =>
    ($<HTMLInputElement>(id, body).oninput = (e) => {
      set((e.target as HTMLInputElement).value);
      save();
    });
  bind('#c-inst', (v) => (a.institution = v));
  bind('#c-dept', (v) => (a.department = v));
  bind('#c-course', (v) => (a.course = v));
  bind('#c-title', (v) => (a.title = v));
  bind('#c-sub', (v) => (a.subtitle = v));
  bind('#c-to', (v) => (a.submittedTo = v));
  bind('#c-torole', (v) => (a.submittedToRole = v));
  bind('#c-by', (v) => (a.author = v));
  bind('#c-class', (v) => (a.className = v));
  bind('#c-roll', (v) => (a.rollNo = v));
  bind('#c-date', (v) => (a.dateText = v));
  bind('#pg-head', (v) => (a.page.header = v));
  $<HTMLInputElement>('#p-cover', body).onchange = (e) => {
    a.cover = (e.target as HTMLInputElement).checked;
    $('#cover-fields', body).hidden = !a.cover;
    save();
  };
  $<HTMLInputElement>('#pg-num', body).onchange = (e) => {
    a.page.numbers = (e.target as HTMLInputElement).checked;
    save();
  };

  // ---- choice buttons (logo size and page layout) ----
  body.querySelectorAll<HTMLElement>('.pdf-card > .field > .seg, .pdf-card .field .seg[data-seg]').forEach((g) => {
    if (g.closest('.extra-line, .part-row')) return;
    g.querySelectorAll<HTMLButtonElement>('button').forEach(
      (b) =>
        (b.onclick = () => {
          g.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
          const v = b.dataset.v!;
          const k = g.dataset.seg!;
          if (k === 'logoSize') a.logoSize = v as Assignment['logoSize'];
          else if (k === 'fontSize' || k === 'spacing') (a.page as any)[k] = Number(v);
          else (a.page as any)[k] = v;
          save();
        }),
    );
  });

  // ---- logos ----
  body.querySelectorAll<HTMLInputElement>('[data-logo-input]').forEach(
    (inp) =>
      (inp.onchange = async () => {
        const f = inp.files?.[0];
        if (!f) return;
        try {
          const k = inp.dataset.logoInput as 'logo' | 'logo2' | 'coverImage';
          a[k] = await shrinkPicture(f, k === 'coverImage' ? 1200 : 700, k !== 'coverImage');
          await saveAssignment(a);
          pdfEditor(body);
        } catch {
          setStatus('Could not open this picture. Please try another one.', 'bad');
        }
      }),
  );
  body.querySelectorAll<HTMLButtonElement>('[data-logo-del]').forEach(
    (b) =>
      (b.onclick = async () => {
        delete a[b.dataset.logoDel as 'logo' | 'logo2' | 'coverImage'];
        await saveAssignment(a);
        pdfEditor(body);
      }),
  );

  // ---- extra cover lines ----
  const linesEl = $('#extra-lines', body);
  const renderLines = () => {
    linesEl.innerHTML = a.extra
      .map(
        (l, i) => `<div class="extra-line" data-i="${i}">
          <input class="xl-text" value="${esc(l.text)}" placeholder="e.g. A paper presented for the seminar on…" aria-label="Extra line ${i + 1}" />
          <div class="xl-opts">
            ${seg('align', ALIGN, l.align)}
            ${seg('size', [['small', 'S'], ['normal', 'M'], ['large', 'L']], l.size)}
            <button type="button" class="btn sm xl-bold" aria-pressed="${!!l.bold}"><b>B</b></button>
            <button type="button" class="icon-btn" data-del aria-label="Remove line ${i + 1}">${icons.trash}</button>
          </div></div>`,
      )
      .join('');
    linesEl.querySelectorAll<HTMLElement>('.extra-line').forEach((row) => {
      const l = a.extra[Number(row.dataset.i)];
      $<HTMLInputElement>('.xl-text', row).oninput = (e) => {
        l.text = (e.target as HTMLInputElement).value;
        save();
      };
      row.querySelectorAll<HTMLElement>('.seg').forEach((g) =>
        g.querySelectorAll<HTMLButtonElement>('button').forEach(
          (b) =>
            (b.onclick = () => {
              g.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
              if (g.dataset.seg === 'align') l.align = b.dataset.v as Align;
              else l.size = b.dataset.v as CoverLine['size'];
              save();
            }),
        ),
      );
      const bold = $<HTMLButtonElement>('.xl-bold', row);
      bold.onclick = () => {
        l.bold = !l.bold;
        bold.setAttribute('aria-pressed', String(l.bold));
        save();
      };
      $<HTMLButtonElement>('[data-del]', row).onclick = () => {
        a.extra.splice(a.extra.indexOf(l), 1);
        save();
        renderLines();
      };
    });
  };
  renderLines();
  $<HTMLButtonElement>('#add-line', body).onclick = () => {
    a.extra.push({ id: uid(), text: '', align: 'center', size: 'normal' });
    save();
    renderLines();
    (linesEl.querySelector('.extra-line:last-child .xl-text') as HTMLInputElement | null)?.focus();
  };

  // ---- content parts ----
  const list = $('#p-list', body);
  const where = $<HTMLSelectElement>('#add-where', body);
  const open = new Set<string>();
  const render = () => {
    list.innerHTML = a.parts.length
      ? a.parts.map((p, i) => partRow(p, i, a.parts.length, open.has(p.id))).join('')
      : `<p class="small muted center">Nothing added yet.</p>`;
    where.innerHTML =
      `<option value="end">At the end</option><option value="start">At the beginning</option>` +
      a.parts.map((p, i) => `<option value="${i}">After part ${i + 1}${p.heading ? ': ' + esc(p.heading.slice(0, 30)) : ''}</option>`).join('');
    list.querySelectorAll<HTMLElement>('.part-row').forEach((row) => wirePart(row));
  };
  const wirePart = (row: HTMLElement) => {
    const i = Number(row.dataset.i);
    const p = a.parts[i];
    const move = (d: number) => {
      a.parts.splice(i, 1);
      a.parts.splice(i + d, 0, p);
      save();
      render();
    };
    $<HTMLButtonElement>('[data-up]', row).onclick = () => move(-1);
    $<HTMLButtonElement>('[data-down]', row).onclick = () => move(1);
    $<HTMLButtonElement>('[data-del]', row).onclick = () => {
      if (p.kind !== 'break' && (p.content.length > 200 || p.image) && !confirm('Remove this part?')) return;
      a.parts.splice(i, 1);
      save();
      render();
    };
    const edit = row.querySelector<HTMLButtonElement>('[data-edit]');
    if (edit)
      edit.onclick = () => {
        open.has(p.id) ? open.delete(p.id) : open.add(p.id);
        render();
      };
    const head = row.querySelector<HTMLInputElement>('.part-head');
    if (head)
      head.oninput = () => {
        p.heading = head.value;
        save();
      };
    const text = row.querySelector<HTMLTextAreaElement>('.part-text');
    if (text)
      text.oninput = () => {
        p.content = text.value;
        save();
      };
    const cap = row.querySelector<HTMLInputElement>('.part-cap');
    if (cap)
      cap.oninput = () => {
        p.caption = cap.value;
        save();
      };
    row.querySelectorAll<HTMLElement>('.seg').forEach((g) =>
      g.querySelectorAll<HTMLButtonElement>('button').forEach(
        (b) =>
          (b.onclick = () => {
            g.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
            if (g.dataset.seg === 'align') p.align = b.dataset.v as Align;
            else p.size = b.dataset.v as Part['size'];
            save();
          }),
      ),
    );
    const rep = row.querySelector<HTMLInputElement>('.part-replace');
    if (rep)
      rep.onchange = async () => {
        const f = rep.files?.[0];
        if (!f) return;
        p.image = await shrinkPicture(f, 1600, false);
        save();
        render();
      };
  };
  const insertAt = () => (where.value === 'end' ? a.parts.length : where.value === 'start' ? 0 : Number(where.value) + 1);
  const add = (p: Part) => {
    a.parts.splice(insertAt(), 0, p);
    if (p.kind !== 'break') open.add(p.id);
    save();
    render();
  };
  body.querySelectorAll<HTMLButtonElement>('[data-add]').forEach(
    (b) =>
      (b.onclick = () =>
        add(b.dataset.add === 'break'
          ? { id: uid(), kind: 'break', heading: '', content: '' }
          : { id: uid(), kind: 'text', heading: 'New section', content: '' })),
  );
  $<HTMLInputElement>('#add-image', body).onchange = async (e) => {
    const inp = e.target as HTMLInputElement;
    const f = inp.files?.[0];
    inp.value = '';
    if (!f) return;
    try {
      add({ id: uid(), kind: 'image', heading: '', content: '', image: await shrinkPicture(f, 1600, false), size: 'medium', align: 'center', caption: '' });
    } catch {
      setStatus('Could not open this picture. Please try another one.', 'bad');
    }
  };
  render();

  // ---- preview, make, clear ----
  const build = async () => {
    clearTimeout(saveTimer);
    await saveAssignment(a);
    return makePdf(a);
  };
  $<HTMLButtonElement>('#p-preview', body).onclick = async () => {
    setStatus('Making a preview…');
    try {
      const pages = $('#p-pages', body);
      await previewPages(await build(), pages);
      setStatus('');
      pages.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err: any) {
      setStatus(`Could not make the preview: ${err?.message ?? err}`, 'bad');
    }
  };
  $<HTMLButtonElement>('#p-make', body).onclick = async () => {
    const btn = $<HTMLButtonElement>('#p-make', body);
    btn.disabled = true;
    setStatus('Making the PDF…');
    try {
      const how = await savePdf(await build(), a.title);
      setStatus(how === 'shared' ? 'PDF ready. Choose where to save or send it.' : 'PDF saved to your Downloads folder.', 'ok');
    } catch (err: any) {
      setStatus(`Could not make the PDF: ${err?.message ?? err}`, 'bad');
    } finally {
      btn.disabled = false;
    }
  };
  $<HTMLButtonElement>('#p-clear', body).onclick = async () => {
    if (!confirm('Start a new assignment? The content will be removed (the cover details and logos are kept).')) return;
    const fresh = blankAssignment();
    Object.assign(a, { title: fresh.title, subtitle: '', parts: [], extra: a.extra });
    await saveAssignment(a);
    pdfEditor(body);
  };
}

function partRow(p: Part, i: number, n: number, isOpen: boolean): string {
  const btns = `<span class="part-btns">
      ${p.kind === 'break' ? '' : `<button type="button" class="icon-btn" data-edit aria-label="${isOpen ? 'Close' : 'Edit'} part ${i + 1}" aria-expanded="${isOpen}">${isOpen ? icons.check : icons.newChat}</button>`}
      <button type="button" class="icon-btn" data-up aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${icons.up}</button>
      <button type="button" class="icon-btn" data-down aria-label="Move down" ${i === n - 1 ? 'disabled' : ''}>${icons.down}</button>
      <button type="button" class="icon-btn" data-del aria-label="Remove part ${i + 1}">${icons.trash}</button>
    </span>`;
  if (p.kind === 'break')
    return `<div class="part-row part-break" data-i="${i}"><span class="part-n">${i + 1}</span>
      <span class="part-txt"><span class="small muted">— Page break —</span></span>${btns}</div>`;
  const isImg = p.kind === 'image';
  const summary = isImg
    ? `<img class="part-thumb" src="${p.image?.data ?? ''}" alt="" />`
    : `<span class="small muted">${esc(p.content.replace(/[#*_>`]/g, '').replace(/\s+/g, ' ').slice(0, 90)) || 'Empty — tap edit to write'}${p.content ? '… · ' + p.content.split(/\s+/).length + ' words' : ''}</span>`;
  const editor = !isOpen
    ? ''
    : isImg
      ? `<div class="part-edit">
          <div class="field">Size ${seg('size', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large'], ['full', 'Full width']], p.size ?? 'medium')}</div>
          <div class="field">Position ${seg('align', ALIGN, p.align ?? 'center')}</div>
          <label class="field">Caption<input class="part-cap" value="${esc(p.caption ?? '')}" placeholder="e.g. Fig. 1: Icon of Pentecost" /></label>
          <label class="field">Text under the picture (optional)<textarea class="part-text" rows="3">${esc(p.content)}</textarea></label>
          <label class="btn sm">${icons.upload} Replace picture<input type="file" accept="image/*" hidden class="part-replace" /></label>
        </div>`
      : `<div class="part-edit"><label class="field">Text <span class="small muted">(# Heading, **bold**, *italic*, - list)</span>
          <textarea class="part-text" rows="10">${esc(p.content)}</textarea></label></div>`;
  return `<div class="part-row${isOpen ? ' open' : ''}" data-i="${i}">
    <div class="part-top"><span class="part-n">${i + 1}</span>
      <span class="part-txt"><input class="part-head" value="${esc(p.heading)}" placeholder="${isImg ? 'Heading (optional)' : 'Heading'}" aria-label="Heading of part ${i + 1}" />${summary}</span>
      ${btns}</div>
    ${editor}</div>`;
}
