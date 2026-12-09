// The creator dashboard (admin.html). Only accounts listed as admins in the database can use it.
// PRIVACY: chats, private messages and AI conversations are never stored in the database, so they cannot be seen here.
import './style.css';
import type { SupabaseClient } from '@supabase/supabase-js';
import { client, cloudOn, isRecoveryLink, refreshMe, resetPassword, setNewPassword, signIn, signOut } from './cloud';
import { RELEASES_REPO } from './config';
import { icons } from './icons';
import { fillLogos } from './logo';
import { alertLines, day as churchDay, todayDate, type CalSettings } from './calendar/calendar';

const root = document.getElementById('admin-root')!;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const ago = (t?: string | null) => {
  if (!t) return 'never';
  const d = (Date.now() - new Date(t).getTime()) / 1000;
  if (d < 3600) return `${Math.max(1, Math.round(d / 60))} min ago`;
  if (d < 86400) return `${Math.round(d / 3600)} h ago`;
  return `${Math.round(d / 86400)} days ago`;
};
const day = (offset: number) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);

interface Profile {
  id: string; email: string; name: string; title: string; institution_id: string | null; approved: boolean; blocked?: boolean;
  app_version: string | null; platform: string | null; last_seen: string | null; created_at: string;
}
interface Inst { id: string; name: string; join_code: string }
interface Usage { user_id: string; day: string; questions: number; tools: number }

type Tab = 'overview' | 'people' | 'institutions' | 'news' | 'calendar' | 'keys' | 'files' | 'updates';
const TABS: [Tab, string][] = [
  ['overview', 'Overview'], ['people', 'People'], ['institutions', 'Institutions'], ['news', 'Announcements'], ['calendar', 'Church calendar'],
  ['keys', 'AI keys'], ['files', 'Files'], ['updates', 'Updates'],
];
let tab: Tab = (location.hash.slice(1) as Tab) || 'overview';
let sb: SupabaseClient;
let insts: Inst[] = [];

fillLogos();
start();

async function start() {
  if (!cloudOn()) {
    root.innerHTML = `<section class="lock"><div class="lock-card"><h1 class="lock-word"><span data-logo="word"></span></h1>
      <p>Accounts are not switched on yet.</p><p class="muted small">Follow the setup guide (ACCOUNTS-SETUP.md), then add the Supabase
      address and key to <code>src/config.ts</code>.</p></div></section>`;
    return fillLogos();
  }
  sb = await client();
  if (isRecoveryLink()) return newPassword();
  const { data } = await sb.auth.getSession();
  const me = data.session ? await refreshMe() : null;
  if (me?.admin) return shell();
  login(me ? 'This account is not the creator (admin) account.' : '');
}

function login(msg = '') {
  root.innerHTML = `<section class="lock"><form class="lock-card acc-card" novalidate>
      <h1 class="lock-word"><span class="sr">Theo AI</span><span data-logo="word" aria-hidden="true"></span></h1>
      <p class="muted">Creator dashboard</p>
      ${msg ? `<p class="acc-note">${esc(msg)}</p>` : ''}
      <label class="acc-field"><span>Email</span><input id="e" type="email" required autocomplete="email" /></label>
      <label class="acc-field"><span>Password</span><input id="p" type="password" required autocomplete="current-password" /></label>
      <button class="btn primary wide" type="submit">Sign in</button>
      <button type="button" class="link-btn small" id="forgot">Forgot password?</button>
      <p class="error" role="alert"></p></form></section>`;
  fillLogos();
  const f = root.querySelector('form')!;
  f.querySelector<HTMLButtonElement>('#forgot')!.onclick = async () => {
    const email = (f.querySelector('#e') as HTMLInputElement).value.trim() || prompt('Your email address:')?.trim();
    if (!email) return;
    try {
      await resetPassword(email);
      login('A link to choose a new password is on its way to ' + email + '. Check your inbox (and spam).');
    } catch (x) {
      f.querySelector('.error')!.textContent = (x as Error).message;
    }
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const me = await signIn((f.querySelector('#e') as HTMLInputElement).value, (f.querySelector('#p') as HTMLInputElement).value);
      if (!me.admin) {
        await signOut();
        return login('This account is not the creator (admin) account.');
      }
      shell();
    } catch (x) {
      f.querySelector('.error')!.textContent = (x as Error).message;
    }
  };
}

