import type { CloudId } from './providers/types';

export interface ProviderSettings {
  key: string;
  model: string;
  url?: string;
}

export type OfflineModelKey = 'light' | 'balanced' | 'best' | 'pro' | 'small' | 'standard' | 'tiny';

export interface Settings {
  /** Order of the online (cloud) services. */
  order: CloudId[];
  providers: Record<CloudId, ProviderSettings>;
  lmstudio: { enabled: boolean; url: string; model: string };
  offline: { model: OfflineModelKey; ready: OfflineModelKey | ''; gpu: boolean };
  /** auto = online first, then local brains; offline = never use the internet for answers. */
  mode: 'auto' | 'offline';
}

// Default models. They can change over time: use "Check key" in Settings to pick from the live list.
export const DEFAULTS: Settings = {
  order: ['gemini', 'groq', 'openrouter'],
  providers: {
    gemini: { key: '', model: 'gemini-flash-latest' },
    groq: { key: '', model: 'llama-3.3-70b-versatile' },
    openrouter: { key: '', model: 'openrouter/free' },
  },
  lmstudio: { enabled: false, url: 'http://localhost:1234/v1', model: '' },
  offline: { model: 'light', ready: '', gpu: false },
  mode: 'auto',
};

const STORE = 'ta-settings';
const CLOUD: CloudId[] = ['gemini', 'groq', 'openrouter'];

/** Settings (including API keys) live only in this browser's localStorage. */
export function loadSettings(): Settings {
  const merged = structuredClone(DEFAULTS);
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return merged;
    const s = JSON.parse(raw) as Partial<Settings>;
    // Keep the saved order, drop unknown names, then add any services that are new in this version.
    if (Array.isArray(s.order)) {
      const kept = s.order.filter((id): id is CloudId => CLOUD.includes(id as CloudId));
      merged.order = [...new Set([...kept, ...CLOUD])];
    }
    for (const id of CLOUD) Object.assign(merged.providers[id], s.providers?.[id] ?? {});
    Object.assign(merged.lmstudio, s.lmstudio ?? {});
    Object.assign(merged.offline, s.offline ?? {});
    if (s.mode === 'offline') merged.mode = 'offline';
  } catch {
    /* use defaults */
  }
  return merged;
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(STORE, JSON.stringify(s));
}

export function hasAnyKey(s: Settings): boolean {
  return s.order.some((id) => s.providers[id].key.trim() !== '');
}

/** True when the inside of an Android app (where "localhost" means the phone, so LM Studio can't work). */
/** Running inside the Android app (Capacitor)? */
export function isAndroidApp(): boolean {
  return !!(window as any).Capacitor?.isNativePlatform?.();
}

/** Running inside the Windows app (Tauri)? */
export function isDesktopApp(): boolean {
  return '__TAURI_INTERNALS__' in window;
}

/** Running as an installed app (phone or laptop) rather than a website? */
export function isApp(): boolean {
  return isAndroidApp() || isDesktopApp();
}

/** Is at least one AI brain set up: an online key, LM Studio, or a downloaded offline model? */
export function hasBrain(s: Settings): boolean {
  return hasAnyKey(s) || (s.lmstudio.enabled && !isAndroidApp()) || s.offline.ready !== '';
}
