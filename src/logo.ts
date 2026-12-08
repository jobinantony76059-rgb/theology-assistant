// The Theo AI logo: the word "Theo AI" drawn with simple strokes, with the Holy Spirit (a descending dove)
// inside the "o". Drawn as shapes (not a font) so it looks the same on every phone and computer.

/** The dove, drawn in a 24×24 box, placed with its centre at (cx, cy) and scaled by s. */
export const dove = (cx: number, cy: number, s: number) => `<g transform="translate(${cx - 12 * s} ${cy - 12.4 * s}) scale(${s})">
  <path d="M11.3 10.6C9.1 7.2 5.6 4.5.6 3.9c.8 1.6 1.8 2.8 3 3.6-.8.2-1.4.2-2 .1 1.6 2.1 3.8 3.3 6.2 3.7-.6.3-1.2.5-1.8.6 1.6 1 3.4 1.3 5.2 1z"/>
  <path d="M12.7 10.6c2.2-3.4 5.7-6.1 10.7-6.7-.8 1.6-1.8 2.8-3 3.6.8.2 1.4.2 2 .1-1.6 2.1-3.8 3.3-6.2 3.7.6.3 1.2.5 1.8.6-1.6 1-3.4 1.3-5.2 1z"/>
  <path d="M12 6.6c1.7 1.6 2.3 4.7 1.7 7.8-.3 1.6-.8 2.9-1.7 4.1-.9-1.2-1.4-2.5-1.7-4.1-.6-3.1 0-6.2 1.7-7.8z"/>
  <circle cx="12" cy="19.4" r="2.3"/>
  <path d="M11.2 21.3 12 23l.8-1.7z"/>
  <path d="M12 7.4 9.6 2.8q2.4-1 4.8 0z"/>
</g>`;

let n = 0;

/** The "Theo AI" wordmark (takes the text colour around it). */
export function wordmark(): string {
  const id = `theo-m${++n}`;
  return `<svg class="wordmark" viewBox="2 6 262 72" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Theo AI">
  <defs><mask id="${id}"><rect width="300" height="100" fill="#fff"/><g fill="#000" stroke="none">${dove(162, 54, 1.12)}</g></mask></defs>
  <path class="wm-stroke" pathLength="1" d="M10 18H46M28 18V70"/>
  <path class="wm-stroke" pathLength="1" d="M58 14V70M58 47a15 15 0 0 1 30 0V70"/>
  <path class="wm-stroke" pathLength="1" d="M101 54H131A15.5 15.5 0 1 0 126.6 64.9"/>
  <circle class="wm-o" cx="162" cy="54" r="20" fill="currentColor" stroke="none" mask="url(#${id})"/>
  <path class="wm-stroke" pathLength="1" d="M204 70 222 18 240 70M210.5 52.5H233.5"/>
  <path class="wm-stroke" pathLength="1" d="M256 18V70"/>
</svg>`;
}

/** The round dove mark on its own (used where the full word does not fit). */
export function doveMark(): string {
  const id = `theo-d${++n}`;
  return `<svg class="dove-mark" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Theo AI">
  <defs><mask id="${id}"><rect width="48" height="48" fill="#fff"/><g fill="#000">${dove(24, 24, 1.45)}</g></mask></defs>
  <circle cx="24" cy="24" r="22" fill="currentColor" mask="url(#${id})"/>
</svg>`;
}

/** The app icon (black rounded square with the white dove mark). Same drawing as public/icon.svg. */
export function appIconSvg(size: number, opts: { rounded: boolean; scale: number }): string {
  const r = opts.rounded ? 112 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#151515"/><stop offset="1" stop-color="#000"/></linearGradient>
  <mask id="mi"><rect width="512" height="512" fill="#fff"/><g fill="#000">${dove(256, 256, 8.6 * opts.scale)}</g></mask></defs>
  <rect width="512" height="512" rx="${r}" fill="url(#g)"/>
  <circle cx="256" cy="256" r="${158 * opts.scale}" fill="#fff" mask="url(#mi)"/>
</svg>`;
}

/** Put the logo into every element marked data-logo="word" or data-logo="mark". */
export function fillLogos(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-logo]').forEach((el) => {
    el.innerHTML = el.dataset.logo === 'mark' ? doveMark() : wordmark();
  });
}