function newPassword() {
  root.innerHTML = `<section class="lock"><form class="lock-card acc-card" novalidate>
      <h1 class="lock-word"><span class="sr">Theo AI</span><span data-logo="word" aria-hidden="true"></span></h1>
      <p class="muted">Choose a new password</p>
      <label class="acc-field"><span>New password</span><input id="np" type="password" required minlength="8" autocomplete="new-password" /></label>
      <button class="btn primary wide" type="submit">Save the new password</button>
      <p class="error" role="alert"></p></form></section>`;
  fillLogos();
  const f = root.querySelector('form')!;
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (!f.reportValidity()) return;
    try {
      await setNewPassword((f.querySelector('#np') as HTMLInputElement).value);
      history.replaceState(null, '', location.pathname);
      const me = await refreshMe();
      if (me?.admin) return shell();
      login('Password saved. Please sign in.');
    } catch (x) {
      f.querySelector('.error')!.textContent = (x as Error).message;
    }
  };
}

function shell() {
  root.innerHTML = `
    <header class="ad-top"><span class="logo-word" data-logo="word"></span><b>Creator dashboard</b>
      <button class="btn sm ghost" id="ad-out">Sign out</button></header>
    <p class="ad-privacy small">🔒 Private chats and AI conversations are never stored on the server, so they are not visible here (not even to you).
      You see only accounts, numbers and what you publish.</p>
    <nav class="ad-tabs" role="tablist">${TABS.map(([t, n]) => `<button role="tab" data-t="${t}" aria-selected="${t === tab}">${n}</button>`).join('')}</nav>
    <section id="ad-body" class="ad-body"></section>`;
  fillLogos();
  root.querySelector<HTMLButtonElement>('#ad-out')!.onclick = async () => {
    await signOut();
    location.reload();
  };
  root.querySelectorAll<HTMLButtonElement>('[data-t]').forEach(
    (b) =>
      (b.onclick = () => {
        tab = b.dataset.t as Tab;
        location.hash = tab;
        root.querySelectorAll('[data-t]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
        show();
      }),
  );
  show();
}

async function show() {
  const body = root.querySelector<HTMLElement>('#ad-body')!;
  body.innerHTML = '<p class="muted">Loading…</p>';
  try {
    insts = ((await sb.from('institutions').select('id,name,join_code').order('name')).data ?? []) as Inst[];
    await ({ overview, people, institutions, news, calendar, keys, files, updates })[tab](body);
  } catch (e) {
    body.innerHTML = `<p class="error">${esc((e as Error).message)}</p>`;
  }
}

const instName = (id: string | null) => insts.find((i) => i.id === id)?.name ?? '';
const audience = (id = 'aud') =>
  `<label class="acc-field"><span>Who sees it</span><select id="${id}"><option value="">Everyone</option>${insts
    .map((i) => `<option value="${i.id}">${esc(i.name)} only</option>`)
    .join('')}</select></label>`;
const check = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
};

