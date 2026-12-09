// Alerts (notifications) and "keep working in the background", for the phone, the laptop and the website.
// Phone: our own small Android plugin (android/.../TheoNativePlugin.java).
// Laptop: the Tauri notification plugin. Website: the browser's Notification API (only while the page is open).
import { registerPlugin } from '@capacitor/core';
import { isAndroidApp, isDesktopApp } from './settings';

interface TheoNative {
  requestNotify(): Promise<{ granted: boolean }>;
  notify(o: { title: string; body: string; kind: 'chat' | 'ai'; id?: number }): Promise<void>;
  startWork(o: { text: string }): Promise<void>;
  stopWork(): Promise<void>;
  setWatch(o: { json: string; any: boolean }): Promise<void>;
  markSeen(o: { code: string; id: string }): Promise<void>;
}
const Native = registerPlugin<TheoNative>('TheoNative');

let asked: Promise<boolean> | null = null;

/** Ask once for permission to show alerts. */
export function askNotify(): Promise<boolean> {
  if (!asked) {
    asked = (async () => {
      try {
        if (isAndroidApp()) return (await Native.requestNotify()).granted;
        if (isDesktopApp()) {
          const n = await import('@tauri-apps/plugin-notification');
          return (await n.isPermissionGranted()) || (await n.requestPermission()) === 'granted';
        }
        if ('Notification' in window) {
          if (Notification.permission === 'granted') return true;
          if (Notification.permission === 'denied') return false;
          return (await Notification.requestPermission()) === 'granted';
        }
      } catch {
        /* not available */
      }
      return false;
    })();
  }
  return asked;
}

/** Show an alert. */
export async function notify(title: string, body: string, kind: 'chat' | 'ai' = 'chat', id?: number) {
  body = body.replace(/\s+/g, ' ').trim().slice(0, 220);
  try {
    if (isAndroidApp()) return await Native.notify({ title, body, kind, id });
    if (isDesktopApp()) {
      const n = await import('@tauri-apps/plugin-notification');
      if (await n.isPermissionGranted()) n.sendNotification({ title, body });
      return;
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) reg.showNotification(title, { body, icon: 'pwa-192.png', tag: kind + (id ?? '') });
      else new Notification(title, { body, icon: 'pwa-192.png' });
    }
  } catch {
    /* alerts turned off */
  }
}

/** Phone only: keep the app alive while an answer is being written (shows a quiet "Writing…" alert). */
export async function startWork(text = 'Writing your answer…') {
  if (isAndroidApp()) await Native.startWork({ text }).catch(() => {});
}
export async function stopWork() {
  if (isAndroidApp()) await Native.stopWork().catch(() => {});
}

/** Phone only: tell the background checker which chats to watch and which tasks are due. */
export async function setWatch(data: object, any: boolean) {
  if (isAndroidApp()) await Native.setWatch({ json: JSON.stringify(data), any }).catch(() => {});
}
export async function markSeen(code: string, id: string) {
  if (isAndroidApp()) await Native.markSeen({ code, id }).catch(() => {});
}
