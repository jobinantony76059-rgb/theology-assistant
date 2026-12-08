import { get, set } from 'idb-keyval';
import type { Source } from './providers/types';

export interface LibraryRef {
  n: number; // the [L#] label given to the AI
  author: string;
  work: string;
  section: string;
  tradition: string;
  url: string;
  text: string;
  cited: boolean;
}

export interface StoredMessage {
  role: 'user' | 'assistant';
  content: string;
  /** For tool requests: the short text shown in the chat (content holds the full instructions). */
  display?: string;
  sources?: Source[];
  library?: LibraryRef[];
  provider?: string;
  /** Services that were skipped because their key no longer works. */
  warnings?: string[];
  error?: boolean;
  /** Suggested next questions (shown as buttons under the answer). */
  followups?: string[];
  /** Small picture of a scanned photo, shown in the chat. */
  thumb?: string;
}

export interface Chat {
  id: string;
  title: string;
  updated: number;
  messages: StoredMessage[];
}

const KEY = 'ta-chats';

/** Chat history is kept in this browser's IndexedDB only. */
export async function loadChats(): Promise<Chat[]> {
  const chats = (await get<Chat[]>(KEY)) ?? [];
  return chats.sort((a, b) => b.updated - a.updated);
}

export async function saveChats(chats: Chat[]): Promise<void> {
  await set(KEY, chats);
}

export function newChat(): Chat {
  return { id: crypto.randomUUID(), title: 'New chat', updated: Date.now(), messages: [] };
}