// ---------------- Overview ----------------
async function overview(body: HTMLElement) {
  const [{ data: ps }, { data: us }] = await Promise.all([
    sb.from('profiles').select('id,approved,blocked,app_version,platform,last_seen'),
    sb.from('usage').select('user_id,day,questions,tools').gte('day', day(29)),
  ]);
  const p = (ps ?? []) as Profile[];
  const u = (us ?? []) as Usage[];
  const sum = (since: number) => u.filter((x) => x.day >= day(since)).reduce((n, x) => n + x.questions + x.tools, 0);
  const active = p.filter((x) => x.last_seen && Date.now() - new Date(x.last_seen).getTime() < 7 * 86400000).length;
  const versions = new Map<string, number>();
  for (const x of p) if (x.app_version) versions.set(`${x.platform ?? ''} ${x.app_version}`, (versions.get(`${x.platform ?? ''} ${x.app_version}`) ?? 0) + 1);
  const days = Array.from({ length: 14 }, (_, i) => day(13 - i));
  const per = days.map((d) => u.filter((x) => x.day === d).reduce((n, x) => n + x.questions + x.tools, 0));
  const max = Math.max(1, ...per);
  const waiting = p.filter((x) => !x.approved && !x.blocked).length;
  body.innerHTML = `
    <div class="ad-stats">
      ${stat(p.length, 'People with accounts')}${stat(active, 'Used the app in the last 7 days')}
      ${stat(sum(0), 'Questions today')}${stat(sum(6), 'Questions this week')}${stat(sum(29), 'Questions in 30 days')}
      ${stat(waiting, 'Waiting for approval')}
    </div>
    <h3>Questions per day (last 14 days)</h3>
    <div class="ad-bars" role="img" aria-label="Questions per day">${per
      .map((n, i) => `<div class="ad-bar" title="${days[i]}: ${n}"><span style="height:${(n / max) * 100}%"></span><em>${n || ''}</em><small>${days[i].slice(8)}</small></div>`)
      .join('')}</div>
    <h3>App versions in use</h3>
    <ul class="ad-list">${[...versions].sort().map(([v, n]) => `<li>${esc(v.trim())} <span class="muted">· ${n}</span></li>`).join('') || '<li class="muted">No data yet.</li>'}</ul>`;
}
const stat = (n: number, label: string) => `<div class="ad-stat"><b>${n}</b><span>${label}</span></div>`;

// ---------------- People ----------------
async function people(body: HTMLElement) {
  const [{ data: ps }, { data: us }] = await Promise.all([
    sb.from('profiles').select('*').order('created_at', { ascending: false }),
    sb.from('usage').select('user_id,questions,tools').gte('day', day(29)),
  ]);
  const p = (ps ?? []) as Profile[];
  const q = new Map<string, number>();
  for (const x of (us ?? []) as Usage[]) q.set(x.user_id, (q.get(x.user_id) ?? 0) + x.questions + x.tools);
  body.innerHTML = `
    <input class="acc-inline ad-search" id="ad-q" placeholder="Search by name, email or institution" aria-label="Search people" />
    <div class="ad-table-wrap"><table class="ad-table">
      <thead><tr><th>Name</th><th>Institution</th><th>Approved</th><th>App</th><th>Last seen</th><th>Questions (30 days)</th></tr></thead>
      <tbody>${p
        .map(
          (x) => `<tr data-s="${esc((x.name + ' ' + x.email + ' ' + instName(x.institution_id)).toLowerCase())}">
          <td><b>${esc([x.title, x.name].filter(Boolean).join(' ') || '(no name)')}</b><br><span class="small muted">${esc(x.email)}</span></td>
          <td><select data-inst="${x.id}" aria-label="Institution"><option value="">None</option>${insts
            .map((i) => `<option value="${i.id}" ${i.id === x.institution_id ? 'selected' : ''}>${esc(i.name)}</option>`)
            .join('')}</select></td>
          <td><label class="ad-switch"><input type="checkbox" data-ok="${x.id}" ${x.approved && !x.blocked ? 'checked' : ''} /><span>${x.blocked ? 'Blocked' : x.approved ? 'Yes' : 'No'}</span></label></td>
          <td class="small">${esc(x.platform ?? '')} ${esc(x.app_version ?? '')}</td>
          <td class="small">${ago(x.last_seen)}</td>
          <td>${q.get(x.id) ?? 0}</td></tr>`,
        )
        .join('')}</tbody></table></div>
    <p class="small muted">Approved people can use shared AI keys, institution files and announcements. Untick to block someone (a blocked person cannot re-join with the code).</p>`;
  body.querySelector<HTMLInputElement>('#ad-q')!.oninput = (e) => {
    const t = (e.target as HTMLInputElement).value.toLowerCase();
    body.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach((r) => (r.hidden = !r.dataset.s!.includes(t)));
  };
  body.querySelectorAll<HTMLInputElement>('[data-ok]').forEach(
    (c) =>
      (c.onchange = async () => {
        const { error } = await sb.from('profiles').update({ approved: c.checked, blocked: !c.checked }).eq('id', c.dataset.ok!);
        if (error) return alert(error.message);
        c.nextElementSibling!.textContent = c.checked ? 'Yes' : 'Blocked';
      }),
  );
  body.querySelectorAll<HTMLSelectElement>('[data-inst]').forEach(
    (s) =>
      (s.onchange = async () => {
        const { error } = await sb.from('profiles').update({ institution_id: s.value || null }).eq('id', s.dataset.inst!);
        if (error) alert(error.message);
      }),
  );
}

