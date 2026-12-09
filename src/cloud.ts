// Accounts, usage counts, announcements, shared AI keys, institution materials and update alerts (Supabase).
// PRIVACY: only the account, numbers (how many questions) and the app version are ever sent. Chats, private
// messages and AI questions/answers stay on the device.
// The Supabase library is loaded only when needed, so the app starts and answers as fast as before.
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL, WEB_URL } from './config';

/** Email links must open the website (the phone and laptop apps have no web address of their own). */
const back = (page = '') => (location.hostname.endsWith('github.io') ? location.origin + location.pathname : WEB_URL + page);
import { leaveAccount } from './vault';
import type { Settings } from './settings';
import type { CloudId } from './providers/types';

export const cloudOn = () => !!SUPABASE_URL && !!SUPABASE_KEY;

export interface Account {
  id: string;
  email: string;
  name: string;
  title: string;
  approved: boolean;
  institution?: string | null;
  admin?: boolean;
}
export interface Announcement { id: number; title: string; body: string; created_at: string }
export interface SharedKey { provider: CloudId; key: string; model: string; note: string }
export interface Material { id: number; title: string; description: string; path: string; mime: string; size: number; created_at: string }
export interface Release { version: string; notes: string; apk_url: string; exe_url: string; created_at: string }

const ACC = 'ta-account';
const KEYS = 'ta-shared-keys';
const ANN = 'ta-announcements';
const ANN_SEEN = 'ta-ann-seen';
const MATS = 'ta-materials';
const CAL_SET = 'ta-cal-settings';
const CAL_DAYS = 'ta-cal-days';
const USAGE = 'ta-usage-queue';
const read = <T>(k: string, d: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d;
  } catch {
    return d;
  }
};
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));

let sb: Promise<SupabaseClient> | null = null;
export function client(): Promise<SupabaseClient> {
  sb ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'ta-sb-auth' },
    }),
  );
  return sb;
}

/** The signed-in account saved on this device (works offline). */
export const getAccount = () => read<Account | null>(ACC, null);

const nice = (e: unknown) => {
  const m = (e as Error)?.message ?? String(e);
  if (/invalid login/i.test(m)) return 'The email or password is not right.';
  if (/already registered|already been registered/i.test(m)) return 'An account with this email already exists. Sign in instead.';
  if (/password should be|weak/i.test(m)) return 'Choose a longer password (at least 8 characters).';
  if (/email not confirmed/i.test(m)) return 'Please open the link in the email we sent you first, then sign in.';
  if (/fetch|network|load failed/i.test(m)) return 'No internet connection. Connect once to sign in.';
  if (/rate limit/i.test(m)) return 'Too many tries. Please wait a few minutes.';
  return m;
};

export async function refreshMe(): Promise<Account | null> {
  const c = await client();
  const { data, error } = await c.rpc('get_me');
  if (error || !data) return getAccount();
  write(ACC, data);
  return data as Account;
}

export async function signIn(email: string, password: string): Promise<Account> {
  const c = await client();
  const { error } = await c.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(nice(error));
  const me = await refreshMe();
  if (!me) throw new Error('Could not load your account. Try again.');
  return me;
}

/** Create an account. Returns needsEmail when Supabase wants the email confirmed first. */
export async function signUp(o: { name: string; title: string; email: string; password: string; code: string }) {
  const c = await client();
  const { data, error } = await c.auth.signUp({
    email: o.email.trim(),
    password: o.password,
    options: { data: { name: o.name.trim(), title: o.title.trim() }, emailRedirectTo: back() },
  });
  if (error) throw new Error(nice(error));
  if (!data.session) {
    if (o.code.trim()) localStorage.setItem('ta-pending-code', o.code.trim());
    return { needsEmail: true as const };
  }
  let institution: string | null = null;
  if (o.code.trim()) institution = await joinInstitution(o.code);
  const me = await refreshMe();
  return { needsEmail: false as const, account: me, institution, badCode: !!o.code.trim() && !institution };
}

export async function joinInstitution(code: string): Promise<string | null> {
  const c = await client();
  const { data, error } = await c.rpc('join_institution', { p_code: code });
  if (error) throw new Error(nice(error));
  if (data) await refreshMe();
  return (data as string) ?? null;
}

export async function resetPassword(email: string) {
  const c = await client();
  const { error } = await c.auth.resetPasswordForEmail(email.trim(), { redirectTo: back() });
  if (error) throw new Error(nice(error));
}

export async function setNewPassword(password: string) {
  const c = await client();
  const { error } = await c.auth.updateUser({ password });
  if (error) throw new Error(nice(error));
}

/** Sign out of the account on this device. Chats, files and settings on the device are kept. */
export async function signOut() {
  await leaveAccount();
  try {
    await (await client()).auth.signOut();
  } catch {
    /* offline: still sign out here */
  }
  for (const k of [ACC, KEYS, ANN, MATS, CAL_SET, CAL_DAYS]) localStorage.removeItem(k);
}

/** True when the page was opened from a "reset your password" email. */
export const isRecoveryLink = () => /type=recovery/.test(location.hash) || /type=recovery/.test(location.search);

// ---------------- Usage numbers (counts only) ----------------
export function bump(kind: 'q' | 't') {
  if (!cloudOn() || !getAccount()) return;
  const q = read<{ q: number; t: number }>(USAGE, { q: 0, t: 0 });
  q[kind]++;
  write(USAGE, q);
}

