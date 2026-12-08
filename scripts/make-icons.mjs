// Makes every app icon (website, Android, Windows) from the Theo AI dove logo in src/logo.ts.
// Uses the Tauri icon tool to turn the drawing into PNG files. Run with:  npm run icons
import { writeFileSync, mkdirSync, copyFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appIconSvg } from '../src/logo.ts';

const TMP = join(tmpdir(), 'theo-icons');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });

/** Draw one icon style at the given PNG sizes; returns a function giving the file for a size. */
function make(name, opts, sizes) {
  const svg = join(TMP, `${name}.svg`);
  writeFileSync(svg, appIconSvg(1024, opts));
  const out = join(TMP, name);
  execSync(`npx tauri icon "${svg}" -o "${out}" --png ${sizes.join(',')}`, { stdio: 'ignore' });
  return (size) => join(out, `${size}x${size}.png`);
}

// Website icons and the favicon drawing.
writeFileSync('public/icon.svg', appIconSvg(512, { rounded: true, scale: 1 }));
const rounded = make('rounded', { rounded: true, scale: 1 }, [48, 72, 96, 144, 192, 512]);
const maskable = make('maskable', { rounded: false, scale: 0.78 }, [512]);
const apple = make('apple', { rounded: false, scale: 0.9 }, [180]);
const fg = make('foreground', { rounded: false, scale: 0.62 }, [108, 162, 216, 324, 432]);
copyFileSync(rounded(192), 'public/pwa-192.png');
copyFileSync(rounded(512), 'public/pwa-512.png');
copyFileSync(rounded(48), 'public/favicon-48.png');
copyFileSync(maskable(512), 'public/maskable-512.png');
copyFileSync(apple(180), 'public/apple-touch-icon.png');
console.log('made website icons');

// Android app icons.
const RES = 'android/app/src/main/res';
if (existsSync(RES)) {
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    copyFileSync(rounded(48 * k), `${RES}/mipmap-${d}/ic_launcher.png`);
    copyFileSync(rounded(48 * k), `${RES}/mipmap-${d}/ic_launcher_round.png`);
    copyFileSync(fg(108 * k), `${RES}/mipmap-${d}/ic_launcher_foreground.png`);
  }
  console.log('made Android icons');
}

// Windows app icons.
execSync('npx tauri icon public/pwa-512.png -o src-tauri/icons', { stdio: 'ignore' });
for (const d of ['android', 'ios']) rmSync(join('src-tauri/icons', d), { recursive: true, force: true });
console.log('made Windows icons:', readdirSync('src-tauri/icons').length, 'files');
