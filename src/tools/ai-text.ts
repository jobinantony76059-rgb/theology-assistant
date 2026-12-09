// Ask the AI for a piece of text outside the chat (used by the slides maker and the design studio).
import { ask } from '../providers';

export async function aiText(system: string, prompt: string, onStatus: (s: string) => void = () => {}): Promise<string> {
  let out = '';
  const msgs = [{ role: 'user' as const, content: prompt }];
  try {
    await ask({
      system,
      messages: msgs,
      compactMessages: msgs,
      offlineSystem: system,
      offlineMessages: msgs,
      offlineLong: true,
      signal: new AbortController().signal,
      onToken: (t) => (out += t),
      onStatus,
      onReplace: (t) => (out = t),
    });
  } catch (e: any) {
    const m = String(e?.message ?? e);
    if (m === 'NO_KEY') throw new Error('Please add a free API key in Settings first.');
    if (m === 'OFFLINE_NO_BRAIN') throw new Error("You're offline. Download the offline brain in Settings, or connect to the internet.");
    throw e;
  }
  return out.trim();
}

/** Save or share a file: Android opens the Share sheet; the laptop and website download it. */
export async function saveFile(blob: Blob, name: string, dialogTitle = 'Save or send the file'): Promise<void> {
  if ((window as any).Capacitor?.isNativePlatform?.()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const data = await new Promise<string>((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result).split(',')[1] ?? '');
      fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(blob);
    });
    const { uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    await Share.share({ title: name, files: [uri], dialogTitle });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const safeName = (t: string, ext: string, fallback: string) =>
  `${(t || fallback).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || fallback}.${ext}`;
