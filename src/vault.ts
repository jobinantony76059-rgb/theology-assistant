// Each account gets its own private space on a shared device.
// Chats, private chats, files, books and settings (API keys) belong to whoever is signed in.
// On sign-out they are locked away in a separate box on this device; they come back when that
// person signs in again. The next person starts completely empty.
import { clear, createStore, del, get, keys, set } from 'idb-keyval';

const OWNER = 'ta-vault-owner';
const box = createStore('theo-vault', 'accounts');

/** Things that belong to the device, or are fetched again from the server: never moved. */
const DEVICE_KEYS = new Set([
  OWNER,
  'ta-account',
  'ta-shared-keys',
  'ta-announcements',
  'ta-materials',
  'ta-cal-settings',
  'ta-cal-days',
  'ta-unlocked',
  'ta-update-later',
  'ta-debug',
  'ta-gemini-search-off-until',
  'ta-pending-code',
]);

// One record per account holds the small settings; every stored item (chats, files, photos) is moved
// one at a time under "<account>|<key>", so a phone with many files never holds two copies in memory.
interface Saved {
  ls: Record<string, string>;
  keys: IDBValidKey[];
}

const personalKeys = () => Object.keys(localStorage).filter((k) => k.startsWith('ta-') && !DEVICE_KEYS.has(k));
const slot = (owner: string, k: IDBValidKey) => `${owner}|${JSON.stringify(k)}`;

async function stash(owner: string) {
  const ls: Record<string, string> = {};
  for (const k of personalKeys()) ls[k] = localStorage.getItem(k) ?? '';
  const moved = await keys();
  const before = await get<Saved>(owner, box);
  // Write the list first: if the phone stops half-way, nothing is lost (restore finds what was moved).
  const all = [...new Map([...(before?.keys ?? []), ...moved].map((k) => [JSON.stringify(k), k])).values()];
  await set(owner, { ls: { ...before?.ls, ...ls }, keys: all } satisfies Saved, box);
  for (const k of moved) {
    await set(slot(owner, k), await get(k), box);
    await del(k);
  }
  for (const k of Object.keys(ls)) localStorage.removeItem(k);
}

async function restore(owner: string) {
  const saved = await get<Saved>(owner, box);
  if (!saved) return;
  for (const [k, v] of Object.entries(saved.ls)) localStorage.setItem(k, v);
  for (const k of saved.keys) {
    const v = await get(slot(owner, k), box);
    if (v !== undefined) await set(k, v);
    await del(slot(owner, k), box);
  }
  await del(owner, box);
}

/**
 * Call after someone signs in (and when the app opens signed in).
 * Returns true when the device's data was switched to this account (the page should reload).
 */
export async function enterAccount(id: string): Promise<boolean> {
  const owner = localStorage.getItem(OWNER);
  if (owner === id) return false;
  const saved = !!(await get<Saved>(id, box));
  if (owner) await stash(owner);
  else if (saved) {
    // Nobody owns what is here (it was already put away): just bring this person's things back.
    await clear();
    for (const k of personalKeys()) localStorage.removeItem(k);
  }
  // owner empty and nothing saved: what is on the device (from before accounts) becomes this person's.
  await restore(id);
  localStorage.setItem(OWNER, id);
  return !!owner || saved;
}

/** Call when someone signs out: their things are put away and the device is left empty. */
export async function leaveAccount() {
  const owner = localStorage.getItem(OWNER);
  if (owner) await stash(owner);
  localStorage.removeItem(OWNER);
}