// ---------------- Institutions ----------------
async function institutions(body: HTMLElement) {
  const { data: ps } = await sb.from('profiles').select('institution_id');
  const count = (id: string) => (ps ?? []).filter((x: { institution_id: string | null }) => x.institution_id === id).length;
  const code = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
  body.innerHTML = `
    <form class="ad-form" id="f">
      <h3>Add an institution</h3>
      <label class="acc-field"><span>Name</span><input id="n" required placeholder="e.g. Dharmaram Vidya Kshetram, Bangalore" /></label>
      <label class="acc-field"><span>Join code (students type this when they sign up)</span><input id="c" required value="${code()}" /></label>
      <button class="btn primary" type="submit">Add</button>
    </form>
    <div class="ad-cards">${insts
      .map(
        (i) => `<div class="ad-card"><b>${esc(i.name)}</b><span class="small">Join code: <code>${esc(i.join_code)}</code> · ${count(i.id)} people</span>
        <div class="add-btns"><button class="btn sm" data-copy="${esc(i.join_code)}">${icons.copy} Copy code</button>
        <button class="btn sm danger" data-del="${i.id}">${icons.trash} Delete</button></div></div>`,
      )
      .join('') || '<p class="muted">No institutions yet.</p>'}</div>
    <p class="small muted">Give the join code to the institution. Anyone who types it when creating an account (or later in Settings) is approved automatically and sees that institution's files, keys and announcements.</p>`;
  body.querySelector<HTMLFormElement>('#f')!.onsubmit = async (e) => {
    e.preventDefault();
    const name = (body.querySelector('#n') as HTMLInputElement).value.trim();
    const join_code = (body.querySelector('#c') as HTMLInputElement).value.trim().toUpperCase();
    const { error } = await sb.from('institutions').insert({ name, join_code });
    if (error) return alert(/duplicate/.test(error.message) ? 'That join code is already used. Choose another.' : error.message);
    show();
  };
  body.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((b) => (b.onclick = () => navigator.clipboard.writeText(b.dataset.copy!)));
  body.querySelectorAll<HTMLButtonElement>('[data-del]').forEach(
    (b) =>
      (b.onclick = async () => {
        if (!confirm('Delete this institution? Its files, keys and announcements are removed too. People keep their accounts.')) return;
        check((await sb.from('institutions').delete().eq('id', b.dataset.del!)).error);
        show();
      }),
  );
}

// ---------------- Announcements ----------------
async function news(body: HTMLElement) {
  const { data } = await sb.from('announcements').select('*').order('created_at', { ascending: false });
  body.innerHTML = `
    <form class="ad-form" id="f">
      <h3>New announcement</h3>
      <label class="acc-field"><span>Title</span><input id="t" required maxlength="120" placeholder="e.g. Exam timetable published" /></label>
      <label class="acc-field"><span>Message</span><textarea id="b" rows="4" maxlength="2000"></textarea></label>
      ${audience()}
      <button class="btn primary" type="submit">Publish</button>
      <p class="small muted">It appears on the app's welcome screen (and as a notification) the next time each person opens the app.</p>
    </form>
    <div class="ad-cards">${(data ?? [])
      .map(
        (a: { id: number; title: string; body: string; institution_id: string | null; created_at: string }) =>
          `<div class="ad-card"><b>${esc(a.title)}</b><span class="small muted">${esc(instName(a.institution_id) || 'Everyone')} · ${ago(a.created_at)}</span>
          <p class="small">${esc(a.body)}</p><button class="btn sm danger" data-del="${a.id}">${icons.trash} Delete</button></div>`,
      )
      .join('') || '<p class="muted">No announcements yet.</p>'}</div>`;
  body.querySelector<HTMLFormElement>('#f')!.onsubmit = async (e) => {
    e.preventDefault();
    const v = (id: string) => (body.querySelector('#' + id) as HTMLInputElement).value.trim();
    check((await sb.from('announcements').insert({ title: v('t'), body: v('b'), institution_id: v('aud') || null })).error);
    show();
  };
  delButtons(body, 'announcements');
}

