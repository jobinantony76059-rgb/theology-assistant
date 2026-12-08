// Draws the app icon (same design as public/icon.svg) into PNG files.
// No extra tools needed. Run with:  npm run icons
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const TOP = hex('#111111'), BOT = hex('#000000'), GOLD = hex('#ffffff'), PAGE = hex('#bdbdbd');

const quad = (a, b, c, t) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c;
function inRoundRect(x, y, x0, y0, w, h, r) {
  if (x < x0 || y < y0 || x > x0 + w || y > y0 + h) return false;
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r);
  const cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
function inBook(x, y) {
  if (x < 96 || x > 416) return false;
  const mx = x <= 256 ? x : 512 - x; // mirror right half
  const t = (mx - 96) / 160;
  const top = quad(336, 300, 344, t);
  const bot = quad(372, 340, 384, t);
  return y >= top && y <= bot;
}

/** colour at a point in the 512x512 design, or null if transparent */
function sample(x, y, { rounded, scale }) {
  if (rounded && !inRoundRect(x, y, 0, 0, 512, 512, 112)) return null;
  if (!rounded && (x < 0 || y < 0 || x > 512 || y > 512)) return null;
  // content is scaled around the centre (smaller for maskable icons)
  const cx = 256 + (x - 256) / scale;
  const cy = 256 + (y - 256) / scale;
  if (inRoundRect(cx, cy, 232, 96, 48, 232, 8) || inRoundRect(cx, cy, 168, 152, 176, 48, 8)) return GOLD;
  if (inBook(cx, cy)) return PAGE;
  const t = y / 512;
  return TOP.map((v, i) => v + (BOT[i] - v) * t);
}

function render(size, opts) {
  const out = Buffer.alloc(size * size * 4);
  const ss = 4;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const x = ((px + (sx + 0.5) / ss) / size) * 512;
          const y = ((py + (sy + 0.5) / ss) / size) * 512;
          const c = sample(x, y, opts);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
        }
      }
      const i = (py * size + px) * 4;
      if (a) { out[i] = r / a; out[i + 1] = g / a; out[i + 2] = b / a; }
      out[i + 3] = Math.round((a / (ss * ss)) * 255);
    }
  }
  return png(size, out);
}

mkdirSync('public', { recursive: true });
const files = [
  ['public/pwa-192.png', 192, { rounded: true, scale: 1 }],
  ['public/pwa-512.png', 512, { rounded: true, scale: 1 }],
  ['public/maskable-512.png', 512, { rounded: false, scale: 0.78 }],
  ['public/apple-touch-icon.png', 180, { rounded: false, scale: 0.9 }],
  ['public/favicon-48.png', 48, { rounded: true, scale: 1 }],
];
for (const [file, size, opts] of files) {
  writeFileSync(file, render(size, opts));
  console.log('made', file);
}

// ---- Android app icons and splash (only when the android/ folder exists) ----
import { existsSync, readdirSync } from 'node:fs';
const RES = 'android/app/src/main/res';
if (existsSync(RES)) {
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    writeFileSync(`${RES}/mipmap-${d}/ic_launcher.png`, render(48 * k, { rounded: true, scale: 1 }));
    writeFileSync(`${RES}/mipmap-${d}/ic_launcher_round.png`, render(48 * k, { rounded: true, scale: 1 }));
    // Adaptive icon foreground: 108dp canvas, the phone masks it to a circle/squircle.
    writeFileSync(`${RES}/mipmap-${d}/ic_launcher_foreground.png`, render(108 * k, { rounded: false, scale: 0.62 }));
  }
  // Plain black splash background (Android 12+ shows the app icon on top of it).
  const black = Buffer.alloc(8 * 8 * 4);
  for (let i = 3; i < black.length; i += 4) black[i] = 255;
  for (const dir of readdirSync(RES).filter((n) => n.startsWith('drawable'))) {
    if (existsSync(`${RES}/${dir}/splash.png`)) writeFileSync(`${RES}/${dir}/splash.png`, png(8, black));
  }
  console.log('made Android icons and splash');
}
