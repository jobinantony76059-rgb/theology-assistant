import type { ProviderId } from './providers/types';

export interface ProviderSettings {
  key: string;
  model: string;
}

export interface Settings {
  order: ProviderId[];
  providers: Record<ProviderId, ProviderSettings>;
}

// Default models. They can change over time: use "Check key" in Settings to pick from the live list.
export const DEFAULTS: Settings = {
  order: ['gemini', 'groq', 'openrouter'],
  providers: {
    gemini: { key: '', model: 'gemini-flash-latest' },
    groq: { key: '', model: 'llama-3.3-70b-versatile' },
    openrouter: { key: '', model: 'openrouter/free' },
  },
};

const STORE = 'ta-settings';

/** Settings (including API keys) live only in this browser's localStorage. */
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return structuredClone(DEFAULTS);
    const s = JSON.parse(raw) as Partial<Settings>;
    const merged = structuredClone(DEFAULTS);
    if (Array.isArray(s.order) && s.order.length === 3) merged.order = s.order;
    for (const id of Object.keys(merged.providers) as ProviderId[]) {
      Object.assign(merged.providers[id], s.providers?.[id] ?? {});
    }
    return merged;
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(STORE, JSON.stringify(s));
}

export function hasAnyKey(s: Settings): boolean {
  return s.order.some((id) => s.providers[id].key.trim() !== '');
}