// ---------------- Church calendar ----------------
interface CalRow { id: number; institution_id: string | null; alerts: boolean; level: 'major' | 'all'; rite: 'both' | 'sm' | 'latin' }
interface CalDay { id: number; title: string; note: string; month: number; day: number; year: number | null; institution_id: string | null }
async function calendar(body: HTMLElement) {
  const [{ data: rows }, { data: days }] = await Promise.all([
    sb.from('calendar_settings').select('*'),
    sb.from('calendar_days').select('*').order('month').order('day'),
  ]);
  const settingsFor = (inst: string) => (rows as CalRow[] | null)?.find((r) => (r.institution_id ?? '') === inst);
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const RITES = { both: 'Both: Syro-Malabar and Latin', sm: 'Syro-Malabar', latin: 'Latin (Roman)' };
  body.innerHTML = `
    <form class="ad-form" id="cs">
      <h3>Feast-day announcements</h3>
      <p class="small muted">Every morning the app tells people about the day's solemnity, feast or fast, worked out on their phone for any year
        (Easter and the seasons included). It works even without internet. Choose how it behaves:</p>
      ${audience('cs-aud').replace('Who sees it', 'Settings for')}
      <label class="acc-field"><span>Daily alert</span><select id="cs-on"><option value="1">On</option><option value="0">Off</option></select></label>
      <label class="acc-field"><span>Which days</span><select id="cs-level"><option value="major">Major days: solemnities, feasts and fasts</option><option value="all">All: memorials and devotions too</option></select></label>
      <label class="acc-field"><span>Calendar</span><select id="cs-rite">${Object.entries(RITES).map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
      <button class="btn primary" type="submit">Save</button>
      <p class="small muted" id="cs-state"></p>
    </form>
    <form class="ad-form" id="cd">
      <h3>Add a special day</h3>
      <p class="small muted">College feast, patron saint, founder's day, ordination or jubilee: it appears in everyone's Church calendar and alert.</p>
      <label class="acc-field"><span>Title</span><input id="cd-t" required maxlength="140" placeholder="e.g. Dharmaram College Day" /></label>
      <div class="ad-row">
        <label class="acc-field"><span>Month</span><select id="cd-m">${MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('')}</select></label>
        <label class="acc-field"><span>Day</span><input id="cd-d" type="number" min="1" max="31" required value="1" /></label>
        <label class="acc-field"><span>Year (optional)</span><input id="cd-y" type="number" min="2024" max="2100" placeholder="every year" /></label>
      </div>
      <label class="acc-field"><span>Note (optional)</span><input id="cd-n" maxlength="200" placeholder="e.g. Holy Mass at 6:30 am in the chapel" /></label>
      ${audience('cd-aud')}
      <button class="btn primary" type="submit">Add day</button>
    </form>
    <h3>Special days</h3>
    <div class="ad-cards">${((days ?? []) as CalDay[])
      .map(
        (d) => `<div class="ad-card"><b>${esc(d.title)}</b><span class="small muted">${d.day} ${MONTHS[d.month - 1]}${d.year ? ' ' + d.year : ' · every year'} · ${esc(instName(d.institution_id) || 'Everyone')}</span>
          ${d.note ? `<p class="small">${esc(d.note)}</p>` : ''}<button class="btn sm danger" data-del="${d.id}">${icons.trash} Delete</button></div>`,
      )
      .join('') || '<p class="muted">No special days yet.</p>'}</div>
    <h3>Coming alerts for everyone (next 30 days)</h3>
    <div class="ad-cards" id="cal-preview"></div>`;
  const $f = <T extends HTMLElement>(id: string) => body.querySelector('#' + id) as T;
  const fill = () => {
    const r = settingsFor($f<HTMLSelectElement>('cs-aud').value) ?? settingsFor('');
    $f<HTMLSelectElement>('cs-on').value = r && !r.alerts ? '0' : '1';
    $f<HTMLSelectElement>('cs-level').value = r?.level ?? 'major';
    $f<HTMLSelectElement>('cs-rite').value = r?.rite ?? 'both';
    $f('cs-state').textContent = settingsFor($f<HTMLSelectElement>('cs-aud').value) ? 'Saved settings shown.' : $f<HTMLSelectElement>('cs-aud').value ? 'No settings of its own yet: it follows the settings for everyone.' : 'Not saved yet: the app uses these defaults.';
  };
  $f<HTMLSelectElement>('cs-aud').onchange = fill;
  fill();
  $f<HTMLFormElement>('cs').onsubmit = async (e) => {
    e.preventDefault();
    const inst = $f<HTMLSelectElement>('cs-aud').value || null;
    const v = { institution_id: inst, alerts: $f<HTMLSelectElement>('cs-on').value === '1', level: $f<HTMLSelectElement>('cs-level').value, rite: $f<HTMLSelectElement>('cs-rite').value };
    const old = settingsFor(inst ?? '');
    check((old ? await sb.from('calendar_settings').update(v).eq('id', old.id) : await sb.from('calendar_settings').insert(v)).error);
    show();
  };
  $f<HTMLFormElement>('cd').onsubmit = async (e) => {
    e.preventDefault();
    const m = Number($f<HTMLSelectElement>('cd-m').value), d = Number($f<HTMLInputElement>('cd-d').value), y = $f<HTMLInputElement>('cd-y').value;
    if (d < 1 || d > new Date(Date.UTC(2024, m, 0)).getUTCDate()) return alert('That date does not exist.');
    check((await sb.from('calendar_days').insert({
      title: $f<HTMLInputElement>('cd-t').value.trim(), note: $f<HTMLInputElement>('cd-n').value.trim(), month: m, day: d,
      year: y ? Number(y) : null, institution_id: $f<HTMLSelectElement>('cd-aud').value || null,
    })).error);
    show();
  };
  delButtons(body, 'calendar_days');
  // Preview with the general settings and the general special days.
  const g = settingsFor('');
  const s: CalSettings = { alerts: g?.alerts ?? true, level: g?.level ?? 'major', rite: g?.rite ?? 'both' };
  localStorage.setItem('ta-cal-days', JSON.stringify(((days ?? []) as CalDay[]).filter((d) => !d.institution_id)));
  const out: string[] = [];
  for (let n = 0, x = todayDate(); n < 30; n++, x = new Date(x.getTime() + 86400000)) {
    const l = alertLines(churchDay(x, s.rite), s);
    if (l.length) out.push(`<div class="ad-card"><span class="small muted">${x.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</span><b>${l.map(esc).join('<br>')}</b></div>`);
  }
  $f('cal-preview').innerHTML = s.alerts ? out.join('') || '<p class="muted">No alerts in the next 30 days.</p>' : '<p class="muted">Daily alerts are off.</p>';
}