async function flushUsage(c: SupabaseClient) {
  const q = read<{ q: number; t: number }>(USAGE, { q: 0, t: 0 });
  if (!q.q && !q.t) return;
  write(USAGE, { q: 0, t: 0 });
  const { error } = await c.rpc('bump_usage', { p_questions: q.q, p_tools: q.t });
  if (error) {
    const now = read<{ q: number; t: number }>(USAGE, { q: 0, t: 0 });
    write(USAGE, { q: now.q + q.q, t: now.t + q.t });
  }
}

// ---------------- Shared AI keys ----------------
export const sharedKeys = () => (cloudOn() && getAccount() ? read<SharedKey[]>(KEYS, []) : []);

/** Settings with the institution's shared keys filled in where the user has no key of their own. */
export function withShared(s: Settings): Settings {
  const keys = sharedKeys();
  if (!keys.length) return s;
  const out = structuredClone(s);
  for (const k of keys) {
    const p = out.providers[k.provider];
    if (p && !p.key.trim()) {
      p.key = k.key;
      if (k.model) p.model = k.model;
    }
  }
  return out;
}

// ---------------- Announcements, materials, updates ----------------
export const announcements = () => read<Announcement[]>(ANN, []);
export const unseenAnnouncements = () => {
  const seen = new Set(read<number[]>(ANN_SEEN, []));
  return announcements().filter((a) => !seen.has(a.id));
};
export const markAnnouncementsSeen = () => write(ANN_SEEN, announcements().map((a) => a.id));
export const materials = () => read<Material[]>(MATS, []);

export async function appVersion(): Promise<{ version: string; platform: string }> {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (Capacitor.getPlatform() === 'android') {
      const { App } = await import('@capacitor/app');
      return { version: (await App.getInfo()).version, platform: 'android' };
    }
  } catch {
    /* not the phone app */
  }
  if ('__TAURI_INTERNALS__' in window) {
    try {
      const { getVersion } = await import('@tauri-apps/api/app');
      return { version: await getVersion(), platform: 'windows' };
    } catch {
      /* ignore */
    }
  }
  return { version: '', platform: 'web' };
}

export const newer = (a: string, b: string) => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

/** The newest published update, if it is newer than this app (phone and laptop apps only). */
export async function checkUpdate(): Promise<(Release & { platform: string }) | null> {
  if (!cloudOn()) return null;
  const { version, platform } = await appVersion();
  if (!version || platform === 'web') return null;
  const c = await client();
  const { data } = await c.from('releases').select('version,notes,apk_url,exe_url,created_at').order('created_at', { ascending: false }).limit(1);
  const r = data?.[0] as Release | undefined;
  if (!r || !newer(r.version, version)) return null;
  if (Number(localStorage.getItem('ta-update-later') ?? 0) > Date.now()) return null;
  return { ...r, platform };
}

/** Everything the app fetches in the background after it opens. Never blocks answers. */
export async function sync(): Promise<{ account: Account | null; fresh: Announcement[] }> {
  if (!cloudOn() || !getAccount()) return { account: null, fresh: [] };
  const c = await client();
  const { data: s } = await c.auth.getSession();
  if (!s.session) return { account: getAccount(), fresh: [] }; // offline with an old session: keep working
  const pending = localStorage.getItem('ta-pending-code');
  if (pending) {
    localStorage.removeItem('ta-pending-code');
    await joinInstitution(pending).catch(() => null);
  }
  const account = await refreshMe();
  const { version, platform } = await appVersion();
  await c.rpc('update_me', { p_name: '', p_title: account?.title ?? '', p_version: version || 'web', p_platform: platform });
  await flushUsage(c);
  if (account?.approved || account?.admin) {
    const [a, k, m, cs, cd] = await Promise.all([
      c.from('announcements').select('id,title,body,created_at').order('created_at', { ascending: false }).limit(20),
      c.from('shared_keys').select('provider,key,model,note').order('created_at', { ascending: false }),
      c.from('materials').select('id,title,description,path,mime,size,created_at').order('created_at', { ascending: false }),
      c.from('calendar_settings').select('institution_id,alerts,level,rite'),
      c.from('calendar_days').select('id,title,note,month,day,year,institution_id'),
    ]);
    // Church calendar: the institution's own settings win over the ones for everyone. (An admin sees every row: use the general ones.)
    if (cs.data) {
      const own = account?.admin ? null : cs.data.find((r) => r.institution_id);
      const pick = own ?? cs.data.find((r) => !r.institution_id);
      pick ? write(CAL_SET, { alerts: pick.alerts, level: pick.level, rite: pick.rite }) : localStorage.removeItem(CAL_SET);
    }
    if (cd.data) write(CAL_DAYS, account?.admin ? cd.data.filter((r) => !r.institution_id) : cd.data);
    if (a.data) write(ANN, a.data);
    if (k.data) write(KEYS, k.data);
    if (m.data) write(MATS, m.data);
  } else {
    for (const k of [ANN, KEYS, MATS, CAL_SET, CAL_DAYS]) localStorage.removeItem(k);
  }
  return { account, fresh: unseenAnnouncements() };
}

/** Download one institution file (private: needs the account). */
export async function downloadMaterial(m: Material): Promise<Blob> {
  const c = await client();
  const { data, error } = await c.storage.from('materials').download(m.path);
  if (error || !data) throw new Error('Could not download this file. Check the internet connection.');
  return data;
}
