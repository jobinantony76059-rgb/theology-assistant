// The Church calendar screen (Tools → Church calendar) and the "Today in the Church" card on the welcome screen.
import { icons } from '../icons';
import { askNotify } from '../native';
import {
  COLORS, alertLines, dashboardControls, day, headline, month, setLocalAlerts, setRite, settings, todayDate, type DayInfo, type Pref,
} from './calendar';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const dot = (color: string) => `<span class="cal-dot" style="--c:${COLORS[color] ?? color}" title="Liturgical colour: ${color}"></span>`;
const RANK: Record<string, string> = { S: 'Solemnity', F: 'Feast', M: 'Memorial', O: 'Optional memorial', D: 'Devotion', X: 'Fast' };
const RITE: Record<string, string> = { L: 'Latin', SM: 'Syro-Malabar', B: 'Both rites', C: 'Your institution' };

/** Small card for the welcome screen. */
export function todayCard(): string {
  const s = settings();
  const t = day(todayDate(), s.rite);
  const date = t.date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const head = headline(t, s.rite);
  const season = [s.rite !== 'sm' ? t.latin.season : '', s.rite !== 'latin' ? t.sm.season : ''].filter((x) => x && x !== head).join(' · ');
  return `<button class="cal-today" type="button" data-view="calendar" aria-label="Open the Church calendar">
    ${s.rite === 'sm' ? '' : dot(t.latin.color)}<span class="cal-today-txt"><span class="small muted">${esc(date)}${season ? ' · ' + esc(season) : ''}</span>
    <b>${esc(head)}</b></span><span class="cal-today-go">${icons.calendar ?? ''}</span></button>`;
}

export function calendarView(body: HTMLElement, ask: (q: string) => void) {
  const now = todayDate();
  let y = now.getUTCFullYear();
  let m = now.getUTCMonth() + 1;
  const draw = () => {
    const s = settings();
    const days = month(y, m, s.rite);
    const title = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    body.innerHTML = `
      <div class="cal-bar">
        <button class="icon-btn" id="cal-prev" aria-label="Previous month">${icons.back}</button>
        <b class="cal-month">${esc(title)}</b>
        <button class="icon-btn cal-next" id="cal-next" aria-label="Next month">${icons.back}</button>
        <button class="btn sm" id="cal-now">Today</button>
      </div>
      <div class="seg cal-rite" role="radiogroup" aria-label="Which calendar">
        ${(['both', 'sm', 'latin'] as Pref[]).map((p) => `<button type="button" role="radio" data-p="${p}" aria-checked="${p === s.rite}">${{ both: 'Both', sm: 'Syro-Malabar', latin: 'Latin' }[p]}</button>`).join('')}
      </div>
      <p class="small muted cal-cycle">${esc(days[0].latin.cycle)}</p>
      <div class="cal-list">${days.map((d) => row(d, s.rite)).join('')}</div>
      <div class="cal-foot small muted">
        ${dashboardControls()
          ? `Feast-day alerts: <b>${s.alerts ? (s.level === 'all' ? 'all days' : 'major days') : 'off'}</b> (set by your institution).`
          : `<label class="cal-switch"><input type="checkbox" id="cal-alerts" ${s.alerts ? 'checked' : ''} /> Daily alert on feast days</label>
             <label class="cal-switch"><input type="checkbox" id="cal-all" ${s.level === 'all' ? 'checked' : ''} /> Include memorials</label>`}
        <p>Latin: the Roman calendar for India (Epiphany, Ascension and Corpus Christi on Sundays). Syro-Malabar: seasons, main feasts and fasts
          of the St Thomas Christians. Season changes in the Syro-Malabar calendar can differ by a few days: check your diocesan Ordo.</p>
      </div>`;
    body.querySelector<HTMLButtonElement>('#cal-prev')!.onclick = () => {
      m === 1 ? ((m = 12), y--) : m--;
      draw();
    };
    body.querySelector<HTMLButtonElement>('#cal-next')!.onclick = () => {
      m === 12 ? ((m = 1), y++) : m++;
      draw();
    };
    body.querySelector<HTMLButtonElement>('#cal-now')!.onclick = () => {
      y = now.getUTCFullYear();
      m = now.getUTCMonth() + 1;
      draw();
    };
    body.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => (b.onclick = () => (setRite(b.dataset.p as Pref), draw())));
    body.querySelector<HTMLInputElement>('#cal-alerts')?.addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      setLocalAlerts({ alerts: on });
      if (on) askNotify();
    });
    body.querySelector<HTMLInputElement>('#cal-all')?.addEventListener('change', (e) => setLocalAlerts({ level: (e.target as HTMLInputElement).checked ? 'all' : 'major' }));
    body.querySelectorAll<HTMLButtonElement>('[data-ask]').forEach(
      (b) =>
        (b.onclick = () =>
          ask(`Tell me about "${b.dataset.ask}": its meaning, history, and how it is celebrated in the Syro-Malabar and Latin traditions, with readings to pray with.`)),
    );
  };
  draw();
  // The panel resets its scroll after drawing: then jump to today.
  requestAnimationFrame(() => body.querySelector('.cal-day.today')?.scrollIntoView({ block: 'center' }));
}

function row(d: DayInfo, pref: Pref): string {
  const isToday = d.key === todayDate().toISOString().slice(0, 10);
  const sunday = d.date.getUTCDay() === 0;
  const head = headline(d, pref);
  const extra: string[] = [];
  if (pref !== 'sm' && d.latin.title && d.latin.title !== head) extra.push(`<span class="cal-tag">Latin</span> ${esc(d.latin.title)}`);
  if (pref !== 'latin' && d.sm.title && d.sm.title !== head) extra.push(`<span class="cal-tag">SM</span> ${esc(d.sm.title)}`);
  for (const i of d.items) if (i.t !== head) extra.push(`<span class="cal-tag" title="${RITE[i.rite]}">${i.rite === 'B' ? RANK[i.r] : i.rite === 'C' ? 'Institution' : i.rite === 'SM' ? 'SM' : 'Latin'}</span> ${esc(i.t)}${i.note ? ` <span class="muted">(${esc(i.note)})</span>` : ''}`);
  const major = alertLines(d).length > 0 || sunday;
  const quiet = !d.items.length && !d.latin.title && !d.sm.title;
  return `<div class="cal-day${isToday ? ' today' : ''}${sunday ? ' sun' : ''}${quiet ? ' quiet' : ''}">
    <div class="cal-date"><b>${d.date.getUTCDate()}</b><span>${d.date.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</span></div>
    <div class="cal-body">${pref === 'sm' ? '<span></span>' : dot(d.latin.color)}<b class="${major ? '' : 'cal-light'}">${esc(head)}</b>
      ${extra.length ? `<ul>${extra.map((e) => `<li>${e}</li>`).join('')}</ul>` : ''}
    </div>
    ${quiet ? '' : `<button class="icon-btn cal-ask" data-ask="${esc(head)}" aria-label="Ask Theo about ${esc(head)}">${icons.chat}</button>`}
  </div>`;
}