function delButtons(body: HTMLElement, table: string) {
  body.querySelectorAll<HTMLButtonElement>('[data-del]').forEach(
    (b) =>
      (b.onclick = async () => {
        if (!confirm('Delete this?')) return;
        check((await sb.from(table).delete().eq('id', Number(b.dataset.del))).error);
        show();
      }),
  );
}

// ---------------- Shared AI keys ----------------
async function keys(body: HTMLElement) {
  const { data } = await sb.from('shared_keys').select('*').order('created_at', { ascending: false });
  const mask = (k: string) => (k.length > 10 ? k.slice(0, 4) + '…' + k.slice(-4) : '••••');
  body.innerHTML = `
    <form class="ad-form" id="f">
      <h3>Share an AI key</h3>
      <label class="acc-field"><span>Service</span><select id="pv"><option value="gemini">Google Gemini</option><option value="groq">Groq</option><option value="openrouter">OpenRouter</option></select></label>
      <label class="acc-field"><span>Key</span><input id="k" required autocomplete="off" spellcheck="false" /></label>
      <label class="acc-field"><span>Model (optional)</span><input id="m" placeholder="leave empty for the app's default" /></label>
      ${audience()}
      <label class="acc-field"><span>Note (optional)</span><input id="no" placeholder="e.g. Seminary key, renew in June" /></label>
      <button class="btn primary" type="submit">Share key</button>
      <p class="small muted">Approved people who have no key of their own will use it automatically. Note: everyone shares this key's free limit,
        and a determined person could copy it from their own device, so share only free keys. Keep any "log prompts" or history setting of the AI service turned off, so people's questions stay private.</p>
    </form>
    <div class="ad-cards">${(data ?? [])
      .map(
        (k: { id: number; provider: string; key: string; model: string; institution_id: string | null; note: string }) =>
          `<div class="ad-card"><b>${esc(k.provider)} · <code>${esc(mask(k.key))}</code></b>
          <span class="small muted">${esc(instName(k.institution_id) || 'Everyone')}${k.model ? ' · ' + esc(k.model) : ''}${k.note ? ' · ' + esc(k.note) : ''}</span>
          <button class="btn sm danger" data-del="${k.id}">${icons.trash} Remove</button></div>`,
      )
      .join('') || '<p class="muted">No shared keys.</p>'}</div>`;
  body.querySelector<HTMLFormElement>('#f')!.onsubmit = async (e) => {
    e.preventDefault();
    const v = (id: string) => (body.querySelector('#' + id) as HTMLInputElement).value.trim();
    check((await sb.from('shared_keys').insert({ provider: v('pv'), key: v('k'), model: v('m'), institution_id: v('aud') || null, note: v('no') })).error);
    show();
  };
  delButtons(body, 'shared_keys');
}

