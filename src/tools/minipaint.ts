// Turns the AI's design into a miniPaint file (miniPaint: free, open-source editor by ViliusL, MIT licence, hosted in /minipaint/).

export interface MpPlan { kicker: string; headline: string; details: string; footer: string; colors: string[]; font: 'serif' | 'sans' }

export const MP_W = 1080;
export const MP_H = 1350;

/** Black or white, whichever reads better on this colour. */
export function inkOn(hex: string): string {
  const h = hex.replace('#', '');
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) || 0);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000000' : '#ffffff';
}

export function minipaintDoc(p: MpPlan) {
  const [main, accent] = p.colors;
  const ink = inkOn(main);
  const head = p.font === 'sans' ? 'Arial' : 'Georgia';
  let id = 0;
  const base = (name: string, type: string, x: number, y: number, width: number, height: number) => ({
    id: ++id, parent_id: 0, name, type, link: null, x, y, width, height, width_original: null, height_original: null,
    visible: true, is_vector: true, hide_selection_if_active: false, opacity: 100, order: id, composition: 'source-over',
    rotate: 0, status: null, color: null, filters: [] as unknown[], render_function: [type, 'render'], data: null as unknown, params: {} as Record<string, unknown>,
  });
  const shape = (name: string, type: string, x: number, y: number, w: number, h: number, fill: string, opacity = 100) => {
    const l = base(name, type, x, y, w, h);
    l.opacity = opacity;
    l.params = { fill: true, border: false, border_size: 1, border_color: fill, fill_color: fill, square: false, circle: type === 'ellipse', radius: 0 };
    return l;
  };
  const text = (name: string, t: string, x: number, y: number, w: number, h: number, size: number, color: string, family: string, bold = false) => {
    const l = base(name, 'text', x, y, w, h);
    l.data = t.split('\n').map((line) => [{ text: line, meta: { family, size, bold, fill_color: color } }]);
    l.params = { boundary: 'box', text_direction: 'ltr', wrap_direction: 'ttb', halign: 'left', valign: 'top', wrap: 'word' };
    return l;
  };
  const layers = [
    shape('Background colour', 'rectangle', 0, 0, MP_W, MP_H, main),
    shape('Big circle', 'ellipse', 620, -260, 760, 760, accent, 35),
    shape('Small circle', 'ellipse', -180, 1040, 460, 460, ink, 8),
    shape('Accent bar', 'rectangle', 100, 300, 140, 12, accent),
    text('Kicker', p.kicker.toUpperCase(), 100, 200, 880, 60, 34, accent, 'Arial', true),
    text('Headline', p.headline, 100, 360, 880, 520, 108, ink, head, true),
    text('Details', p.details, 100, 1060, 880, 70, 40, ink, 'Arial'),
    text('Footer', p.footer, 100, 1150, 880, 60, 32, ink, 'Arial'),
  ];
  return {
    info: { width: MP_W, height: MP_H, about: 'Made with Theo AI. Opened in miniPaint.', date: new Date().toISOString().slice(0, 10), version: '4.7.1', layer_active: layers.length },
    layers,
    data: [] as unknown[],
  };
}