// ---------------- Institution files ----------------
async function files(body: HTMLElement) {
  const { data } = await sb.from('materials').select('*').order('created_at', { ascending: false });
  body.innerHTML = `
    <form class="ad-form" id="f">
      <h3>Add a file for students</h3>
      <label class="acc-field"><span>File (PDF, Word or text, up to 50 MB)</span><input id="file" type="file" required accept=".pdf,.docx,.txt,.md" /></label>
      <label class="acc-field"><span>Title</span><input id="t" required maxlength="120" /></label>
      <label class="acc-field"><span>Description (optional)</span><input id="d" maxlength="200" /></label>
      ${audience()}
      <button class="btn primary" type="submit">Upload</button>
      <p class="small muted" id="st" role="status">Only add material you have permission to share (for paid books or notes, get the institution's written permission).
        Files are private: only approved people of the chosen institution can download them, inside the app (Tools → My files).</p>
    </form>
    <div class="ad-cards">${(data ?? [])
      .map(
        (m: { id: number; title: string; description: string; institution_id: string | null; size: number; path: string; created_at: string }) =>
          `<div class="ad-card"><b>${esc(m.title)}</b><span class="small muted">${esc(instName(m.institution_id) || 'Everyone')} · ${(m.size / 1048576).toFixed(1)} MB · ${ago(m.created_at)}</span>
          ${m.description ? `<p class="small">${esc(m.description)}</p>` : ''}<button class="btn sm danger" data-rm="${m.id}" data-path="${esc(m.path)}">${icons.trash} Delete</button></div>`,
      )
      .join('') || '<p class="muted">No files yet.</p>'}</div>`;
  const f = body.querySelector<HTMLFormElement>('#f')!;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const file = (f.querySelector('#file') as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 50 * 1048576) return alert('This file is bigger than 50 MB.');
    const v = (id: string) => (f.querySelector('#' + id) as HTMLInputElement).value.trim();
    const st = f.querySelector('#st')!;
    st.textContent = 'Uploading…';
    const safe = file.name.replace(/[^\w.\-]+/g, '_').slice(-80);
    const path = `${v('aud') || 'all'}/${Date.now()}-${safe}`;
    const up = await sb.storage.from('materials').upload(path, file, { contentType: file.type || 'application/octet-stream' });
    if (up.error) return void (st.textContent = up.error.message);
    const { error } = await sb.from('materials').insert({
      title: v('t'), description: v('d'), institution_id: v('aud') || null, path, mime: file.type || 'application/pdf', size: file.size,
    });
    if (error) {
      await sb.storage.from('materials').remove([path]);
      return void (st.textContent = error.message);
    }
    show();
  };
  body.querySelectorAll<HTMLButtonElement>('[data-rm]').forEach(
    (b) =>
      (b.onclick = async () => {
        if (!confirm('Delete this file for everyone? (Copies already added on phones stay there.)')) return;
        await sb.storage.from('materials').remove([b.dataset.path!]);
        check((await sb.from('materials').delete().eq('id', Number(b.dataset.rm))).error);
        show();
      }),
  );
}

// ---------------- Updates ----------------
async function updates(body: HTMLElement) {
  const { data } = await sb.from('releases').select('*').order('created_at', { ascending: false }).limit(20);
  let gh: { tag_name?: string; body?: string; assets?: { name: string; browser_download_url: string }[] } = {};
  try {
    const r = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`);
    if (r.ok) gh = await r.json();
  } catch {
    /* offline */
  }
  const asset = (re: RegExp) => gh.assets?.find((a) => re.test(a.name))?.browser_download_url ?? '';
  const ver = (gh.tag_name ?? '').replace(/^v/, '');
  const published = (data ?? []).some((r: { version: string }) => r.version === ver);
  body.innerHTML = `
    <form class="ad-form" id="f">
      <h3>Publish an update</h3>
      <p class="small muted">${ver ? `The newest build on GitHub is <b>${esc(ver)}</b>${published ? ' (already published).' : '.'}` : 'No GitHub build found yet.'}
        When you publish, the phone and laptop apps show "A new version is ready" with an Update button.</p>
      <label class="acc-field"><span>Version</span><input id="v" required value="${esc(ver)}" placeholder="1.0.20" /></label>
      <label class="acc-field"><span>What's new (shown to people)</span><textarea id="n" rows="4" placeholder="e.g. Faster answers and a new liturgy guide."></textarea></label>
      <label class="acc-field"><span>Phone download link (APK)</span><input id="a" value="${esc(asset(/\.apk$/))}" /></label>
      <label class="acc-field"><span>Laptop download link (installer)</span><input id="x" value="${esc(asset(/setup\.exe$/))}" /></label>
      <button class="btn primary" type="submit">Publish update</button>
    </form>
    <h3>Published</h3>
    <div class="ad-cards">${(data ?? [])
      .map(
        (r: { id: number; version: string; notes: string; created_at: string }) =>
          `<div class="ad-card"><b>Version ${esc(r.version)}</b><span class="small muted">${ago(r.created_at)}</span>${r.notes ? `<p class="small">${esc(r.notes)}</p>` : ''}
          <button class="btn sm danger" data-del="${r.id}">${icons.trash} Withdraw</button></div>`,
      )
      .join('') || '<p class="muted">Nothing published yet.</p>'}</div>`;
  body.querySelector<HTMLFormElement>('#f')!.onsubmit = async (e) => {
    e.preventDefault();
    const v = (id: string) => (body.querySelector('#' + id) as HTMLInputElement).value.trim();
    if (!v('a') && !v('x')) return alert('Add at least one download link.');
    check((await sb.from('releases').insert({ version: v('v').replace(/^v/, ''), notes: v('n'), apk_url: v('a'), exe_url: v('x') })).error);
    show();
  };
  delButtons(body, 'releases');
}
